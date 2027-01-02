import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "@graph-explorer/normalizer";
import { circularPositions, expansionPositions, geographicPositions, hasCoordinates, LAYOUTS } from "../src/layouts.ts";

const node = (id: string, props: GraphNode["props"] = {}): GraphNode => ({ id, labels: [], props });
const edge = (source: string, target: string): GraphEdge => ({ id: `${source}-${target}`, type: "T", source, target, props: {} });

describe("geographic layout", () => {
  const nodes = [node("a", { lat: 60, lon: 15 }), node("s"), node("b", { lat: 61, lon: 17 }), node("alone")];
  const edges = [edge("a", "s"), edge("s", "b")];

  it("is offered only when at least two nodes have coordinates", () => {
    expect(hasCoordinates(nodes)).toBe(true);
    expect(hasCoordinates([nodes[0]!, node("x", { lat: "north" })])).toBe(false);
    expect(hasCoordinates([node("p", { at: { srid: 4326, x: 15, y: 60 } }), node("q", { latitude: 61, longitude: 17 })])).toBe(true);
  });
  it("puts north up and places nodes without coordinates between their neighbours", () => {
    const p = geographicPositions(nodes, edges);
    expect(p.get("b")!.x).toBeGreaterThan(p.get("a")!.x);
    expect(p.get("b")!.y).toBeGreaterThan(p.get("a")!.y);
    expect(p.get("s")!.x).toBeCloseTo((p.get("a")!.x + p.get("b")!.x) / 2);
    expect(p.get("s")!.y).toBeCloseTo((p.get("a")!.y + p.get("b")!.y) / 2);
    expect(Number.isFinite(p.get("alone")!.x) && Number.isFinite(p.get("alone")!.y)).toBe(true);
  });

  it("does not stack nodes without coordinates on their only neighbour", () => {
    const town = [node("a", { lat: 60, lon: 15 }), node("b", { lat: 61, lon: 17 }), node("p"), node("q"), node("r")];
    const p = geographicPositions(town, [edge("a", "b"), edge("p", "a"), edge("q", "a"), edge("r", "q")]);
    const all = [...p.values()];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) expect(Math.hypot(all[i]!.x - all[j]!.x, all[i]!.y - all[j]!.y)).toBeGreaterThan(1);
    }
  });
});

describe("expanding", () => {
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const nodes = ["hub", "old", "a", "b", "c", "far"].map((id) => node(id));
  const edges = [edge("old", "hub"), edge("hub", "a"), edge("hub", "b"), edge("c", "hub"), edge("far", "c")];

  it("puts new nodes a normal edge length away from their neighbour, apart from each other", () => {
    const kept = new Map([["hub", { x: 0, y: 0 }], ["old", { x: -80, y: 0 }]]);
    const p = expansionPositions(nodes, edges, kept);
    expect([...p.keys()].sort()).toEqual(["a", "b", "c", "far"]);
    for (const id of ["a", "b", "c"]) {
      expect(distance(p.get(id)!, kept.get("hub")!)).toBeCloseTo(80);
      expect(distance(p.get(id)!, kept.get("old")!)).toBeGreaterThan(80);
    }
    expect(distance(p.get("a")!, p.get("b")!)).toBeGreaterThan(40);
    expect(distance(p.get("far")!, p.get("c")!)).toBeCloseTo(80);
  });
  it("uses a default distance when there is no edge to measure", () => {
    const p = expansionPositions(nodes.slice(0, 1).concat(node("a")), [edge("hub", "a")], new Map([["hub", { x: 5, y: 5 }]]));
    expect(distance(p.get("a")!, { x: 5, y: 5 })).toBeCloseTo(100);
  });
});

describe("circular layout", () => {
  it("spreads nodes on one circle with connected nodes next to each other", () => {
    const p = circularPositions([node("a"), node("c"), node("b"), node("d")], [edge("a", "b"), edge("b", "c"), edge("c", "d")]);
    const radius = [...p.values()].map((q) => Math.hypot(q.x, q.y));
    for (const r of radius) expect(r).toBeCloseTo(radius[0]!);
    const order = [...p].sort(([, u], [, v]) => Math.atan2(u.y, u.x) - Math.atan2(v.y, v.x)).map(([id]) => id).join("");
    expect("abcdabcd").toContain(order);
  });
});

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
  it("keeps nodes apart when one branch is much larger than the others", () => {
    const names = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i}`);
    const near = names("n", 20);
    const far = names("f", 100);
    const all = ["hub", "big", ...near, ...far].map((id) => node(id));
    const links = [...["big", ...near].map((id) => edge("hub", id)), ...far.map((id) => edge("big", id))];
    const p = [...LAYOUTS.radial.positions(all, links, { kept: new Map(), center: "hub" }).values()];
    const closest = Math.min(...p.flatMap((a, i) => p.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
    expect(closest).toBeGreaterThan(25);
  });
});

describe("hierarchy layout", () => {
  const nodes = ["a", "b", "c"].map((id) => node(id));

  it("runs a chain from top to bottom", () => {
    const p = LAYOUTS.hierarchy.positions(nodes, [edge("a", "b"), edge("b", "c")], { kept: new Map() });
    expect(p.get("a")!.y).toBeGreaterThan(p.get("b")!.y);
    expect(p.get("b")!.y).toBeGreaterThan(p.get("c")!.y);
  });
  it("is not offered for graphs so dense that it would freeze the page", () => {
    const edges = (count: number) => Array.from({ length: count }, () => edge("a", "b"));
    expect(LAYOUTS.hierarchy.available!(nodes, edges(1000))).toBe(true);
    expect(LAYOUTS.hierarchy.available!(nodes, edges(1001))).toBe(false);
  });
  it("places every node despite a cycle, a self-loop and a parallel edge", () => {
    const edges = [edge("a", "b"), edge("b", "c"), edge("c", "a"), edge("a", "a"), { ...edge("a", "b"), id: "again" }];
    const p = LAYOUTS.hierarchy.positions(nodes, edges, { kept: new Map() });
    expect(p.size).toBe(3);
    for (const q of p.values()) expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
  });
});
