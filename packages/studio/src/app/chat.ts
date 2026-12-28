import type { ViewQuery } from "@mcp-graph-explorer/normalizer";
import type { ChatContext } from "../api.ts";

/** What the active tab shows: its draft, the editor's selection and its last query error. */
export interface TabView { title: string; draft: string; selection?: string; error?: string }
/** A node selected in the graph; `color` is its label's colour, for the chip's dot. */
export type PickedNode = NonNullable<ChatContext["node"]> & { color?: string };
export type ChipKey = keyof ChatContext;

/** The context a question gets by default: whatever of the tab and the graph is there. */
export function contextFor(tab: TabView, node?: PickedNode): ChatContext {
  const context: ChatContext = {};
  if (tab.draft.trim()) context.draft = tab.draft;
  if (tab.selection?.trim()) context.selection = tab.selection;
  if (node) context.node = { id: node.id, labels: node.labels, ...(node.caption === undefined ? {} : { caption: node.caption }) };
  if (tab.error) context.error = tab.error;
  return context;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** One chip per field, in a fixed order. The draft chip is named after its tab. */
export function chips(context: ChatContext, draftTitle: string): { key: ChipKey; label: string }[] {
  const list: { key: ChipKey; label: string }[] = [];
  if (context.draft !== undefined) list.push({ key: "draft", label: draftTitle });
  if (context.selection !== undefined) list.push({ key: "selection", label: `Selection · ${plural(context.selection.split("\n").length, "line")}` });
  if (context.node) list.push({ key: "node", label: context.node.caption ?? `${context.node.labels[0] ?? "Node"} ${context.node.id}` });
  if (context.error !== undefined) list.push({ key: "error", label: "Error" });
  return list;
}

export function withoutChip(context: ChatContext, key: ChipKey): ChatContext {
  const { [key]: _, ...rest } = context;
  return rest;
}

/** The parts of an AI SDK tool part this module reads. */
export interface ToolPart { type: string; state: string; input?: unknown; output?: unknown; errorText?: string }
export type StepState = "running" | "done" | "failed";

export const toolName = (part: ToolPart) => part.type.replace(/^tool-/, "");
/** The server reports a tool's failure as `{ error }`, so the model can fix its query. */
export const outputError = (output: unknown): string | undefined => {
  const error = (output as { error?: unknown } | null | undefined)?.error;
  return typeof error === "string" ? error : undefined;
};

// The query's first line, cut at 40 characters.
function short(input: unknown): string {
  const query = (input as { query?: unknown; answer_query?: unknown } | undefined) ?? {};
  const text = String(query.query ?? query.answer_query ?? "").trim().split("\n")[0] ?? "";
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function rows(output: unknown): string {
  const { table, nodes } = (output ?? {}) as { table?: { columns?: unknown[]; rows?: unknown[] }; nodes?: unknown[] };
  return table?.columns?.length ? plural(table.rows?.length ?? 0, "row") : plural(nodes?.length ?? 0, "node");
}

const TITLES: Record<string, (part: ToolPart) => Record<StepState, string>> = {
  get_schema: ({ output }) => ({
    running: "Reading the schema",
    done: `Read the schema · ${plural((output as { labels?: unknown[] } | undefined)?.labels?.length ?? 0, "label")}`,
    failed: "Could not read the schema",
  }),
  get_ontology: () => ({ running: "Reading the ontology", done: "Read the ontology", failed: "Could not read the ontology" }),
  query_cypher: ({ input, output }) => ({ running: `Querying: ${short(input)}`, done: `Queried: ${short(input)} · ${rows(output)}`, failed: `Query failed: ${short(input)}` }),
  explain_query: ({ input }) => ({ running: `Planning: ${short(input)}`, done: `Plan: ${short(input)}`, failed: `Plan failed: ${short(input)}` }),
};
const generic = (part: ToolPart): Record<StepState, string> => {
  const what = short(part.input) || toolName(part);
  return { running: `Running ${what}`, done: `Ran ${what}`, failed: `Failed to run ${what}` };
};

/**
 * A tool call's state and its title. `ended`: the answer is over (stopped or failed), so a call
 * still waiting for its output never got one.
 */
export function stepOf(part: ToolPart, ended = false): { state: StepState; title: string } {
  const state: StepState =
    part.state === "output-available" ? (outputError(part.output) === undefined ? "done" : "failed") : part.state === "output-error" || part.state === "output-denied" || ended ? "failed" : "running";
  return { state, title: (TITLES[toolName(part)] ?? generic)(part)[state] };
}

/**
 * Small models often answer without calling suggest_query. Then the last query_cypher that worked
 * is offered instead. Nothing is offered when the agent suggested a query itself, unless that call failed.
 */
export function fallbackQuery(parts: ToolPart[]): ViewQuery | undefined {
  if (parts.some((part) => toolName(part) === "suggest_query" && stepOf(part).state !== "failed")) return undefined;
  const worked = parts.findLast((part) => toolName(part) === "query_cypher" && part.state === "output-available" && outputError(part.output) === undefined);
  const input = worked?.input as { query?: unknown; params?: Record<string, unknown> } | undefined;
  if (typeof input?.query !== "string") return undefined;
  return { answer_query: input.query, ...(input.params ? { params: input.params } : {}) };
}

/**
 * What the user sees of a suggestion's summary: its first line (the counts) and the cut. The rest,
 * such as node ids and table rows, is for the model.
 */
export function shortSummary(summary: string): string {
  const [first, ...rest] = summary.split("\n");
  return [first, ...rest.filter((line) => line.startsWith("Cut:"))].join("\n");
}
