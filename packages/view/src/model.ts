import type { GraphResult, ViewQuery } from "@mcp-graph-explorer/normalizer";
import { nodeName, type Captions, type Selection } from "@mcp-graph-explorer/ui-core/model";

/**
 * Accepts only payloads that can be drawn; old or foreign ones become undefined.
 * Old chats hand their stored result to the newest view, so the shape cannot be taken for granted.
 */
export function parseResult(structured: unknown): GraphResult | undefined {
  const r = structured as Partial<GraphResult> | null | undefined;
  if (!r || !Array.isArray(r.nodes) || !Array.isArray(r.edges)) return undefined;
  if (!Array.isArray(r.table?.columns) || !Array.isArray(r.table.rows) || !Array.isArray(r.meta?.truncated)) return undefined;
  if (!r.table.rows.every(Array.isArray)) return undefined;
  const ids = new Set<string>();
  for (const node of r.nodes) {
    if (typeof node?.id !== "string" || !Array.isArray(node.labels) || typeof node.props !== "object" || !node.props) return undefined;
    ids.add(node.id);
  }
  const connected = r.edges.every((e) => typeof e?.id === "string" && ids.has(e.source) && ids.has(e.target));
  if (!connected) return undefined;
  if (r.query === undefined || isQuery(r.query)) return r as GraphResult;
  const { query: _broken, ...rest } = r as GraphResult;
  return rest;
}

function isQuery(value: unknown): value is ViewQuery {
  const query = value as Partial<ViewQuery> | null;
  return typeof query?.answer_query === "string" && (query.context_query === undefined || typeof query.context_query === "string");
}

/** Cuts long values, so that one big property or query does not fill the model's context. */
const clip = (value: unknown, max: number) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max)}… (cut)` : text;
};

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * What the model should know about the view; undefined when the user has not changed anything.
 * The host keeps only the last update, so this is always the whole state.
 */
export function modelContext(result: GraphResult, selected: Selection | null, userRan: boolean, captions: Captions = {}): string | undefined {
  const parts: string[] = [];
  if (userRan && result.query) {
    const { answer_query, context_query, params } = result.query;
    parts.push(
      `The user ran their own query in the view:\n${clip(answer_query, 4000)}`,
      ...(context_query ? [`Context query:\n${clip(context_query, 4000)}`] : []),
      ...(params ? [`Parameters: ${clip(params, 1000)}`] : []),
      `It returned ${count(result.nodes.length, "node")}, ${count(result.edges.length, "relationship")} ` +
        `and ${count(result.table.rows.length, "row")}.`,
    );
  }
  const byId = (id: string) => result.nodes.find((n) => n.id === id);
  const describe = ({ id, labels, props }: GraphResult["nodes"][number]) =>
    `${labels.join(":") || "node"} (id ${id}) ${clip(props, 1000)}`;
  if (selected?.kind === "node") {
    const node = byId(selected.id);
    if (node) parts.push(`Selected node: ${describe(node)}`);
  } else if (selected) {
    const edge = result.edges.find((e) => e.id === selected.id);
    if (edge) {
      const end = (id: string) => `${nodeName(byId(id)!, captions)} (id ${id})`;
      parts.push(`Selected relationship: ${edge.type} from ${end(edge.source)} to ${end(edge.target)} ${clip(edge.props, 1000)}`);
    }
  }
  return parts.length ? `State of the graph view:\n${parts.join("\n")}` : undefined;
}
