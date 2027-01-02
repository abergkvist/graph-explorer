import { mkdtempSync, rmSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ConnectionSettings } from "../src/api.ts";
import { createChatGpt } from "../src/server/chatgpt.ts";
import { createConnections, type Connections } from "../src/server/connections.ts";
import { createHttpServer } from "../src/server/http.ts";
import { studioRoutes } from "../src/server/routes.ts";
import { createSecrets } from "../src/server/secrets.ts";
import { openStore } from "../src/server/store.ts";

// The docker/compose.yaml databases, as in server/test/server.int.test.ts.
const targets: { name: string; settings: ConnectionSettings; password?: string }[] = [
  { name: "neo4j", password: "graphexplorer", settings: { kind: "bolt", name: "neo4j", dialect: "neo4j", uri: "bolt://localhost:7687", user: "neo4j", accessMode: "read" } },
  { name: "memgraph", settings: { kind: "bolt", name: "memgraph", dialect: "memgraph", uri: "bolt://localhost:7688", user: "", accessMode: "read" } },
  { name: "arcadedb", password: "graphexplorer", settings: { kind: "bolt", name: "arcadedb", dialect: "arcadedb", uri: "bolt://localhost:7692", user: "root", database: "graph", accessMode: "read" } },
];

const token = "test-token";
let dir: string;
let server: Server;
let connections: Connections;
let port: number;

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const finish = (reason: "stop" | "tool-calls") => ({ type: "finish", finishReason: { unified: reason, raw: undefined }, usage });
const stream = (chunks: unknown[]) => ({ stream: simulateReadableStream({ chunks, initialDelayInMs: null, chunkDelayInMs: null }) });
const callTool = (toolName: string, input: object, n: number) =>
  stream([{ type: "tool-call", toolCallId: `call-${n}`, toolName, input: JSON.stringify(input) }, finish("tool-calls")]);

/** Schema, a count, then a write; the run's last step answers in text. */
function scriptedAgent() {
  const steps = [
    () => callTool("get_schema", {}, 1),
    () => callTool("query_cypher", { query: "MATCH (n) RETURN count(n) AS c" }, 2),
    () => callTool("query_cypher", { query: "CREATE (:AgentProbe)" }, 3),
    () => stream([{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "done" }, { type: "text-end", id: "t" }, finish("stop")]),
  ];
  let i = 0;
  return new MockLanguageModelV4({ doStream: async () => steps[Math.min(i++, steps.length - 1)]!() });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "studio-int-"));
  const store = openStore(dir);
  // A rejecting keychain, so the real one is never touched.
  const secrets = createSecrets(() => Promise.reject(new Error("none")));
  connections = createConnections(store, secrets);
  const env = {};
  server = createHttpServer({ token, html: () => "", routes: studioRoutes(connections, store, { secrets, chatgpt: createChatGpt({ store, secrets }), env, makeModel: async () => scriptedAgent() }) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await connections.closeAll();
  rmSync(dir, { recursive: true, force: true });
});

function call(method: string, path: string, body?: unknown) {
  return new Promise<{ status: number; json: any; text: string }>((resolve, reject) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${port}`, "x-studio-token": token };
    if (body !== undefined) headers["content-type"] = "application/json";
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      // The chat streams event lines, not JSON.
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text, json: text && path !== "/api/chat" ? JSON.parse(text) : undefined }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const outputs = (text: string) =>
  text
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)))
    .filter((chunk) => chunk.type === "tool-output-available")
    .map((chunk) => chunk.output);

describe.each(targets)("$name", ({ name, settings, password }) => {
  let id: string;
  const query = (answer_query: string) => call("POST", `/api/connections/${id}/query`, { query: { answer_query } });

  beforeAll(async () => {
    const res = await call("POST", "/api/connections", { settings, password });
    expect(res.status).toBe(200);
    id = res.json.id;
  });

  it("reads the schema and runs a query through the API", async () => {
    const schema = await call("GET", `/api/connections/${id}/schema`);
    expect(schema.status).toBe(200);
    expect(schema.json.labels.length).toBeGreaterThan(0);

    const res = await query("MATCH (n) RETURN n LIMIT 5");
    expect(res.status).toBe(200);
    expect(res.json.nodes.length).toBeGreaterThan(0);
    expect(res.json.meta.dialect).toBe(name);
  });

  // Memgraph lists procedures only.
  it("lists the database's procedures for completion", async () => {
    const res = await call("GET", `/api/connections/${id}/names`);
    expect(res.status).toBe(200);
    expect(res.json.procedures.length).toBeGreaterThan(0);
  });

  it("stops a write on a read connection before the database sees it", async () => {
    const res = await query("CREATE (:StudioProbe)");
    expect(res.status).toBe(422);
    const count = await query("MATCH (n:StudioProbe) RETURN count(n) AS c");
    expect(count.json.table.rows).toEqual([[0]]);
  });

  it(`${name}: the agent reads the schema, queries and cannot write`, async () => {
    const saved = await call("POST", "/api/connections", { settings: { ...settings, name: `${name} write`, accessMode: "write" }, password });
    const writeId = saved.json.id;
    expect((await call("PUT", "/api/ai", { settings: { provider: "anthropic", model: "mock", maxToolCalls: 20 } })).status).toBe(200);
    const res = await call("POST", "/api/chat", {
      connectionId: writeId,
      messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "How many nodes?" }] }],
    });
    expect(res.status).toBe(200);
    const [schema, count, write] = outputs(res.text);
    expect(schema.labels.length).toBeGreaterThan(0);
    expect(count.table.rows[0][0]).toBeGreaterThan(0);
    expect(write.error).toBe("The assistant only reads, and this query changes data. Pass it to suggest_query so the user can run it.");
    const probes = await call("POST", `/api/connections/${writeId}/query`, { query: { answer_query: "MATCH (n:AgentProbe) RETURN count(n) AS c" } });
    expect(probes.json.table.rows).toEqual([[0]]);
  });

  // Memgraph's Docker service has no auth, so it takes any password.
  it.skipIf(password === undefined)(`${name}: a wrong password answers AUTH_FAILED`, async () => {
    const saved = await call("POST", "/api/connections", { settings: { ...settings, name: `${name} wrong` }, password: "wrong-password" });
    const res = await call("GET", `/api/connections/${saved.json.id}/schema`);
    expect(res.status).toBe(401);
    expect(res.json.error.code).toBe("AUTH_FAILED");
  });
});
