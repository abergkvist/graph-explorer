# Graph Layouts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Hierarchy and Radial layouts on top of a layout registry (issue #43).

**Architecture:** `layouts.ts` describes every layout as a pure entry in `LAYOUTS`, Force included. `sigma-renderer.ts` looks the chosen entry up and draws; it has no per-layout branches.

**Tech Stack:** TypeScript, Sigma, graphology, `graphology-layout-forceatlas2`, `@dagrejs/dagre`, vitest, pnpm.

**Spec:** `docs/superpowers/specs/2027-01-02-graph-layouts-design.md`

## Global Constraints

- Menu order and labels: Force (default), Hierarchy, Radial, Circular, Geographic.
- Force, Geographic and Circular behave as today. One exception from the spec: expand in Circular now resets the camera.
- Only new dependency: `@dagrejs/dagre` `^3.1.5`, in `packages/ui-core`.
- Only the unit tests listed in this plan.
- Code, comments and docs in English.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`.

## Before Task 1

The main checkout is on `fix/arcadedb-callables` with uncommitted changes, including `README.md`. Do not touch them. Create a worktree on a new branch `feat/graph-layouts` from `main` (superpowers:using-git-worktrees), move the spec and this plan into it, run `pnpm install && pnpm build`, and commit the two documents as `docs: design and plan for hierarchy and radial layouts`.

## Review Focus

- A new result arrives while a node is selected, Radial chosen: centered on the most connected node, not on the old selection (Task 2, effect order; checked by hand).
- Empty result or a single node: every layout gives finite positions (Task 1 test).
- One hub with hundreds of neighbours in Radial: the ring grows so that nodes do not overlap (Task 2 test).
- Self-loops, parallel edges and cycles in Hierarchy and Radial: every node is still placed (Tasks 2 and 3 tests).
- Expand in a rearranging layout: the whole new arrangement is in view (Task 1, camera; checked by hand in Task 3).

---

### Task 1: Layout registry

**Files:**
- Modify: `packages/ui-core/src/layouts.ts`, `packages/ui-core/src/sigma-renderer.ts`, `packages/ui-core/src/components/toolbar.tsx`, `packages/ui-core/src/result-view.tsx`
- Test: `packages/ui-core/test/layouts.test.ts`

**Interfaces:**
- Consumes: existing `geographicPositions`, `expansionPositions`, `circularPositions`, `hasCoordinates`.
- Produces, in `layouts.ts`:

```ts
export type LayoutName = "force" | "hierarchy" | "radial" | "circular" | "geographic"; // Task 1: without "hierarchy" and "radial"
export interface LayoutContext { kept: Map<string, Position>; center?: string }
export interface Layout {
  label: string;
  /** Whether nodes already drawn stay where they are when the graph changes. */
  keepsPositions: boolean;
  positions(nodes: GraphNode[], edges: GraphEdge[], context: LayoutContext): Map<string, Position>;
  available?(nodes: GraphNode[]): boolean;
}
export const LAYOUTS: Record<LayoutName, Layout>;
export function forcePositions(nodes: GraphNode[], edges: GraphEdge[], context: LayoutContext): Map<string, Position>;
```

`keepsPositions`: Force and Geographic `true`, Circular `false`. Only Geographic has `available` (`hasCoordinates`).

- [ ] **Step 1: Write the failing tests** (add `LAYOUTS` to the import)

```ts
describe("layout registry", () => {
  it("gives every layout finite positions for an empty and a single-node graph", () => {
    for (const layout of Object.values(LAYOUTS)) {
      expect(layout.positions([], [], { kept: new Map() }).size).toBe(0);
      const p = layout.positions([node("a")], [], { kept: new Map() }).get("a")!;
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
  });
  it("does not move nodes that force has already placed", () => {
    const kept = new Map([["a", { x: 0, y: 0 }]]);
    const p = LAYOUTS.force.positions([node("a"), node("b")], [edge("a", "b")], { kept });
    expect([...p.keys()]).toEqual(["b"]);
  });
});
```

- [ ] **Step 2: Run** `pnpm vitest run packages/ui-core/test/layouts.test.ts`. Expected: FAIL, `positions` is not a function.

- [ ] **Step 3: Implement the registry and `forcePositions`.** `forcePositions`:
  - If any node is in `kept`, return `expansionPositions(nodes, edges, kept)`.
  - Otherwise build a temporary `MultiDirectedGraph` with the nodes on a circle of radius 100 and all edges, and return those positions if there is at most one node.
  - Else run `forceAtlas2(graph, …)` (the variant that returns positions) with exactly the iterations and settings now in `arrange()`. Move the comments about gravity and Barnes-Hut along with them.

  Update the file's first comment: force no longer lives in the renderer.

- [ ] **Step 4: Use the registry.**
  - `arrange(previous)`: `kept` is `previous` if `keepsPositions`, else an empty map. `center` is the selected node's id when `selected?.kind === "node"`. Each node is added at `kept.get(id) ?? target.get(id)`. Remove the ForceAtlas2 import and the circle fallback.
  - `setGraph`: also reset the camera when the layout does not keep positions.
  - `toolbar.tsx`: filter with `LAYOUTS[name].available?.(result.nodes) ?? true` and show `.label`.
  - `result-view.tsx`: fall back to `"force"` when `available` of the chosen layout returns false for the new result.

- [ ] **Step 5: Run** `pnpm build && pnpm typecheck && pnpm test`. Expected: PASS.

- [ ] **Step 6: Commit** `refactor(ui-core): describe every layout in one registry`.

### Task 2: Radial

**Files:**
- Modify: `packages/ui-core/src/layouts.ts`, `packages/ui-core/src/components/graph-canvas.tsx`
- Test: `packages/ui-core/test/layouts.test.ts`

**Interfaces:**
- Consumes: `Layout`, `LayoutContext`, `LAYOUTS` from Task 1.
- Produces: `radialPositions(nodes: GraphNode[], edges: GraphEdge[], context: LayoutContext): Map<string, Position>`; entry `radial` (label `Radial`, `keepsPositions: false`), placed before `circular`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("radial layout", () => {
  const radius = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);
  const nodes = ["a", "b", "c", "d", "alone"].map((id) => node(id));
  // b is the most connected; a self-loop and a parallel edge must not disturb anything.
  const edges = [edge("a", "b"), edge("c", "b"), edge("c", "d"), edge("b", "b"), { ...edge("a", "b"), id: "again" }];

  it("puts the selected node in the middle and the rest on rings by distance", () => {
    const p = LAYOUTS.radial.positions(nodes, edges, { kept: new Map(), center: "a" });
    expect(p.size).toBe(5);
    const [a, b, c, d, alone] = nodes.map((n) => radius(p.get(n.id)!));
    expect(a).toBe(0);
    expect(b).toBeGreaterThan(0);
    expect(c).toBeGreaterThan(b!);
    expect(d).toBeGreaterThan(c!);
    expect(alone).toBeGreaterThan(d!);
  });
  it("centres on the most connected node without a selection in the graph", () => {
    for (const center of [undefined, "gone"]) {
      expect(radius(LAYOUTS.radial.positions(nodes, edges, { kept: new Map(), center }).get("b")!)).toBe(0);
    }
  });
  it("widens a ring that holds many nodes", () => {
    const leaves = Array.from({ length: 200 }, (_, i) => node(`n${i}`));
    const p = LAYOUTS.radial.positions([node("hub"), ...leaves], leaves.map((n) => edge("hub", n.id)), { kept: new Map() });
    const gap = Math.hypot(p.get("n0")!.x - p.get("n1")!.x, p.get("n0")!.y - p.get("n1")!.y);
    expect(gap).toBeGreaterThan(25);
  });
});
```

- [ ] **Step 2: Run** the test file. Expected: FAIL, `LAYOUTS.radial` is undefined.

- [ ] **Step 3: Implement `radialPositions`.**
  - Neighbours ignore direction; drop self-loops and repeated neighbours.
  - Center: `center` if it is a node, else the node with the most neighbours (first wins a tie). It sits at (0, 0).
  - Breadth-first search from the center gives each node a depth and a parent.
  - The center has the whole circle. Each node splits its sector among its children in proportion to the leaves under them; a node sits at the middle of its sector.
  - Ring radius: `r(d) = max(r(d-1) + 100, count(d) * 30 / (2 * Math.PI))`.
  - Unreached nodes are spread evenly on one more ring, with the same radius formula.

- [ ] **Step 4: Fix the effect order in `graph-canvas.tsx`:** the `setSelected` effect runs before the `setGraph` effect, so a new result is not centered on the previous selection. Say so in a comment.

- [ ] **Step 5: Run** `pnpm build && pnpm typecheck && pnpm test`. Expected: PASS.

- [ ] **Step 6: Commit** `feat(ui-core): radial layout`.

### Task 3: Hierarchy

**Files:**
- Modify: `packages/ui-core/src/layouts.ts`, `packages/ui-core/package.json`, `pnpm-lock.yaml`, `README.md` (the "See the result" bullet)
- Test: `packages/ui-core/test/layouts.test.ts`

**Interfaces:**
- Consumes: `Layout`, `LAYOUTS` from Task 1.
- Produces: `hierarchyPositions(nodes: GraphNode[], edges: GraphEdge[]): Map<string, Position>`; entry `hierarchy` (label `Hierarchy`, `keepsPositions: false`), placed between `force` and `radial`.

- [ ] **Step 1: Note the current size.** Run `pnpm --filter @graph-explorer/view build` and write down the size and gzip size it prints.

- [ ] **Step 2: Write the failing tests**

```ts
describe("hierarchy layout", () => {
  const nodes = ["a", "b", "c"].map((id) => node(id));

  it("runs a chain from top to bottom", () => {
    const p = LAYOUTS.hierarchy.positions(nodes, [edge("a", "b"), edge("b", "c")], { kept: new Map() });
    expect(p.get("a")!.y).toBeGreaterThan(p.get("b")!.y);
    expect(p.get("b")!.y).toBeGreaterThan(p.get("c")!.y);
  });
  it("places every node despite a cycle, a self-loop and a parallel edge", () => {
    const edges = [edge("a", "b"), edge("b", "c"), edge("c", "a"), edge("a", "a"), { ...edge("a", "b"), id: "again" }];
    const p = LAYOUTS.hierarchy.positions(nodes, edges, { kept: new Map() });
    expect(p.size).toBe(3);
    for (const q of p.values()) expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
  });
});
```

- [ ] **Step 3: Run** the test file. Expected: FAIL, `LAYOUTS.hierarchy` is undefined.

- [ ] **Step 4: Add the dependency:** `pnpm --filter @graph-explorer/ui-core add @dagrejs/dagre@^3.1.5`.

- [ ] **Step 5: Implement `hierarchyPositions`** with `import { Graph, layout } from "@dagrejs/dagre"`: `rankdir: "TB"`, `nodesep: 50`, `ranksep: 100`, every node 80 by 30; skip self-loops; return each node's center with y negated.

- [ ] **Step 6: Update the README bullet** to name force, hierarchy, radial, circular and geographic layouts.

- [ ] **Step 7: Run** `pnpm build && pnpm typecheck && pnpm test`. Expected: PASS.

- [ ] **Step 8: Check by hand** in the studio against a local database (`docs/studio.md`):
  - Every layout in the menu draws the graph. Node names in Hierarchy rarely overlap; tune the three spacing values if they do.
  - Expand in each layout. In Hierarchy, Radial and Circular the whole graph is in view afterwards.
  - Radial with a node selected, then run another query that returns that node: the most connected node is centered.
  - Time Hierarchy on 500 nodes (the node limit) and report the number.

- [ ] **Step 9: Compare the view build size** with Step 1 and report both.

- [ ] **Step 10: Commit** `feat(ui-core): hierarchy layout`.
