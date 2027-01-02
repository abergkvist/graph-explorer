// The only file that knows about Sigma.
import { MultiDirectedGraph } from "graphology";
import Sigma from "sigma";
import { extremityArrow, pathCurved, pathLine, pathLoop, sdfCircle, sdfDiamond, sdfSquare, sdfTriangle } from "sigma/rendering";
import type { GraphResult } from "@graph-explorer/normalizer";
import { LAYOUTS, type LayoutName, type Position } from "./layouts.ts";
import { labelStyles, nodeName, selectionFocus, type Captions, type Selection } from "./model.ts";
import { PALETTE, type Theme } from "./palette.ts";
import { nodeSize, zoomSizeRatio } from "./sizing.ts";
import type { CreateRenderer } from "./renderer.ts";

export const createSigmaRenderer: CreateRenderer = (el, events) => {
  const graph = new MultiDirectedGraph();
  let theme: Theme = "light";
  let data: Pick<GraphResult, "nodes" | "edges"> = { nodes: [], edges: [] };
  let selected: Selection | null = null;
  let highlight: Set<string> | null = null;
  let hidden = new Set<string>();
  let captions: Captions = {};
  let layout: LayoutName = "force";

  const attribute = (name: string) => ({ attribute: name });
  const sigma = new Sigma(graph, el, {
    primitives: {
      nodes: { shapes: [sdfCircle(), sdfSquare(), sdfDiamond(), sdfTriangle()] },
      edges: { paths: [pathLine(), pathCurved(), pathLoop()], extremities: [extremityArrow()], label: { minVisibilityThreshold: 0.99, fullVisibilityThreshold: 1 } }, // a type that does not fit is left out
    },
    styles: {
      nodes: {
        x: attribute("x"), y: attribute("y"), size: attribute("size"), color: attribute("color"),
        shape: attribute("shape"), label: attribute("label"), labelColor: attribute("labelColor"),
        visibility: attribute("visibility"), zIndex: attribute("zIndex"), labelVisibility: attribute("labelVisibility"),
        labelSize: 12, cursor: "grab",
      },
      edges: {
        size: attribute("size"), color: attribute("color"), visibility: attribute("visibility"),
        label: attribute("label"), labelColor: attribute("labelColor"), labelSize: 10,
        head: "arrow", parallelPath: "curved", cursor: "pointer",
      },
    },
    settings: {
      allowInvalidContainer: true,
      enableNodeDrag: true,
      enableEdgeEvents: true,
      autoRescale: "once", // keeps the view still while a node is dragged; reset when the graph is rebuilt
      itemSizesReference: "screen", // sizes in pixels, not in layout units
      zoomToSizeRatioFunction: zoomSizeRatio,
      renderEdgeLabels: true,
      labelRenderedSizeThreshold: 4,
      labelDensity: 0.7,
      labelGridCellSize: 150, // names are wide: fewer of them, so that they rarely overlap
      stagePadding: 60,
    },
  });

  // Sigma only listens to window resizes. The container also changes size when it is hidden
  // behind the table tab or when the panel is resized, so follow the element itself.
  const observer = new ResizeObserver(() => {
    if (!el.offsetWidth || !el.offsetHeight) return;
    sigma.resize();
    sigma.refresh();
  });
  observer.observe(el);

  sigma.on("clickNode", ({ node, event }) => {
    // A touch has its coordinates on the lifted finger, not on the event.
    const { original } = event;
    const { clientX, clientY } = "changedTouches" in original ? original.changedTouches[0]! : original;
    events.onNodeClick(node, { x: clientX, y: clientY });
  });
  sigma.on("clickEdge", ({ edge }) => events.onEdgeClick(edge));
  sigma.on("clickStage", () => events.onBackgroundClick());
  sigma.on("enterNode", ({ node }) => events.onNodeHover(node));
  sigma.on("leaveNode", () => events.onNodeHover(null));
  sigma.on("nodeDragStart", () => events.onNodeHover(null));

  /** Recomputes everything visual from data, theme, selection, search and label filter. */
  function paint() {
    const colors = PALETTE[theme];
    const styles = labelStyles(data.nodes.flatMap((n) => n.labels.slice(0, 1)));
    const around = selectionFocus(selected, data.edges);
    const focus = highlight ?? around?.nodes ?? null;
    const selectedNode = selected?.kind === "node" ? selected.id : undefined;
    const selectedEdge = selected?.kind === "edge" ? selected.id : undefined;

    for (const node of data.nodes) {
      const style = styles.get(node.labels[0] ?? "");
      const faded = focus !== null && !focus.has(node.id);
      const degree = graph.degree(node.id);
      graph.mergeNodeAttributes(node.id, {
        size: nodeSize(degree, node.id === selectedNode, data.nodes.length),
        color: faded ? colors.faded : style ? colors.nodes[style.color] : colors.placeholder,
        shape: style?.shape ?? "circle",
        label: faded || node.placeholder ? "" : nodeName(node, captions),
        labelColor: colors.label,
        labelVisibility: node.id === selectedNode || (highlight && highlight.size <= 20 && highlight.has(node.id)) ? "visible" : "auto",
        visibility: node.labels.some((label) => hidden.has(label)) ? "hidden" : "visible",
        zIndex: faded ? 0 : 1,
      });
    }
    const showTypes = data.edges.length <= 30;
    for (const edge of data.edges) {
      const chosen = edge.id === selectedEdge;
      // A search decides on its own; otherwise the selection does.
      const faded = highlight
        ? !(highlight.has(edge.source) && highlight.has(edge.target))
        : around !== null && !around.edges.has(edge.id);
      const gone = [edge.source, edge.target].some((id) => graph.getNodeAttribute(id, "visibility") === "hidden");
      graph.mergeEdgeAttributes(edge.id, {
        size: chosen ? 4 : 1.8,
        color: chosen ? colors.label : faded ? colors.faded : colors.edge,
        // Sigma fades text near the nodes; the spaces keep that away from the letters.
        label: chosen || (showTypes && !faded) ? `   ${edge.type}   ` : "",
        labelColor: colors.label,
        visibility: gone ? "hidden" : "visible",
      });
    }
  }

  const currentPositions = () =>
    new Map<string, Position>(graph.mapNodes((id, a) => [id, { x: a.x as number, y: a.y as number }]));

  /** Draws `data` in the chosen layout. `previous` holds positions to keep, e.g. across an expand. */
  function arrange(previous: Map<string, Position>) {
    const { nodes, edges } = data;
    graph.clear();
    events.onNodeHover(null); // Sigma forgets the hovered node here without a leaveNode
    const { keepsPositions, positions } = LAYOUTS[layout];
    const kept = keepsPositions ? previous : new Map<string, Position>();
    const target = positions(nodes, edges, { kept, center: selected?.kind === "node" ? selected.id : undefined });

    for (const { id } of nodes) graph.addNode(id, { ...(kept.get(id) ?? target.get(id)) });
    for (const edge of edges) graph.addDirectedEdgeWithKey(edge.id, edge.source, edge.target, {});
    paint();
  }

  return {
    setGraph(next) {
      const previous = currentPositions();
      data = next;
      arrange(previous);
      // A new or rearranged graph is shown whole; an expand that only adds nodes keeps the view where it is.
      if (!LAYOUTS[layout].keepsPositions || !next.nodes.some((n) => previous.has(n.id))) void sigma.getCamera().reset();
    },
    setLayout(next) {
      if (next === layout) return;
      layout = next;
      arrange(new Map());
      void sigma.getCamera().reset();
    },
    setSelected(next) { selected = next; paint(); },
    setHighlight(ids) { highlight = ids; paint(); },
    setHiddenLabels(labels) { hidden = labels; paint(); },
    setCaptions(next) { captions = next; paint(); },
    setTheme(next) { theme = next; paint(); },
    destroy: () => {
      observer.disconnect();
      sigma.kill();
    },
  };
};
