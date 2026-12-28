import {
  ONTOLOGY_SCHEMA_CLAUSE,
  ONTOLOGY_TOOL_DESCRIPTION,
  WRITE_MODE_REFUSAL,
  checkOutside,
  checkReadOnly,
  explainQuery,
  queryData,
  readOntologyAnswer,
  readSchema,
  runCypher,
  summarize,
  type DialectAdapter,
  type QueryRunner,
} from "@graph-explorer/core";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { OUTSIDE_SUMMARY, type SuggestedQuery } from "../../api.ts";

const params = z.record(z.string(), z.unknown()).optional().describe("Query parameters");

// Core's text on a write connection is about the MCP server's tools; the assistant has its own way out.
const ASSISTANT_READS = "The assistant only reads, and this query changes data. Pass it to suggest_query so the user can run it.";

/** A failure goes back to the model as the tool's output, so it can fix the query. */
async function reporting<T>(work: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await work();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: message.startsWith(WRITE_MODE_REFUSAL) ? ASSISTANT_READS : message };
  }
}

/**
 * The assistant's tools. They only read, also on a write connection: guardReads refuses the rest.
 * The runner comes wrapped in guardOutside (agent.ts), so LOAD CSV and apoc.load are refused here only.
 */
export function graphTools(runner: QueryRunner, adapter: DialectAdapter, ontology?: string): ToolSet {
  const tools: ToolSet = {
    get_schema: tool({
      description:
        `Labels with node counts, property types and example values, indexes, and which labels each relationship ` +
        `connects, in the ${adapter.name} graph database. \`notes\` says if something may be missing. ` +
        "Call this before writing Cypher for an unfamiliar database. " +
        "This is introspected from the data: it reports the shape of the graph and cannot report what the shape " +
        (ontology ? `means.${ONTOLOGY_SCHEMA_CLAUSE}` : "means."),
      inputSchema: z.object({}),
      execute: () => reporting(() => readSchema(runner, adapter)),
    }),
    query_cypher: tool({
      description:
        "Run a read-only Cypher query and get the data back. Nothing is shown to the user. Use it to explore and check. " +
        "`note` says when the answer is cut. When you have the answer, pass it to suggest_query.",
      inputSchema: z.object({ query: z.string().describe("Cypher to run"), params }),
      execute: (input) => reporting(async () => JSON.parse(await queryData(runner, adapter, input, { write: false })) as unknown),
    }),
    suggest_query: tool({
      description:
        "Hand the final query to the user, who sees its result in a tab. Call it once per question, with the query that " +
        "answers it. Return nodes, relationships or paths rather than property projections; if answer_query returns no " +
        "nodes, also pass context_query returning the relevant subgraph. Write literal values into the queries instead of " +
        "parameters: the user's tab keeps no parameters. Put each clause on its own line. A query that changes data is not run: the user runs it from a tab.",
      inputSchema: z.object({
        answer_query: z.string().describe("Cypher that answers the question"),
        context_query: z.string().optional().describe("Read-only Cypher returning a subgraph to show next to the answer"),
        params: z.record(z.string(), z.unknown()).optional().describe("Query parameters used by both queries"),
      }),
      execute: (query) =>
        reporting(async (): Promise<SuggestedQuery> => {
          if (checkReadOnly(query.answer_query)) {
            return { query, summary: "Not run: this query changes data. The user can run it from a tab.", writes: true };
          }
          // Shown like a suggested write: the user opens it in a tab and runs it there.
          if (checkOutside(query.answer_query)) {
            return { query, summary: OUTSIDE_SUMMARY, writes: true };
          }
          return { query, summary: summarize(await runCypher(runner, adapter, query)), writes: false };
        }),
    }),
    explain_query: tool({
      description:
        "The query plan of a Cypher query. EXPLAIN only plans it; PROFILE runs the query; it is refused for queries that " +
        "change data.",
      inputSchema: z.object({
        query: z.string().describe("Cypher to plan, without EXPLAIN or PROFILE"),
        params,
        profile: z.boolean().optional().describe("Run the query and show rows and db hits per operator"),
      }),
      execute: (input) => reporting(async () => ({ plan: await explainQuery(runner, adapter, input) })),
    }),
  };
  // Only offered when there is one: a tool that answers "nothing is documented" teaches the model to stop asking.
  if (ontology) {
    tools.get_ontology = tool({
      description: ONTOLOGY_TOOL_DESCRIPTION,
      inputSchema: z.object({}),
      execute: () => reporting(async () => readOntologyAnswer(ontology)),
    });
  }
  return tools;
}
