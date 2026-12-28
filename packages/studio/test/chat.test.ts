import { describe, expect, it } from "vitest";
import { chips, contextFor, fallbackQuery, shortSummary, stepOf, withoutChip } from "../src/app/chat.ts";

const tab = { title: "Query 1", draft: "MATCH (s:Station)\nRETURN s", selection: "RETURN s", error: "Unknown function" };
const node = { id: "4", labels: ["Station"], caption: "Odenplan", color: "#3b6fd4" };

describe("chat context", () => {
  it("contextFor takes the draft, the editor selection, the node and the last error", () => {
    const context = contextFor(tab, node);
    expect(context).toEqual({ draft: tab.draft, selection: "RETURN s", node: { id: "4", labels: ["Station"], caption: "Odenplan" }, error: "Unknown function" });
    expect(chips(context, "Query 1")).toEqual([
      { key: "draft", label: "Query 1" },
      { key: "selection", label: "Selection · 1 line" },
      { key: "node", label: "Odenplan" },
      { key: "error", label: "Error" },
    ]);
  });

  it("an empty draft gives no draft chip", () => {
    const context = contextFor({ title: "Query 2", draft: "  \n" });
    expect(context).toEqual({});
    expect(chips(context, "Query 2")).toEqual([]);
  });

  it("withoutChip removes one field", () => {
    const context = contextFor(tab, node);
    const { node: _, ...rest } = context;
    expect(withoutChip(context, "node")).toEqual(rest);
    expect(context.node).toBeDefined();
  });
});

describe("tool steps", () => {
  it("a tool output with an error is a failed step", () => {
    const part = { type: "tool-query_cypher", state: "output-available", input: { query: "MATCH (s:Sttion) RETURN s" }, output: { error: "Unknown label" } };
    expect(stepOf(part)).toEqual({ state: "failed", title: "Query failed: MATCH (s:Sttion) RETURN s" });
    const done = { ...part, output: { nodes: [], relationships: [], table: { columns: ["n"], rows: [[1], [2]] } } };
    expect(stepOf(done)).toEqual({ state: "done", title: "Queried: MATCH (s:Sttion) RETURN s · 2 rows" });
    expect(stepOf({ ...part, state: "input-available" }, true).state).toBe("failed");
  });

  it("get_ontology reads as \"Read the ontology\"", () => {
    const part = { type: "tool-get_ontology", state: "output-available", input: {}, output: { ontology: {} } };
    expect(stepOf(part).title).toBe("Read the ontology");
    expect(stepOf({ ...part, output: { error: "too big" } })).toEqual({ state: "failed", title: "Could not read the ontology" });
  });
});

describe("fallbackQuery", () => {
  const ran = (query: string, output: unknown = { nodes: [] }) => ({ type: "tool-query_cypher", state: "output-available", input: { query }, output });

  it("is the last query_cypher that worked", () => {
    expect(fallbackQuery([ran("MATCH (a) RETURN a"), ran("MATCH (b) RETURN b")])).toEqual({ answer_query: "MATCH (b) RETURN b" });
  });

  it("skips failed queries", () => {
    expect(fallbackQuery([ran("MATCH (a) RETURN a"), ran("MATCH (b", { error: "Syntax error" })])).toEqual({ answer_query: "MATCH (a) RETURN a" });
  });

  it("is undefined when the agent suggested a query", () => {
    expect(fallbackQuery([ran("MATCH (a) RETURN a"), { type: "tool-suggest_query", state: "output-available" }])).toBeUndefined();
  });

  it("a failed suggest_query does not suppress it", () => {
    const query = "MATCH (a) RETURN a";
    expect(fallbackQuery([ran(query), { type: "tool-suggest_query", state: "output-error", errorText: "bad input" }])).toEqual({ answer_query: query });
    expect(fallbackQuery([ran(query), { type: "tool-suggest_query", state: "output-available", output: { error: "Syntax error" } }])).toEqual({ answer_query: query });
  });

  it("carries the params", () => {
    const part = { type: "tool-query_cypher", state: "output-available", input: { query: "MATCH (a {id: $id}) RETURN a", params: { id: 1 } }, output: { nodes: [] } };
    expect(fallbackQuery([part])).toEqual({ answer_query: "MATCH (a {id: $id}) RETURN a", params: { id: 1 } });
  });

  it("is undefined without a successful query", () => {
    expect(fallbackQuery([ran("MATCH (b", { error: "Syntax error" }), { type: "tool-get_schema", state: "output-available" }])).toBeUndefined();
  });
});

describe("shortSummary", () => {
  it("keeps the counts and the cut, not the node ids or rows", () => {
    const summary = [
      "Graph: 12 nodes, 14 relationships",
      "Labels: Station (12)",
      "Most connected:",
      "- Station Falun (4:abc:17)",
      "Cut: only the first 1,000 rows were read.",
    ].join("\n");
    expect(shortSummary(summary)).toBe("Graph: 12 nodes, 14 relationships\nCut: only the first 1,000 rows were read.");
    expect(shortSummary('Table: n\n[1]\n[2]')).toBe("Table: n");
  });
});
