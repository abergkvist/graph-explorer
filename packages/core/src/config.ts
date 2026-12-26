import type { Dialect } from "@mcp-graph-explorer/normalizer";

export interface ConnectionConfig {
  uri: string;
  user: string;
  password: string;
  database?: string;
  dialect: Dialect;
  accessMode: "read" | "write";
}

export const LIMITS = {
  maxRows: 1000,
  maxNodes: 500,
  maxEdges: 2000,
  timeoutMs: 30000,
  maxStructuredChars: 140000,
  maxTableRowsForModel: 50,
  maxNeighbors: 25,
  maxExpandEdges: 50,
  /** What query_cypher returns to the model. */
  query: { maxNodes: 100, maxEdges: 100, maxStructuredChars: 20_000 },
} as const;
