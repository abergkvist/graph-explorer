import { describe, expect, it, vi } from "vitest";
import { checkReadOnly, guardOutside, guardReads } from "../src/write-guard.ts";
import type { QueryRunner } from "../src/runner.ts";

const rejects: [string, string][] = [
  ["CREATE (n)", "(CREATE)"],
  ["match (n) detach delete n", "(DETACH)"],
  ["MATCH (n) SET n.x = 1", "(SET)"],
  ["MATCH (n) REMOVE n:Label", "(REMOVE)"],
  ["MERGE (n:A {id: 1}) ON CREATE SET n.x = 1", "(MERGE)"],
  ["CREATE INDEX FOR (n:A) ON (n.x)", "(CREATE)"],
  ["CREATE INDEX ON :A(x)", "(CREATE)"],
  ["DROP INDEX idx", "(DROP)"],
  ["UNWIND [1] AS x FOREACH (y IN [x] | CREATE (:A))", "(FOREACH)"],
  ["MATCH (n) CALL { WITH n SET n.x = 1 }", "(SET)"],
  ["MATCH (n) CALL (n) { DELETE n } IN TRANSACTIONS", "(DELETE)"],
  ["EXPLAIN CREATE (n)", "(CREATE)"],
  ["RETURN 1; CREATE (n)", "(CREATE)"],
  ["MATCH (n) RETURN n // fine\nCREATE (m)", "(CREATE)"],
  ["CALL apoc.create.node(['A'], {})", "(CALL apoc.create.node)"],
  ["CALL apoc.periodic.iterate('MATCH (n) RETURN n', 'DELETE n', {})", "(CALL apoc.periodic.iterate)"],
  ["MATCH (n) CALL db.create.setNodeVectorProperty(n, 'v', [1.0])", "(CALL db.create.setNodeVectorProperty)"],
  ["CALL gds.pageRank.write('g', {}) YIELD nodePropertiesWritten", "(CALL gds.pageRank.write)"],
  ["STORAGE MODE IN_MEMORY_ANALYTICAL", "(STORAGE)"],
  ["TERMINATE TRANSACTIONS 'neo4j-transaction-1'", "(TERMINATE)"],
  ["MATCH (n) RETURN n //x\rCREATE (m)", "(CREATE)"],
  ["INSERT (n:A)", "(INSERT)"],
  ["CALL apoc.nodes.link([], 'NEXT')", "(CALL apoc.nodes.link)"],
  ["CALL apoc.schema.assert({}, {})", "(CALL apoc.schema.assert)"],
  ["CALL apoc.bolt.execute('bolt://x', 'CREATE (n)', {})", "(CALL apoc.bolt.execute)"],
  ["CALL mg.update_module_file('/m.py', 'x')", "(CALL mg.update_module_file)"],
  ["USE neo4j TERMINATE TRANSACTIONS 'neo4j-transaction-1'", "(TERMINATE)"],
  ["CYPHER 5 TERMINATE TRANSACTIONS 'neo4j-transaction-1'", "(TERMINATE)"],
  ["SHOW TRANSACTIONS YIELD transactionId AS t TERMINATE TRANSACTIONS t", "(TERMINATE)"],
  ["USE system ALTER USER bob SET PASSWORD 'x'", "(ALTER)"],
  ["USE neo4j STOP DATABASE x", "(STOP)"],
  ["DEALLOCATE DATABASES FROM SERVER 'x'", "(DEALLOCATE)"],
];
const unreadable = ["RETURN 'open", "MATCH (n) /* open", "MATCH (n:`open) RETURN n"];
const allows = [
  "MATCH (n) RETURN n",
  "RETURN 'CREATE (n)' AS s",
  'RETURN "it\\"s SET" AS s',
  "MATCH (n) // DELETE n\nRETURN n",
  "MATCH (n) /* SET n.x = 1 */ RETURN n",
  "MATCH (n:`CREATE`) RETURN n",
  "MATCH (n) RETURN n.set, n.delete",
  "RETURN {create: 1, merge: 2} AS m",
  "MATCH (start:Station)-[:NEXT]->(stop:Station) RETURN start, stop",
  "MATCH (n) WHERE n.name STARTS WITH 'S' RETURN n",
  "MATCH (n) WITH n AS set RETURN set",
  "MATCH (n) WHERE $set > 1 RETURN n",
  "CALL db.labels() YIELD label RETURN label",
  "CALL apoc.meta.schema($config) YIELD value RETURN value",
  "CALL { MATCH (n) RETURN count(n) AS c } RETURN c",
  "PROFILE MATCH (n) RETURN n",
  "SHOW INDEXES",
];

describe("checkReadOnly", () => {
  it.each(rejects)("rejects %s", (query, what) => {
    expect(checkReadOnly(query)).toContain(`the query writes ${what}`);
  });
  it.each(unreadable)("rejects what it cannot read: %s", (query) => {
    expect(checkReadOnly(query)).toContain("could not be checked");
  });
  it.each(allows)("allows %s", (query) => {
    expect(checkReadOnly(query)).toBeUndefined();
  });
});

describe("guardReads", () => {
  const runner = (accessMode: "read" | "write") => {
    const run = vi.fn(async () => ({ keys: [], rows: [], truncated: false }));
    return { run, guarded: guardReads({ accessMode, run, runShow: vi.fn(), close: vi.fn() } as QueryRunner) };
  };
  it("never sends a write in read mode", async () => {
    const { run, guarded } = runner("read");
    await expect(guarded.run("CREATE (n)", {}, 10, true)).rejects.toThrow("read-only");
    expect(run).not.toHaveBeenCalled();
  });
  it("lets an explicit write through only in write mode", async () => {
    const { run, guarded } = runner("write");
    await guarded.run("CREATE (n)", {}, 10, true);
    expect(run).toHaveBeenCalledOnce();
    await expect(guarded.run("CREATE (n)", {}, 10)).rejects.toThrow("Only query_cypher can write"); // show_result, editor
  });
});

describe("guardOutside", () => {
  const runner = () => {
    const run = vi.fn(async () => ({ keys: [], rows: [], truncated: false }));
    return { run, guarded: guardOutside({ accessMode: "read", run, runShow: vi.fn(), close: vi.fn() } as QueryRunner) };
  };
  it.each([
    "LOAD CSV FROM 'file:///x.csv' AS row RETURN row",
    "CALL apoc.load.json('https://example.com/x.json') YIELD value RETURN value",
    'CALL apoc.cypher.run("LOAD CSV FROM \'https://example.com/x\' AS r RETURN r", {}) YIELD value RETURN value',
    'CALL apoc.when(true, "LOAD CSV FROM \'file:///x.csv\' AS r RETURN r", "", {}) YIELD value RETURN value',
    "CALL apoc.spatial.geocode('Falun') YIELD location RETURN location",
    'CALL apoc.case([true, "LOAD CSV FROM \'file:///x.csv\' AS r RETURN r"], "", {}) YIELD value RETURN value',
  ])("refuses %s", async (query) => {
    const { run, guarded } = runner();
    await expect(guarded.run(query)).rejects.toThrow("The assistant does not run queries that reach outside the database");
    expect(run).not.toHaveBeenCalled();
  });
  it.each([
    "RETURN 'LOAD CSV FROM x' AS s",
    "MATCH (n) // LOAD CSV FROM 'x' AS row\nRETURN n",
    "MATCH (n) RETURN n",
  ])("allows %s", async (query) => {
    const { run, guarded } = runner();
    await guarded.run(query);
    expect(run).toHaveBeenCalledOnce();
  });
});
