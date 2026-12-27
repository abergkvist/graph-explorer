import { readFileSync, statSync } from "node:fs";

/**
 * The authored meaning of a graph, as a file the graph's owner maintains.
 *
 * get_schema introspects: labels, counts, property types, the endpoints each
 * relationship was observed to connect. It is structurally incapable of saying
 * what any of that MEANS, because meaning is not in the data. Two relationship
 * types with identical endpoints are indistinguishable to it, and choosing
 * between them by shape picks the wrong one.
 *
 * This reads whatever file GRAPH_ONTOLOGY points at and hands it over. It
 * deliberately does not parse or understand any ontology format: a published
 * ontology-graph-spec document, a hand-written note, or anything in between is
 * equally valid, and keeping format knowledge out of here means no new
 * dependency and no opinion about how a graph should be documented.
 */

/** Big enough for a real ontology, small enough not to swamp a context window. */
const MAX_BYTES = 256 * 1024;

export interface OntologyFile {
  path: string;
  bytes: number;
  modified: string;
  /** Set when the file parsed as JSON, so a caller knows it is structured. */
  format: "json" | "text";
  text: string;
}

export function readOntology(path: string): OntologyFile {
  const stat = statSync(path);
  if (!stat.isFile()) throw new Error(`GRAPH_ONTOLOGY is not a file: ${path}`);
  if (stat.size > MAX_BYTES) {
    throw new Error(
      `GRAPH_ONTOLOGY is ${stat.size} bytes, over the ${MAX_BYTES} limit. ` +
        "Point it at a brief rather than a whole specification: what a query writer needs is " +
        "what the labels and relationship types mean, not every mapping decision behind them.",
    );
  }
  const text = readFileSync(path, "utf8");
  let format: "json" | "text" = "text";
  try {
    JSON.parse(text);
    format = "json";
  } catch {
    // Not JSON, which is fine: it is served as text either way.
  }
  return {
    path,
    bytes: stat.size,
    modified: stat.mtime.toISOString(),
    format,
    text,
  };
}

/** The tool text lives here so the MCP server and the studio assistant cannot drift apart. */
export const ONTOLOGY_TOOL_DESCRIPTION =
  "What this graph's labels, relationship types and properties MEAN, as published by whoever built it. " +
  "get_schema is introspected from the data and so can only report shape; two relationship types that " +
  "connect the same labels are identical to it, and choosing between them by shape picks the wrong one. " +
  "This is the authored half. Call it together with get_schema before writing Cypher, and read it again " +
  "before any query whose answer depends on which relationship type is the right one.";

export const ONTOLOGY_INSTRUCTION =
  "Call get_ontology and get_schema before writing Cypher: get_schema gives the shape, get_ontology gives " +
  "what the shape means, and several relationship types in this graph cannot be told apart by shape alone. ";

/** Ends get_schema's description, after "...cannot report what the shape means." */
export const ONTOLOGY_SCHEMA_CLAUSE =
  " Call get_ontology as well - this graph has one, and it is the only thing that distinguishes " +
  "relationship types that connect the same labels.";

/** What get_ontology answers. Re-reads: the owner may have republished the file while the process was up. */
export function readOntologyAnswer(path: string) {
  const current = readOntology(path);
  return {
    source: current.path,
    modified: current.modified,
    format: current.format,
    ontology: current.format === "json" ? (JSON.parse(current.text) as unknown) : current.text,
  };
}
