import type { GraphResult, ViewQuery } from "@mcp-graph-explorer/normalizer";
import { cutText } from "@mcp-graph-explorer/normalizer/graph";

/** The query to run from what is in the editors; undefined when there is nothing to run. */
export function editedQuery(original: ViewQuery, answer: string, context: string): ViewQuery | undefined {
  if (!answer.trim()) return undefined;
  const { context_query: _old, ...rest } = original;
  return { ...rest, answer_query: answer, ...(context.trim() ? { context_query: context } : {}) };
}

/** A query that may have added labels, types or properties, so the names and schema are read again. */
export function mayChangeSchema({ answer_query, context_query }: ViewQuery): boolean {
  return /\b(CREATE|MERGE|SET|REMOVE|DELETE|CALL)\b/i.test(`${answer_query} ${context_query ?? ""}`);
}

/** What to tell the user about a result that is not complete; undefined when it is. */
export function cutNote({ cut, truncated }: GraphResult["meta"]): string | undefined {
  const counted = cutText(cut);
  // A result stored by an earlier version has no cut, only which parts were cut.
  const old = cut ? [] : truncated.filter((part) => part !== "properties");
  const parts = [
    counted ? `Large result: ${counted} loaded`
      : cut?.moreRows ? "Large result: only the first rows were read"
        : cut?.moreEdges ? "Not all relationships were loaded"
          : old.length ? `Result truncated: ${old.join(", ")}` : undefined,
    cut?.moreNeighbors ? "Not all relationships of an expanded node were loaded" : undefined,
    truncated.includes("properties") ? "Long values are shortened" : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/** What to tell the user after a committed write; undefined for reads. */
export function writeNote({ changes }: GraphResult["meta"]): string | undefined {
  if (!changes) return undefined;
  const list = Object.entries(changes).map(([name, count]) => `${name} ${count}`).join(", ");
  return list ? `Write committed: ${list}` : "Write committed";
}

export function pickView({ nodes, edges, table }: GraphResult): "graph" | "table" | "value" | "empty" {
  if (nodes.length || edges.length) return "graph";
  if (!table.rows.length) return "empty";
  return table.rows.length === 1 && table.columns.length === 1 ? "value" : "table";
}

export const SHAPES = ["circle", "square", "diamond", "triangle"] as const;
export interface LabelStyle { color: number; shape: (typeof SHAPES)[number] }
export const COLOR_COUNT = 8;

/** A label gets the same colour and shape in every result, unless labels of one result collide. */
export function labelStyles(labels: string[]): Map<string, LabelStyle> {
  const styles = new Map<string, LabelStyle>();
  const colors = new Set<number>();
  const shapes = new Set<number>();
  for (const label of [...new Set(labels)].sort()) {
    const hash = [...label].reduce((h, char) => (h * 31 + char.codePointAt(0)!) >>> 0, 7);
    const order = Array.from({ length: COLOR_COUNT }, (_, i) => (hash + i) % COLOR_COUNT);
    const free = order.filter((slot) => !colors.has(slot));
    const color = free.find((slot) => !shapes.has(slot % SHAPES.length)) ?? free[0] ?? order[0]!;
    colors.add(color);
    shapes.add(color % SHAPES.length);
    styles.set(label, { color, shape: SHAPES[color % SHAPES.length]! });
  }
  return styles;
}

/** Which property to show as the caption of nodes with a label; labels without an entry use the default. */
export type Captions = Record<string, string>;

export const nodeName = (node: GraphResult["nodes"][number], captions: Captions = {}): string => {
  const chosen = node.labels.map((label) => captions[label]).find((key) => key !== undefined && node.props[key] != null);
  return String(chosen !== undefined ? node.props[chosen] : node.props.name ?? node.props.title ?? node.labels[0] ?? node.id);
};

/** Ids of nodes whose labels or property values contain the query; null when there is no query. */
export function searchNodes(nodes: GraphResult["nodes"], query: string): Set<string> | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const matches = (value: unknown) => String(typeof value === "object" ? JSON.stringify(value) : value).toLowerCase().includes(needle);
  return new Set(nodes.filter((n) => [...n.labels, ...Object.values(n.props)].some(matches)).map((n) => n.id));
}

/** What is clicked in the graph. A node and a relationship can have the same id. */
export type Selection = { kind: "node" | "edge"; id: string };

/** What stays bright around the selection; null when there is nothing to focus on. */
export function selectionFocus(selected: Selection | null, edges: GraphResult["edges"]) {
  if (!selected) return null;
  if (selected.kind === "edge") {
    const edge = edges.find((e) => e.id === selected.id);
    return edge ? { nodes: new Set([edge.source, edge.target]), edges: new Set([edge.id]) } : null;
  }
  const nodes = new Set([selected.id]);
  for (const { source, target } of edges) {
    if (source === selected.id) nodes.add(target);
    if (target === selected.id) nodes.add(source);
  }
  return { nodes, edges: new Set(edges.filter((e) => nodes.has(e.source) && nodes.has(e.target)).map((e) => e.id)) };
}
