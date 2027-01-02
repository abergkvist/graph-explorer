# Hierarchy and Radial layouts

Issue: [#43](https://github.com/abergkvist/graph-explorer/issues/43)

## Intent

Graph Explorer is open source and should suit as many users as possible. The current layouts give an
overview (Force), a map (Geographic) and a ring (Circular). None shows direction ("what depends on
what") or distance ("what is around this node").

## Goals

- A Hierarchy layout for directed structures.
- A Radial layout: rings by number of steps from one node.
- A layout is described in one place, so that the next one is a function, a registry entry and a test.
- Force, Geographic and Circular behave as they do today.

**Non-goals:** Grouped by label, Concentric by degree, CoSE, grid, asynchronous or worker-based
layouts, layout options (direction, spacing), choosing a layout from a tool call, several layouts at once.

## Approaches

| Approach | Trade-off |
|---|---|
| **Registry of pure functions, Force included (chosen)** | Adding a layout is local; existing Force code has to move |
| Two more branches in the renderer | Least work now; the special cases keep growing |
| Registry with asynchronous layouts | Allows ELK or a worker; needs loading and cancel handling that no planned layout uses |

Hierarchy uses `@dagrejs/dagre` (MIT, synchronous). ELK is much larger and licensed EPL-2.0 or GPL. An
own implementation with crossing reduction is not worth maintaining.

## Design

### Registry

`packages/ui-core/src/layouts.ts` holds every layout:

```ts
interface Layout {
  label: string;
  /** Whether nodes already drawn stay where they are when the graph changes, e.g. on expand. */
  keepsPositions: boolean;
  positions(nodes: GraphNode[], edges: GraphEdge[], context: { kept: Map<string, Position>; center?: string }): Map<string, Position>;
  /** Left out of the menu when false. */
  available?(nodes: GraphNode[]): boolean;
}
```

| Menu order | `keepsPositions` | `available` |
|---|---|---|
| Force (default) | yes | |
| Hierarchy | no | at most 1,000 edges |
| Radial | no | |
| Circular | no | |
| Geographic | yes | at least two nodes with coordinates |

`sigma-renderer.ts` has no per-layout branches. It passes the previous positions as `kept` if the
layout keeps positions (otherwise an empty map), and places each node at its kept position, or else at
the computed one.

ForceAtlas2 moves from the renderer into the Force entry, run on a temporary `graphology` graph with the
same settings. When `kept` holds any of the nodes, Force places only the new ones (today's
`expansionPositions`) without running the forces.

The toolbar filters the menu with `available`. `result-view.tsx` uses the same check to fall back to
Force when a new result, or an expand, cannot use the chosen layout.

### Hierarchy

- Top to bottom, following edge direction.
- Dagre's y axis points down and Sigma's up, so y is negated.
- Self-loops and duplicate source–target pairs are left out of the calculation; all edges are still drawn.
- Cycles and unconnected parts are handled by Dagre.
- Spacing is tuned by eye so that node names rarely overlap.

### Radial

- The center is the selected node if it is in the graph, otherwise the node with the most edges.
- Ring number is the shortest distance from the center, ignoring edge direction.
- Each branch gets a sector sized by the number of leaves under it, so that children sit near their parent.
- A ring's radius grows when it holds too many nodes to fit, and is always larger than the ring inside it.
- Nodes with no path to the center go on one outer ring.

### Behaviour

- Choosing a layout rearranges all nodes and resets the camera, as today.
- Selecting a node never moves anything.
- Expand in Hierarchy, Radial or Circular recomputes the whole graph, so dragged positions are lost. The
  camera is reset so that the new arrangement is in view.
- Because a double-click selects the node before expanding it, expanding in Radial moves that node to the
  center.
- To recenter Radial without expanding, select a node, switch to another layout and back.

## Known limitations

- Only node positions are taken from Dagre. Edges are drawn as today, so a long edge can pass behind a node.
- Nodes without edges end up side by side in the top row of Hierarchy, which can get wide.
- Layouts run on the main thread. Dagre takes seconds near 1,000 edges and far longer above, which is
  why Hierarchy is not offered there.

## Testing

Unit tests in `packages/ui-core/test/layouts.test.ts`, only these:

- Hierarchy: a chain is ordered top to bottom, and a cycle gets a position for every node.
- Radial: the selected node is at the center, ring radius follows distance, unreachable nodes are outermost.
- Force: kept nodes are not given new positions.

Checked by hand: each layout in the app, expand in each, and the time Hierarchy takes on a graph at the
node limit. The build size of `packages/view` is compared before and after adding Dagre.

## Documentation

`README.md` names the new layouts where it mentions choosing one.

## Left to the builder

Spacing constants, function names, and whether the layouts stay in one file or get one each.
