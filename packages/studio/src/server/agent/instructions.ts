import { ONTOLOGY_INSTRUCTION, type DialectAdapter } from "@mcp-graph-explorer/core";
import type { ChatContext, ConnectionSettings } from "../../api.ts";

// Facts the adapter already holds; the model gets them wrong most often.
function dialectLine(adapter: DialectAdapter): string {
  const plans = adapter.plans === "none" ? " It does not show query plans, so do not call explain_query." : "";
  return `The database is ${adapter.name}. Refer to node and relationship ids as ${adapter.idExpr("n")}.${plans}`;
}

const block = (title: string, text: string) => `## ${title}\n${text}`;

/** The system text for one question. */
export function instructions(adapter: DialectAdapter, settings: ConnectionSettings, context: ChatContext = {}): string {
  const parts = [
    `You help the user query the graph database connection "${settings.name}" with Cypher.`,
    dialectLine(adapter),
    "You can only read. Never try to change data; if the user asks for a change, write the query and pass it to " +
      "suggest_query, and say that they run it themselves.",
    (settings.ontology ? ONTOLOGY_INSTRUCTION : "") +
      "Explore with query_cypher, then call suggest_query once with the final query. Then answer in a few sentences.",
  ];
  if (context.draft) parts.push(block("The query in the user's editor", context.draft));
  if (context.selection) parts.push(block("Text the user selected in the editor", context.selection));
  if (context.node) {
    const { id, labels, caption } = context.node;
    parts.push(block("The node the user selected in the graph", `id ${id}, labels ${labels.join(":") || "(none)"}${caption ? `, "${caption}"` : ""}`));
  }
  if (context.error) parts.push(block("The error of the user's last query", context.error));
  return parts.join("\n\n");
}
