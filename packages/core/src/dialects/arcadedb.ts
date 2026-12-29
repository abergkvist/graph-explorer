import { readGeneric, showMarks } from "./generic.ts";
import { neo4j } from "./neo4j.ts";
import type { DialectAdapter } from "./types.ts";

/** ArcadeDB identifies nodes as Neo4j does over BOLT, but has no APOC schema to speak of. */
export const arcadedb: DialectAdapter = {
  ...neo4j,
  name: "arcadedb",
  plans: "summary",
  callables: undefined, // SHOW PROCEDURES and SHOW FUNCTIONS are always empty
  readSchema: (runner) => readGeneric(runner, { listsNames: true, readMarks: showMarks }),
};
