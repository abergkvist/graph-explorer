import { describe, expect, it } from "vitest";
import type { GraphResult } from "@mcp-graph-explorer/normalizer";
import { modelContext, parseResult } from "../src/model.ts";

const result = (partial: Partial<GraphResult>): GraphResult => ({
  nodes: [],
  edges: [],
  table: { columns: [], rows: [] },
  meta: { danglingEdges: 0, truncated: [], autoConnectedEdges: 0, dialect: "neo4j" },
  ...partial,
});

describe("view model", () => {
  it("tells the model the whole state, as each update replaces the one before", () => {
    const shown = result({
      nodes: [{ id: "1", labels: ["Station"], props: { name: "Falun C" } }, { id: "2", labels: ["Junction"], props: {} }],
      edges: [{ id: "e", type: "CONNECTS", source: "1", target: "2", props: { note: "x".repeat(5000) } }],
      query: { answer_query: "MATCH (n) RETURN n" },
    });
    expect(modelContext(shown, null, false)).toBeUndefined();
    const node = modelContext(shown, { kind: "node", id: "1" }, true)!;
    expect(node).toContain("MATCH (n) RETURN n");
    expect(node).toContain("2 nodes, 1 relationship");
    expect(node).toContain("Falun C");
    const edge = modelContext(shown, { kind: "edge", id: "e" }, false)!;
    expect(edge).toContain("CONNECTS");
    expect(edge).not.toContain("MATCH");
    expect(edge.length).toBeLessThan(2000);
  });
  it("rejects payloads that would crash the rendering", () => {
    const ok = { id: "1", labels: [], props: {} };
    expect(parseResult(result({ nodes: [{ id: "1" } as never] }))).toBeUndefined();
    expect(parseResult(result({ nodes: [ok], edges: [{ id: "e", type: "T", source: "1", target: "2", props: {} }] }))).toBeUndefined();
    expect(parseResult(result({ nodes: [ok], edges: [{ id: "e", type: "T", source: "1", target: "1", props: {} }] }))).toBeDefined();
  });
  it("keeps a usable query and drops a broken one without losing the result", () => {
    const query = { answer_query: "RETURN 1" };
    expect(parseResult(result({ query }))?.query).toEqual(query);
    for (const broken of [{}, { answer_query: 1 }, { answer_query: "A", context_query: 2 }, "A", null]) {
      const parsed = parseResult(result({ query: broken as never }));
      expect(parsed).toBeDefined();
      expect(parsed!.query).toBeUndefined();
    }
  });
  it("rejects unexpected payloads", () => {
    for (const bad of [undefined, null, "x", {}, { nodes: 1 }]) expect(parseResult(bad)).toBeUndefined();
    expect(parseResult(result({}))).toEqual(result({}));
  });
});
