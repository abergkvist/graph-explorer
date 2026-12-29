import driver from "neo4j-driver";
import type { QueryRunner } from "../runner.ts";
import { addMark, readGeneric, records } from "./generic.ts";
import type { DialectAdapter, Marks } from "./types.ts";

// Memgraph refuses these inside a transaction.
async function readMarks(runner: QueryRunner): Promise<Marks> {
  const marks: Marks = new Map();
  for (const row of records(await runner.runShow("SHOW INDEX INFO"))) {
    if (row["index type"] === "label+property") addMark(marks, row.label, row.property, "indexed");
  }
  for (const row of records(await runner.runShow("SHOW CONSTRAINT INFO"))) {
    if (row["constraint type"] === "unique") addMark(marks, row.label, row.properties, "unique");
  }
  return marks;
}

export const memgraph: DialectAdapter = {
  name: "memgraph",
  plans: "rows",
  idExpr: (v) => `id(${v})`,
  toIdParam: (id) => (/^\d+$/.test(id) ? driver.int(id) : undefined),
  // Only query modules, such as MAGE: Memgraph does not list its built-in functions.
  callables: {
    procedures: "CALL mg.procedures() YIELD name, signature RETURN name, signature, '' AS description",
    functions: "CALL mg.functions() YIELD name, signature RETURN name, signature, '' AS description",
  },
  readSchema: (runner) => readGeneric(runner, { listsNames: false, readMarks }),
};
