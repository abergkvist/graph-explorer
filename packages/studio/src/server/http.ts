import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { z, ZodError } from "zod";
import type { ErrorCode } from "../api.ts";

export type Route = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  handle(request: { params: Record<string, string>; query: URLSearchParams; body: unknown }): Promise<unknown>;
};
/** Writes its own response; the signal fires if the client goes away before it is done. */
export type StreamRoute = {
  method: "POST";
  path: string;
  stream: true;
  maxBody?: number;
  handle(request: {
    params: Record<string, string>;
    query: URLSearchParams;
    body: unknown;
    response: ServerResponse;
    signal: AbortSignal;
  }): Promise<void>;
};

export class ApiFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const STATUS: Record<ErrorCode, number> = {
  FORBIDDEN: 403, NOT_FOUND: 404, INVALID_ARGUMENT: 400, PASSWORD_REQUIRED: 401,
  AUTH_FAILED: 401,
  AI_NOT_CONFIGURED: 409,
  QUERY_FAILED: 422,
};
const MAX_BODY = 1024 * 1024;
// The single-file build inlines its script and styles.
const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'";

function send(res: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined) {
    res.writeHead(status).end();
    return;
  }
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
}

function fail(res: ServerResponse, code: ErrorCode, message: string, status = STATUS[code]): void {
  send(res, status, { error: { code, message } });
}

// Hash first so the lengths match and the comparison is constant-time.
function tokenMatches(given: string | undefined, token: string): boolean {
  if (given === undefined) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(given), digest(token));
}

function match(route: string, path: string): Record<string, string> | undefined {
  const want = route.split("/");
  const got = path.split("/");
  if (want.length !== got.length) return undefined;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(":")) {
      try {
        params[want[i].slice(1)] = decodeURIComponent(got[i]);
      } catch {
        return undefined;
      }
    } else if (want[i] !== got[i]) return undefined;
  }
  return params;
}

type Body = { ok: true; value: unknown } | { ok: false; status: number; code: ErrorCode; message: string };

async function readBody(req: IncomingMessage, needed: boolean, maxBody = MAX_BODY): Promise<Body> {
  const hasBody = needed || Number(req.headers["content-length"] ?? 0) > 0 || req.headers["transfer-encoding"] !== undefined;
  if (!hasBody) return { ok: true, value: undefined };
  const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") {
    req.resume();
    return { ok: false, status: 415, code: "INVALID_ARGUMENT", message: "Content-Type must be application/json" };
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= maxBody) chunks.push(chunk); // keep draining so the client gets its answer
  }
  if (size > maxBody) return { ok: false, status: 413, code: "INVALID_ARGUMENT", message: "Request body is too large" };
  if (size === 0) return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch {
    return { ok: false, status: 400, code: "INVALID_ARGUMENT", message: "Request body is not valid JSON" };
  }
}

export function createHttpServer(options: { token: string; html: () => string; routes: (Route | StreamRoute)[] }): Server {
  const server: Server = createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) fail(res, "QUERY_FAILED", "Internal error");
      else res.end();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const port = (server.address() as AddressInfo | null)?.port;
    const host = req.headers.host;
    if (port === undefined || (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)) {
      req.resume();
      return fail(res, "FORBIDDEN", "Forbidden");
    }
    const url = new URL(req.url ?? "/", `http://${host}`);
    const method = req.method ?? "GET";

    if (url.pathname === "/") {
      if (method !== "GET") return fail(res, "NOT_FOUND", "Not found");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": CSP });
      res.end(options.html().replaceAll("%STUDIO_TOKEN%", options.token));
      return;
    }
    if (!url.pathname.startsWith("/api/")) return fail(res, "NOT_FOUND", "Not found");

    const given = req.headers["x-studio-token"];
    const origin = req.headers.origin;
    if (typeof given !== "string" || !tokenMatches(given, options.token) || (origin !== undefined && origin !== `http://${host}`)) {
      req.resume();
      return fail(res, "FORBIDDEN", "Forbidden");
    }

    let route: Route | StreamRoute | undefined;
    let params: Record<string, string> = {};
    for (const candidate of options.routes) {
      const found = candidate.method === method ? match(candidate.path, url.pathname) : undefined;
      if (found) {
        route = candidate;
        params = found;
        break;
      }
    }
    if (!route) {
      req.resume();
      return fail(res, "NOT_FOUND", "Not found");
    }

    const body = await readBody(req, method === "POST" || method === "PUT", "stream" in route ? route.maxBody : undefined);
    if (!body.ok) return fail(res, body.code, body.message, body.status);

    try {
      if ("stream" in route) {
        const controller = new AbortController();
        res.on("close", () => {
          if (!res.writableFinished) controller.abort();
        });
        if (res.destroyed) controller.abort(); // gone while the body was read: "close" has already fired
        await route.handle({ params, query: url.searchParams, body: body.value, response: res, signal: controller.signal });
        return;
      }
      const result = await route.handle({ params, query: url.searchParams, body: body.value });
      send(res, result === undefined ? 204 : 200, result);
    } catch (error) {
      // Once streaming has begun the status is sent; all that is left is to end it.
      if (res.headersSent) res.end();
      else if (error instanceof ApiFailure) fail(res, error.code, error.message);
      else if (error instanceof ZodError) fail(res, "INVALID_ARGUMENT", z.prettifyError(error));
      else fail(res, "QUERY_FAILED", error instanceof Error ? error.message : String(error));
    }
  }

  return server;
}
