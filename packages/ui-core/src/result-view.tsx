import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cutText, mergeGraphs } from "@graph-explorer/normalizer/graph";
import type { GraphResult } from "@graph-explorer/normalizer";
import { Button } from "./components/ui/button.tsx";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs.tsx";
import { cellText, DataTable } from "./components/data-table.tsx";
import { EdgeDetails } from "./components/edge-details.tsx";
import { GraphCanvas } from "./components/graph-canvas.tsx";
import { NodeDetails } from "./components/node-details.tsx";
import { Toolbar } from "./components/toolbar.tsx";
import { Message } from "./message.tsx";
import { LAYOUTS, type LayoutName } from "./layouts.ts";
import { cutNote, pickView, searchNodes, writeNote, type Captions, type Selection } from "./model.ts";
import type { Theme } from "./palette.ts";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export interface ResultViewState { result: GraphResult; selected: Selection | null; captions: Captions }

export interface ResultViewProps {
  result: GraphResult;
  theme: Theme;
  /** Neighbours for a double-clicked node; without it, double-click does nothing. */
  expandNode?(id: string): Promise<GraphResult>;
  /** A click selected something, or a new result cleared a selection. Not called on mount. */
  onSelect?(selection: Selection | null): void;
  onCaptionsChange?(captions: Captions): void;
  /** After any change to what is shown, and once on mount. Always calls the latest handler. */
  onViewChange?(state: ResultViewState): void;
  /** Buttons at the right end of the header. */
  actions?: ReactNode;
  /** Between the header and the result, e.g. a query editor. */
  panel?: ReactNode;
  initialSelection?: Selection;
}

export function ResultView({ result: given, theme, expandNode, onSelect, onCaptionsChange, onViewChange, actions, panel, initialSelection }: ResultViewProps) {
  // Expanding adds to this copy; it is gone if the view is reloaded.
  const [result, setResult] = useState(given);
  const [selected, setSelected] = useState<Selection | null>(initialSelection ?? null);
  const [expansion, setExpansion] = useState<{ busy?: boolean; error?: string }>({});
  const [tab, setTab] = useState("graph");
  const byId = (id: string) => result.nodes.find((n) => n.id === id);
  const node = selected?.kind === "node" ? byId(selected.id) : undefined;
  const edge = selected?.kind === "edge" ? result.edges.find((e) => e.id === selected.id) : undefined;
  const [search, setSearch] = useState("");
  const [layout, setLayout] = useState<LayoutName>("force");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [captions, setCaptions] = useState<Captions>(given.captions ?? {});
  const setCaption = (label: string, property: string | undefined) => {
    const { [label]: _, ...rest } = captions;
    const next = property === undefined ? rest : { ...rest, [label]: property };
    setCaptions(next);
    onCaptionsChange?.(next);
  };
  const matches = useMemo(() => searchNodes(result.nodes, search), [result, search]);
  const view = pickView(result);

  // A run or a reset hands in another result. Layout, hidden labels and the editor stay as they are.
  const [shown, setShown] = useState(given);
  if (shown !== given) {
    setShown(given);
    setResult(given);
    setSelected(null);
    setExpansion({});
    setSearch("");
    if (!given.table.columns.length) setTab("graph");
  }
  // A new result, or an expand, may be one the chosen layout cannot draw.
  if (!(LAYOUTS[layout].available?.(result.nodes, result.edges) ?? true)) setLayout("force");
  const current = useRef(given);
  current.current = given;
  // The server still remembers a node from the earlier result.
  const selectedBefore = useRef(selected);
  useEffect(() => {
    if (selectedBefore.current) onSelect?.(null);
  }, [given]);
  useEffect(() => void (selectedBefore.current = selected), [selected]);
  const viewChange = useRef(onViewChange);
  viewChange.current = onViewChange;
  useEffect(() => viewChange.current?.({ result, selected, captions }), [result, selected, captions]);
  const toggle = (label: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (!next.delete(label)) next.add(label);
      return next;
    });

  const select = (next: Selection | null) => {
    setSelected(next);
    // Clicking the selected node again must not hide that it is being expanded.
    if (next?.id !== selected?.id) setExpansion({});
    onSelect?.(next);
  };
  const expanding = useRef(new Set<string>());
  const expandSelected = async (id: string) => {
    if (!expandNode || expanding.current.has(id)) return; // a second double-click while the first is fetching
    expanding.current.add(id);
    setExpansion({ busy: true });
    const startedOn = current.current;
    try {
      const extra = await expandNode(id);
      if (current.current !== startedOn) return; // belongs to an earlier result
      setResult((now) => mergeGraphs(now, extra));
      setExpansion({});
    } catch (error) {
      if (current.current !== startedOn) return;
      setExpansion({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      expanding.current.delete(id);
    }
  };
  const showTabs = view === "graph" && result.table.columns.length > 0;
  const summary =
    view === "graph"
      ? `${plural(result.nodes.length, "node")}, ${plural(result.edges.length, "relationship")}`
      : view === "table" ? plural(result.table.rows.length, "row") : "";

  return (
    <>
      <header className="flex min-h-11 flex-wrap items-center gap-3 border-b px-3 py-1.5">
        {showTabs && (
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="h-8">
              <TabsTrigger value="graph">Graph</TabsTrigger>
              <TabsTrigger value="table">Table</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <span className="text-xs text-muted-foreground tabular-nums">{summary}</span>
        <div className="ml-auto flex gap-2">
          {actions}
        </div>
      </header>
      {panel}
      {cutNote(result.meta) && <p className="border-b bg-muted px-3 py-1.5 text-xs">{cutNote(result.meta)}</p>}
      {writeNote(result.meta) && view !== "empty" && <p className="border-b bg-muted px-3 py-1.5 text-xs">{writeNote(result.meta)}</p>}
      {view === "empty" && <Message text={writeNote(result.meta) ?? (cutText(result.meta.cut) ? "The result is too large to load" : "No results")} />}
      {view === "value" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 p-6">
          <p className="max-w-full text-5xl font-semibold tracking-tight break-words tabular-nums">{cellText(result.table.rows[0]![0]!)}</p>
          <p className="text-sm text-muted-foreground">{result.table.columns[0]}</p>
        </div>
      )}
      {view === "table" && <DataTable table={result.table} />}
      {view === "graph" && (
        <>
          {/* Kept mounted so the layout and camera survive a visit to the table tab. */}
          <div className={tab === "graph" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <Toolbar
              result={result}
              theme={theme}
              query={search}
              onQuery={setSearch}
              matches={matches?.size}
              hidden={hidden}
              onToggle={toggle}
              layout={layout}
              onLayout={setLayout}
            />
            <GraphCanvas result={result} theme={theme} selected={selected} onSelect={select} onExpand={(id) => void expandSelected(id)} highlight={matches} hidden={hidden} captions={captions} layout={layout} />
            {node && (
              <NodeDetails
                node={node}
                captions={captions}
                onCaption={setCaption}
                {...expansion}
                onClose={() => select(null)}
              />
            )}
            {edge && <EdgeDetails edge={edge} source={byId(edge.source)!} target={byId(edge.target)!} captions={captions} onClose={() => select(null)} />}
          </div>
          {tab === "table" && <DataTable table={result.table} />}
        </>
      )}
    </>
  );
}
