import { mkdtempSync, rmSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ConnectionSettings } from "../src/api.ts";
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

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "studio-int-"));
  const store = openStore(dir, []);
  // A rejecting keychain, so the real one is never touched.
  const secrets = createSecrets(() => Promise.reject(new Error("none")));
  connections = createConnections(store, secrets);
  const env = {};
  server = createHttpServer({ token, html: () => "", routes: studioRoutes(connections, store, { secrets, env, makeModel: async () => { throw new Error("no model in this test"); } }) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await connections.closeAll();
  rmSync(dir, { recursive: true, force: true });
});

function call(method: string, path: string, body?: unknown) {
  return new Promise<{ status: number; json: any }>((resolve, reject) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${port}`, "x-studio-token": token };
    if (body !== undefined) headers["content-type"] = "application/json";
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : undefined }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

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

  it("stops a write on a read connection before the database sees it", async () => {
    const res = await query("CREATE (:StudioProbe)");
    expect(res.status).toBe(422);
    const count = await query("MATCH (n:StudioProbe) RETURN count(n) AS c");
    expect(count.json.table.rows).toEqual([[0]]);
  });
});
