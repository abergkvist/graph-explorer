import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardReads, type QueryRunner, type RunResult } from "@graph-explorer/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionSettings } from "../src/api.ts";
import { createChatGpt } from "../src/server/chatgpt.ts";
import { createConnections } from "../src/server/connections.ts";
import { createHttpServer } from "../src/server/http.ts";
import { studioRoutes } from "../src/server/routes.ts";
import { createSecrets } from "../src/server/secrets.ts";
import { openStore } from "../src/server/store.ts";

const token = "test-token";
const bolt = (extra: Partial<Extract<ConnectionSettings, { kind: "bolt" }>> = {}): ConnectionSettings => ({
  kind: "bolt", name: "db", uri: "bolt://localhost:7687", user: "neo4j", dialect: "neo4j", accessMode: "read", ...extra,
});

let dir: string;
let server: Server | undefined;
let made: { settings: ConnectionSettings; password: string; calls: { cypher: string; write?: boolean }[]; closed: boolean }[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "studio-api-"));
  made = [];
});
afterEach(async () => {
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((resolve) => s.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

async function start(env: NodeJS.ProcessEnv = {}): Promise<number> {
  const store = openStore(dir);
  const secrets = createSecrets(() => Promise.reject(new Error("none")));
  const connections = createConnections(store, secrets, (settings, password) => {
    const record = { settings, password, calls: [] as { cypher: string; write?: boolean }[], closed: false };
    made.push(record);
    const inner: QueryRunner = {
      accessMode: settings.kind === "bolt" ? settings.accessMode : "read",
      async run(cypher, _params, _max, write): Promise<RunResult> {
        record.calls.push({ cypher, write });
        if (cypher.includes("FAIL")) throw new Error("syntax error");
        if (cypher.includes("DENIED")) throw Object.assign(new Error("unauthorized"), { code: "Neo.ClientError.Security.Unauthorized" });
        return { keys: ["a"], rows: [[1]], truncated: false, changes: write ? { nodesCreated: 1 } : undefined };
      },
      runShow: async () => ({ keys: [], rows: [], truncated: false }),
      close: async () => {
        record.closed = true;
      },
    };
    return guardReads(inner);
  });
  server = createHttpServer({ token, html: () => "", routes: studioRoutes(connections, store, { secrets, chatgpt: createChatGpt({ store, secrets }), env, makeModel: async () => { throw new Error("no model in this test"); } }) });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

function call(port: number, method: string, path: string, body?: unknown) {
  return new Promise<{ status: number; text: string; json: any }>((resolve, reject) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${port}`, "x-studio-token": token };
    if (body !== undefined) headers["content-type"] = "application/json";
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text, json: text ? JSON.parse(text) : undefined }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const create = async (port: number, settings: ConnectionSettings, extra: object = {}) =>
  (await call(port, "POST", "/api/connections", { settings, ...extra })).json as { id: string };
const query = (port: number, id: string, answer_query: string) =>
  call(port, "POST", `/api/connections/${id}/query`, { query: { answer_query } });

describe("AI settings API", () => {
  const settings = { provider: "anthropic", model: "m", maxToolCalls: 20 };

  it("PUT /api/ai keeps the key out of the answer and studio.json", async () => {
    const port = await start();
    const put = await call(port, "PUT", "/api/ai", { settings, key: "sk-test-secret" });
    const get = await call(port, "GET", "/api/ai");
    for (const text of [put.text, get.text, readFileSync(join(dir, "studio.json"), "utf8")]) expect(text).not.toContain("sk-test-secret");
    expect(get.json.keys.anthropic).toBe("session");
    expect(get.json.settings).toEqual(settings);
  });

  it("ChatGPT needs a sign-in, which the page opens", async () => {
    const port = await start({ OPENAI_API_KEY: "x" });
    expect((await call(port, "GET", "/api/ai")).json.chatgpt).toEqual({ place: "none", known: false, pending: false });
    expect((await call(port, "GET", "/api/ai/models?provider=chatgpt")).json).toEqual({ models: [], error: expect.stringContaining("not signed in") });
    const { json } = await call(port, "POST", "/api/ai/chatgpt/sign-in", { remember: false });
    expect(json.url).toMatch(/^https:\/\/auth\.openai\.com\//);
    expect((await call(port, "GET", "/api/ai")).json.chatgpt.pending).toBe(true);
    expect((await call(port, "DELETE", "/api/ai/chatgpt")).json).toEqual({ revoked: true });
    expect((await call(port, "GET", "/api/ai")).json.chatgpt.pending).toBe(false);
  });

  it("the key comes from the environment when none is stored", async () => {
    const port = await start({ ANTHROPIC_API_KEY: "x" });
    expect((await call(port, "GET", "/api/ai")).json.keys).toEqual({ anthropic: "env", openai: "none" });
  });

  it("maxToolCalls outside 1-50 is refused", async () => {
    const port = await start();
    for (const maxToolCalls of [0, 51, 1.5]) {
      expect((await call(port, "PUT", "/api/ai", { settings: { ...settings, maxToolCalls } })).status).toBe(400);
    }
  });

  it("GET /api/ai/models reports an unreachable Ollama as an error, not a failure", async () => {
    const port = await start();
    const res = await call(port, "GET", `/api/ai/models?provider=ollama&baseUrl=${encodeURIComponent("http://127.0.0.1:9")}`);
    expect(res.status).toBe(200);
    expect(res.json.models).toEqual([]);
    expect(res.json.error).toBeTruthy();
  });

  it("POST /api/ai/models with a candidate key does not store it", async () => {
    const port = await start();
    const real = globalThis.fetch;
    // The provider answers 401 and echoes the key, as a careless upstream might.
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
      String(input).startsWith("https://api.anthropic.com") ? Promise.reject(new Error("bad key sk-candidate-secret")) : real(input, init),
    );
    try {
      const res = await call(port, "POST", "/api/ai/models", { provider: "anthropic", key: " sk-candidate-secret\n" });
      expect(res.status).toBe(200);
      expect(res.json.models).toEqual([]);
      expect(res.json.error).toBeTruthy();
      const get = await call(port, "GET", "/api/ai");
      expect(get.json.keys.anthropic).toBe("none");
      for (const text of [res.text, get.text, readFileSync(join(dir, "studio.json"), "utf8")]) expect(text).not.toContain("sk-candidate-secret");
    } finally {
      spy.mockRestore();
    }
  });

  it("a provider 401 on the model list says the key was refused", async () => {
    const port = await start({ ANTHROPIC_API_KEY: "sk-env-secret" });
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
      String(input).startsWith("https://api.anthropic.com") ? Promise.resolve(new Response("invalid key sk-env-secret", { status: 401 })) : real(input, init),
    );
    try {
      const res = await call(port, "GET", "/api/ai/models?provider=anthropic");
      expect(res.json).toEqual({ models: [], error: "The Anthropic key was refused." });
    } finally {
      spy.mockRestore();
    }
  });
});

describe("studio API", () => {
  it("a connection keeps its ontology path, not the file", async () => {
    const port = await start();
    const file = join(dir, "ontology.txt");
    writeFileSync(file, "marker-ontology-content");
    const saved = await call(port, "POST", "/api/connections", { settings: bolt({ ontology: file }) });
    expect(saved.status).toBe(200);
    const stored = readFileSync(join(dir, "studio.json"), "utf8");
    expect(stored).toContain(file);
    expect(stored).not.toContain("marker-ontology-content");

    const missing = await call(port, "POST", "/api/connections", { settings: bolt({ ontology: join(dir, "nope.txt") }) });
    expect(missing.status).toBe(400);
    expect(missing.text).toContain("No file at");

    const relative = await call(port, "POST", "/api/connections", { settings: bolt({ ontology: "ontology.txt" }) });
    expect(relative.status).toBe(400);
    expect(relative.json.error).toMatchObject({ code: "INVALID_ARGUMENT", message: "Use an absolute path for the ontology file." });
  });

  it("never returns or stores a password", async () => {
    const port = await start();
    const { id } = await create(port, bolt(), { password: "s3cret-pw", remember: false });
    const list = await call(port, "GET", "/api/connections");
    const failing = await query(port, id, "FAIL");
    const created = await call(port, "POST", "/api/connections", { settings: bolt(), password: "s3cret-pw" });
    for (const text of [list.text, failing.text, created.text, readFileSync(join(dir, "studio.json"), "utf8")]) {
      expect(text).not.toContain("s3cret-pw");
    }
    expect(list.json[0].password).toBe("session");
    expect(made[0].password).toBe("s3cret-pw");

    const before = readFileSync(join(dir, "studio.json"), "utf8");
    const userinfo = await call(port, "POST", "/api/connections", { settings: { ...bolt(), uri: "neo4j+s://neo4j:uri-pw@host" } });
    expect(userinfo.status).toBe(400);
    expect(userinfo.text).not.toContain("uri-pw");
    expect(readFileSync(join(dir, "studio.json"), "utf8")).toBe(before);
  });

  it("asks for a password it does not have", async () => {
    const port = await start();
    const { id } = await create(port, bolt());
    const first = await query(port, id, "RETURN 1");
    expect(first.status).toBe(401);
    expect(first.json.error.code).toBe("PASSWORD_REQUIRED");
    expect((await call(port, "POST", `/api/connections/${id}/password`, { password: "pw", remember: false })).status).toBe(200);
    expect((await query(port, id, "RETURN 1")).status).toBe(200);
  });

  it("a Bolt auth failure answers AUTH_FAILED", async () => {
    const port = await start();
    const { id } = await create(port, bolt({ user: "" }));
    const res = await query(port, id, "DENIED");
    expect(res.status).toBe(401);
    expect(res.json.error.code).toBe("AUTH_FAILED");
  });

  it("rejects a write on a read connection before it reaches the database", async () => {
    const port = await start();
    const { id } = await create(port, bolt({ user: "" }));
    const res = await query(port, id, "CREATE (n) RETURN n");
    expect(res.status).toBe(422);
    expect(res.json.error.message).toContain("read-only");
    expect(made[0].calls.some((c) => c.cypher.includes("CREATE"))).toBe(false);
  });

  it("commits a write on a write connection", async () => {
    const port = await start();
    const { id } = await create(port, bolt({ user: "", accessMode: "write" }));
    const res = await query(port, id, "CREATE (n) RETURN n");
    expect(res.status).toBe(200);
    expect(res.json.meta.changes).toEqual({ nodesCreated: 1 });
    expect(made[0].calls.find((c) => c.cypher.includes("CREATE"))?.write).toBe(true);
  });

  it("uses new settings after an edit", async () => {
    const port = await start();
    const { id } = await create(port, bolt({ user: "" }));
    await query(port, id, "RETURN 1");
    const put = await call(port, "PUT", `/api/connections/${id}`, { settings: bolt({ user: "", uri: "bolt://other:7687", accessMode: "write" }) });
    expect(put.status).toBe(200);
    await query(port, id, "RETURN 1");
    expect(made).toHaveLength(2);
    expect(made[0].closed).toBe(true);
    expect(made[1].settings).toMatchObject({ uri: "bolt://other:7687", accessMode: "write" });
  });

  it("records history, failures too", async () => {
    const port = await start();
    const { id } = await create(port, bolt({ user: "" }));
    await query(port, id, "RETURN 1");
    await query(port, id, "FAIL");
    const history = (await call(port, "GET", `/api/history?connectionId=${id}`)).json;
    expect(history).toHaveLength(2);
    expect(history[0].query.answer_query).toBe("FAIL");
    expect(history[0].error).toBe("syntax error");
    expect(history[1].error).toBeUndefined();
    expect((await call(port, "DELETE", "/api/history")).status).toBe(204);
  });

  it("clears the history of one connection only", async () => {
    const port = await start();
    const a = (await create(port, bolt({ user: "", name: "a" }))).id;
    const b = (await create(port, bolt({ user: "", name: "b" }))).id;
    await query(port, a, "RETURN 1");
    await query(port, b, "RETURN 2");
    expect((await call(port, "DELETE", "/api/history?connectionId=")).status).toBe(204);
    expect((await call(port, "GET", `/api/history?connectionId=${a}`)).json).toHaveLength(1);
    expect((await call(port, "DELETE", `/api/history?connectionId=${a}`)).status).toBe(204);
    expect((await call(port, "GET", `/api/history?connectionId=${a}`)).json).toEqual([]);
    expect((await call(port, "GET", `/api/history?connectionId=${b}`)).json).toHaveLength(1);
  });

  it("saves and deletes queries", async () => {
    const port = await start();
    const saved = (await call(port, "POST", "/api/saved", { name: "all", query: { answer_query: "MATCH (n) RETURN n" } })).json;
    expect((await call(port, "GET", "/api/saved")).json).toHaveLength(1);
    expect((await call(port, "DELETE", `/api/saved/${saved.id}`)).status).toBe(204);
    expect((await call(port, "GET", "/api/saved")).json).toEqual([]);
  });

  it("rejects an unknown dialect", async () => {
    const port = await start();
    const res = await call(port, "POST", "/api/connections", { settings: bolt({ dialect: "oracle" }) });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("INVALID_ARGUMENT");
  });

  it("deletes a connection", async () => {
    const port = await start();
    const { id } = await create(port, bolt({ user: "" }));
    await query(port, id, "RETURN 1");
    expect((await call(port, "DELETE", `/api/connections/${id}`)).status).toBe(204);
    expect(made[0].closed).toBe(true);
    expect((await query(port, id, "RETURN 1")).status).toBe(404);
  });
});

describe("connections", () => {
  it("does not keep a runner made with the old password while a new one is being stored", async () => {
    const secrets = createSecrets(() => Promise.reject(new Error("none")));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow = { ...secrets, set: async (...args: Parameters<typeof secrets.set>) => (await held, secrets.set(...args)) };
    const passwords: string[] = [];
    const store = openStore(dir);
    const connections = createConnections(store, slow, (_settings, password) => {
      passwords.push(password);
      return { accessMode: "read", run: async () => ({ keys: [], rows: [], truncated: false }), runShow: async () => ({ keys: [], rows: [], truncated: false }), close: async () => {} };
    });
    const { id } = await connections.save(bolt(), undefined);
    await secrets.set(id, "old", false);
    const pending = connections.setPassword(id, "new", false);
    await connections.use(id);
    release();
    await pending;
    await connections.use(id);
    expect(passwords).toEqual(["old", "new"]);
  });
});
