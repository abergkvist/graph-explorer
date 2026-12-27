import neo4j from "neo4j-driver";
import { afterAll, describe, expect, it } from "vitest";
import { adapterFor } from "../src/dialects/index.ts";
import { explainQuery } from "../src/explain.ts";
import { createRunner } from "../src/runner.ts";

const targets = [
  { name: "neo4j", uri: "bolt://localhost:7687", user: "neo4j", password: "graphexplorer", database: undefined, rejectsWrites: true },
  { name: "memgraph", uri: "bolt://localhost:7688", user: "", password: "", database: undefined, rejectsWrites: true },
  { name: "arcadedb", uri: "bolt://localhost:7692", user: "root", password: "graphexplorer", database: "graph", rejectsWrites: false },
] as const;
const COUNT = "MATCH (n:ReadModeProbe) RETURN count(n) AS c";

describe.each(targets)("$name", ({ name, uri, user, password, database, rejectsWrites }) => {
  const auth = neo4j.auth.basic(user, password);
  const driver = neo4j.driver(uri, auth);

  afterAll(async () => {
    const s = driver.session({ database, defaultAccessMode: neo4j.session.WRITE });
    await s.run("MATCH (n:ReadModeProbe) DELETE n");
    await s.close();
    await driver.close();
  });

  const count = async () => {
    const s = driver.session({ database, defaultAccessMode: neo4j.session.READ });
    try {
      return (await s.run(COUNT)).records[0]!.get("c").toNumber();
    } finally {
      await s.close();
    }
  };

  // The server sends queries in explicit transactions. This matters: Memgraph ignores READ mode for
  // auto-commit queries (session.run), so the server uses those only for two fixed SHOW statements.
  it("does not keep a write made in a READ transaction", async () => {
    const s = driver.session({ database, defaultAccessMode: neo4j.session.READ });
    const tx = s.beginTransaction();
    const write = tx.run("CREATE (:ReadModeProbe)").then((r) => r.records);
    if (rejectsWrites) await expect(write).rejects.toThrow();
    else await write;
    await tx.rollback().catch(() => {});
    await s.close();
    expect(await count()).toBe(0);
  });

  it("rejects a schema change before it reaches the database", async () => {
    const runner = createRunner({ uri, user, password, database, dialect: name, accessMode: "read" });
    try {
      await expect(runner.run("CREATE INDEX probe_idx FOR (n:ReadModeProbe) ON (n.x)")).rejects.toThrow("not sent to the database");
    } finally {
      await runner.close();
    }
  });

  it(`${name}: explainQuery returns a plan for MATCH (n) RETURN n LIMIT 1`, async () => {
    const runner = createRunner({ uri, user, password, database, dialect: name, accessMode: "read" });
    try {
      const plan = await explainQuery(runner, adapterFor(name), { query: "MATCH (n) RETURN n LIMIT 1" });
      expect(plan.length).toBeGreaterThan(0);
    } finally {
      await runner.close();
    }
  });
});
