import { LIMITS } from "./config.ts";
import type { DialectAdapter } from "./dialects/index.ts";
import type { QueryRunner } from "./runner.ts";

interface PlanNode {
  operatorType?: string;
  identifiers?: string[];
  arguments?: Record<string, unknown>;
  children?: PlanNode[];
  dbHits?: unknown;
  rows?: unknown;
}

// Driver integers are Integer objects; floats are plain numbers.
const num = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  const n = Number(String(value));
  return Number.isNaN(n) ? undefined : String(Math.round(n * 100) / 100);
};

function renderNode(node: PlanNode, depth: number, lines: string[]): void {
  const parts = [node.operatorType ?? "?"];
  if (node.identifiers?.length) parts.push(`[${node.identifiers.join(", ")}]`);
  const est = num(node.arguments?.EstimatedRows);
  if (est) parts.push(`est. rows ${est}`);
  const rows = num(node.rows);
  if (rows) parts.push(`rows ${rows}`);
  const hits = num(node.dbHits);
  if (hits) parts.push(`db hits ${hits}`);
  lines.push(`${"  ".repeat(depth)}${parts.join("  ")}`);
  for (const child of node.children ?? []) renderNode(child, depth + 1, lines);
}

/** An indented operator tree; a plan without children (ArcadeDB) is shown as the database's own text. */
function renderPlan(plan: unknown): string {
  const root = plan as PlanNode;
  const text = root.arguments?.["string-representation"];
  if (!root.children?.length && typeof text === "string") return text.trim();
  const lines: string[] = [];
  renderNode(root, 0, lines);
  return lines.join("\n");
}

/** The query plan as text. Runs EXPLAIN or PROFILE as a read, so the write guard checks the inner statement. */
export async function explainQuery(
  runner: QueryRunner,
  adapter: DialectAdapter,
  { query, params = {}, profile = false }: { query: string; params?: Record<string, unknown>; profile?: boolean },
): Promise<string> {
  if (adapter.plans === "none") throw new Error(`${adapter.name} does not show query plans.`);
  const run = await runner.run(`${profile ? "PROFILE" : "EXPLAIN"} ${query}`, params, LIMITS.maxRows, false);
  if (adapter.plans === "rows") return run.rows.map((row) => row.map(String).join("\t")).join("\n");
  if (!run.plan) throw new Error(`${adapter.name} returned no plan.`);
  return renderPlan(run.plan);
}
