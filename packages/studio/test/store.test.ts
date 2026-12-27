import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { describe, expect, it } from "vitest";
import type { ConnectionSettings } from "../src/api.ts";
import { studioDir } from "../src/server/paths.ts";
import { openStore } from "../src/server/store.ts";

const example: ConnectionSettings = { kind: "relate", name: "Example", store: "example" };
const bolt: ConnectionSettings = { kind: "bolt", name: "Local", uri: "bolt://localhost:7687", user: "neo4j", dialect: "neo4j", accessMode: "read" };
const query = { cypher: "RETURN 1" } as never;
const tmp = () => mkdtemp(join(tmpdir(), "studio-"));

describe("studio.json store", () => {
  it("seeds the connections on first start and saves them", async () => {
    const dir = await tmp();
    const store = openStore(dir, [example]);
    expect(store.connections()).toHaveLength(1);
    expect(store.connections()[0]!.kind).toBe("relate");
    expect(JSON.parse(await readFile(join(dir, "studio.json"), "utf8")).version).toBe(1);
  });

  it("keeps what was saved across opens", async () => {
    const dir = await tmp();
    const a = openStore(dir, [example]);
    const c = a.saveConnection(bolt);
    a.saveQuery({ name: "q", query });
    a.addHistory({ connectionId: c.id, query, ranAt: "2026-01-01T00:00:00Z" });
    const b = openStore(dir, [example]);
    expect(b.connections().map((x) => x.name)).toEqual(["Example", "Local"]);
    expect(b.saved()).toHaveLength(1);
    expect(b.history()).toHaveLength(1);
  });

  it("keeps ai settings and reads an old file without them", async () => {
    const dir = await tmp();
    const ai = { provider: "ollama" as const, model: "llama3", baseUrl: "http://localhost:11434", maxToolCalls: 20 };
    const a = openStore(dir, [example]);
    expect(a.ai()).toBeUndefined();
    a.saveAi(ai);
    expect(openStore(dir, [example]).ai()).toEqual(ai);
    const file = join(dir, "studio.json");
    const { ai: _dropped, ...old } = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify(old));
    expect(openStore(dir, [example]).ai()).toBeUndefined();
  });

  it("refuses an ai that is not an object", async () => {
    const dir = await tmp();
    const file = join(dir, "studio.json");
    await writeFile(file, JSON.stringify({ version: 1, ai: "nope" }));
    expect(() => openStore(dir, [example])).toThrow(file);
  });

  it("refuses a file that is not JSON and leaves it alone", async () => {
    const dir = await tmp();
    const file = join(dir, "studio.json");
    await writeFile(file, "{oops");
    expect(() => openStore(dir, [example])).toThrow(file);
    expect(await readFile(file, "utf8")).toBe("{oops");
  });

  it("refuses valid JSON of the wrong shape and leaves it alone", async () => {
    for (const content of ["[]", "42", "null", '{"connections":"oops"}', '{"connections":[{"name":"no id"}]}', '{"saved":[null]}']) {
      const dir = await tmp();
      const file = join(dir, "studio.json");
      await writeFile(file, content);
      expect(() => openStore(dir, [example])).toThrow(file);
      expect(await readFile(file, "utf8")).toBe(content);
    }
  });

  it("keeps the newest 200 history entries", async () => {
    const store = openStore(await tmp(), []);
    for (let i = 0; i < 205; i++) store.addHistory({ connectionId: "c", query, ranAt: String(i) });
    expect(store.history()).toHaveLength(200);
    expect(store.history()[0]!.ranAt).toBe("204");
  });

  it("filters history by connection", async () => {
    const store = openStore(await tmp(), []);
    store.addHistory({ connectionId: "a", query, ranAt: "1" });
    store.addHistory({ connectionId: "b", query, ranAt: "2" });
    expect(store.history("a").map((h) => h.ranAt)).toEqual(["1"]);
  });
});

describe("studioDir", () => {
  it("resolves per platform", () => {
    const home = "/home/u";
    const cases: [NodeJS.ProcessEnv, NodeJS.Platform, string][] = [
      [{ GRAPH_EXPLORER_STUDIO_DIR: "/x" }, "linux", "/x"],
      [{}, "darwin", "/home/u/Library/Application Support/mcp-graph-explorer"],
      [{ APPDATA: "C:\\Users\\u\\AppData\\Roaming" }, "win32", win32.join("C:\\Users\\u\\AppData\\Roaming", "mcp-graph-explorer")],
      [{ XDG_CONFIG_HOME: "/xdg" }, "linux", "/xdg/mcp-graph-explorer"],
      [{}, "linux", "/home/u/.config/mcp-graph-explorer"],
    ];
    for (const [env, platform, expected] of cases) expect(studioDir(env, platform, home)).toBe(expected);
  });
});
