import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli.ts";
import { loadConfig } from "../src/config.ts";
import { createSelectionStore } from "../src/selection.ts";
import { createCaptionStore } from "../src/captions.ts";
import { createViewQueryStore } from "../src/view-query.ts";

describe("loadConfig", () => {
  it("is read-only unless write mode is chosen explicitly", () => {
    const bolt = { GRAPH_URI: "bolt://x" };
    expect(loadConfig(bolt).accessMode).toBe("read");
    expect(loadConfig({ ...bolt, GRAPH_ACCESS_MODE: "write" }).accessMode).toBe("write");
    expect(() => loadConfig({ ...bolt, GRAPH_ACCESS_MODE: "rw" })).toThrow(/GRAPH_ACCESS_MODE/);
    expect(loadConfig({ ...bolt, GRAPH_DIALECT: "arcadedb" }).dialect).toBe("arcadedb");
    expect(loadConfig({ ...bolt, GRAPH_DIALECT: "relatedb" }).dialect).toBe("relatedb");
    expect(() => loadConfig({ ...bolt, GRAPH_DIALECT: "arango" })).toThrow(/neo4j, memgraph, arcadedb, relatedb/);
  });
  it("requires an explicit database connection", () => {
    expect(() => loadConfig({})).toThrow(/No database connection configured/);
    expect(() => loadConfig({ GRAPH_USER: "neo4j" })).toThrow(/GRAPH_URI is required/);
  });
  it("supports an explicit embedded Relate store", () => {
    const store = resolve("graphs/mine.rl");
    expect(loadConfig({ GRAPH_STORE: "graphs/mine.rl" })).toMatchObject({ relate: { store }, uri: `relate:${store}` });
  });
  it("refuses settings that do not go together", () => {
    expect(() => loadConfig({ GRAPH_STORE: "a.rl", GRAPH_URI: "bolt://x" })).toThrow(/GRAPH_STORE.*GRAPH_URI/);
    expect(() => loadConfig({ GRAPH_STORE: "a.rl", GRAPH_ACCESS_MODE: "write" })).toThrow(/Write mode.*Relate/);
  });
});

describe("parseCommand", () => {
  it("opens the studio by default and the MCP server on request", () => {
    expect(parseCommand([], true)).toEqual({ run: "studio", argv: [] });
    expect(parseCommand(["--port", "7500"], true)).toEqual({ run: "studio", argv: ["--port", "7500"] });
    expect(parseCommand(["studio", "--no-open"], false)).toEqual({ run: "studio", argv: ["--no-open"] });
    expect(parseCommand(["mcp"], false)).toEqual({ run: "mcp" });
  });
  it("tells an MCP client that forgot the argument what to add", () => {
    expect(parseCommand([], false)).toMatchObject({ run: "usage", exitCode: 1, message: expect.stringMatching(/add the argument "mcp"/) });
  });
  it("shows usage for --help and for anything unknown", () => {
    expect(parseCommand(["--help"], true)).toMatchObject({ run: "usage", exitCode: 0 });
    expect(parseCommand(["mpc"], true)).toMatchObject({ run: "usage", exitCode: 1 });
    expect(parseCommand(["mcp", "extra"], true)).toMatchObject({ run: "usage", exitCode: 1 });
  });
});

describe("selection store", () => {
  it("round-trips the selection per connection and clears it", () => {
    const env = { GRAPH_STATE_DIR: mkdtempSync(join(tmpdir(), "gx-")) };
    const a = createSelectionStore({ uri: "bolt://a" }, env);
    const b = createSelectionStore({ uri: "bolt://b" }, env);
    a.write("n1");
    expect(a.read()?.nodeId).toBe("n1");
    expect(b.read()).toBeUndefined();
    a.write(null);
    expect(a.read()).toBeUndefined();
  });
});

describe("view query store", () => {
  it("round-trips the query apart from the selection and clears it", () => {
    const env = { GRAPH_STATE_DIR: mkdtempSync(join(tmpdir(), "gx-")) };
    const queries = createViewQueryStore({ uri: "bolt://a" }, env);
    const selection = createSelectionStore({ uri: "bolt://a" }, env);
    queries.write({ answer_query: "RETURN 1" });
    expect(queries.read()?.query).toEqual({ answer_query: "RETURN 1" });
    expect(selection.read()).toBeUndefined();
    queries.write(null);
    expect(queries.read()).toBeUndefined();
  });
});

describe("caption store", () => {
  it("keeps the chosen captions per connection and forgets them when none are left", () => {
    const env = { GRAPH_STATE_DIR: mkdtempSync(join(tmpdir(), "gx-")) };
    const a = createCaptionStore({ uri: "bolt://a" }, env);
    expect(a.read()).toEqual({});
    a.write({ Stop: "signature" });
    expect(a.read()).toEqual({ Stop: "signature" });
    expect(createCaptionStore({ uri: "bolt://b" }, env).read()).toEqual({});
    a.write({});
    expect(a.read()).toEqual({});
  });
});
