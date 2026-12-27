import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ApiFailure, createHttpServer, type Route } from "../src/server/http.ts";

const token = "secret-token-123";
let server: Server | undefined;

const routes: Route[] = [
  { method: "GET", path: "/api/ping", handle: async () => ({ ok: true }) },
  { method: "POST", path: "/api/echo/:id", handle: async (r) => ({ id: r.params.id, body: r.body }) },
  { method: "GET", path: "/api/pw", handle: async () => { throw new ApiFailure("PASSWORD_REQUIRED", "need password"); } },
  { method: "GET", path: "/api/boom", handle: async () => { throw new Error("syntax"); } },
];

async function start(): Promise<number> {
  server = createHttpServer({ token, html: () => "<html>%STUDIO_TOKEN%</html>", routes });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((resolve) => s.close(() => resolve()));
});

function call(port: number, method: string, path: string, headers: Record<string, string>, body?: string) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: data }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

const api = (port: number, extra: Record<string, string> = {}) => ({ host: `127.0.0.1:${port}`, "x-studio-token": token, ...extra });

describe("studio http server", () => {
  it("serves the page with the token, and only to its own host", async () => {
    const port = await start();
    const ok = await call(port, "GET", "/", { host: `localhost:${port}` });
    expect(ok.status).toBe(200);
    expect(ok.body).toContain(token);
    const bad = await call(port, "GET", "/", { host: `evil.example:${port}` });
    expect(bad.status).toBe(403);
    expect(bad.body).not.toContain(token);
  });

  it("rejects API calls without the right token", async () => {
    const port = await start();
    const host = `127.0.0.1:${port}`;
    expect((await call(port, "GET", "/api/ping", { host })).status).toBe(403);
    expect((await call(port, "GET", "/api/ping", { host, "x-studio-token": "wrong" })).status).toBe(403);
    expect((await call(port, "GET", "/api/ping", api(port))).status).toBe(200);
  });

  it("rejects a rebound host even with the token", async () => {
    const port = await start();
    expect((await call(port, "GET", "/api/ping", { ...api(port), host: `evil.example:${port}` })).status).toBe(403);
    expect((await call(port, "GET", "/api/ping", { ...api(port), host: "127.0.0.1:1" })).status).toBe(403);
  });

  it("rejects a foreign Origin", async () => {
    const port = await start();
    expect((await call(port, "GET", "/api/ping", api(port, { origin: "http://evil.example" }))).status).toBe(403);
    expect((await call(port, "GET", "/api/ping", api(port, { origin: "null" }))).status).toBe(403);
    expect((await call(port, "GET", "/api/ping", api(port, { origin: `http://127.0.0.1:${port}` }))).status).toBe(200);
  });

  it("maps failures to codes", async () => {
    const port = await start();
    const pw = await call(port, "GET", "/api/pw", api(port));
    expect(pw.status).toBe(401);
    expect(JSON.parse(pw.body).error.code).toBe("PASSWORD_REQUIRED");
    const boom = await call(port, "GET", "/api/boom", api(port));
    expect(boom.status).toBe(422);
    expect(JSON.parse(boom.body).error).toEqual({ code: "QUERY_FAILED", message: "syntax" });
    const missing = await call(port, "GET", "/api/nope", api(port));
    expect(missing.status).toBe(404);
    expect((await call(port, "GET", "/other", { host: `127.0.0.1:${port}` })).status).toBe(404);
  });

  it("needs a JSON body", async () => {
    const port = await start();
    const text = await call(port, "POST", "/api/echo/7", api(port, { "content-type": "text/plain" }), "hi");
    expect(text.status).toBe(415);
    const json = await call(port, "POST", "/api/echo/7", api(port, { "content-type": "application/json" }), '{"a":1}');
    expect(json.status).toBe(200);
    expect(JSON.parse(json.body)).toEqual({ id: "7", body: { a: 1 } });
    const big = await call(port, "POST", "/api/echo/7", api(port, { "content-type": "application/json" }), JSON.stringify({ x: "a".repeat(1024 * 1024) }));
    expect(big.status).toBe(413);
    const bad = await call(port, "POST", "/api/echo/7", api(port, { "content-type": "application/json" }), "{nope");
    expect(bad.status).toBe(400);
  });
});
