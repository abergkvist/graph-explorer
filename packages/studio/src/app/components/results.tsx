import { useEffect, useRef, useState } from "react";
import { PenLine, X } from "lucide-react";
import type { GraphResult, ViewQuery } from "@mcp-graph-explorer/normalizer";
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Kbd,
  ResultView,
  Tabs,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  labelStyles,
  nodeName,
  PALETTE,
  writeNote,
  type ResultViewState,
  type Theme,
} from "@mcp-graph-explorer/ui-core";
import { expand } from "../api.ts";
import type { PickedNode } from "../chat.ts";
import { isMacPlatform, keyLabels } from "../shortcuts.ts";
import { store, stored } from "../storage.ts";

/** `connectionId` is kept so a double-click expands on the database the result came from. */
export type ShownResult = { id: string; query: ViewQuery; connectionId: string; connectionName: string; ranAt: string; result: GraphResult };
type Layout = "tabs" | "columns";

const keys = keyLabels(isMacPlatform());
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const firstLine = (query: ViewQuery) => query.answer_query.trim().split("\n")[0] ?? "";

function Title({ shown, withConnection }: { shown: ShownResult; withConnection: boolean }) {
  return (
    <>
      {writeNote(shown.result.meta) && <PenLine className="text-destructive" aria-label="Write" />}
      <span className="text-muted-foreground tabular-nums">{time(shown.ranAt)}</span>
      {withConnection && <span className="shrink-0 text-muted-foreground">{shown.connectionName}</span>}
      <span className="truncate font-mono text-xs">{firstLine(shown.query)}</span>
    </>
  );
}

const FullQuery = ({ shown }: { shown: ShownResult }) => (
  <TooltipContent className="max-w-md">
    <pre className="font-mono text-xs whitespace-pre-wrap">{shown.query.answer_query}</pre>
  </TooltipContent>
);

/** The selected node of a shown result, with its label's colour as the graph draws it. */
function picked({ result, selected, captions }: ResultViewState, theme: Theme): PickedNode | undefined {
  const node = selected?.kind === "node" ? result.nodes.find((n) => n.id === selected.id) : undefined;
  if (!node) return undefined;
  const style = node.labels[0] === undefined ? undefined : labelStyles(result.nodes.flatMap((n) => n.labels.slice(0, 1))).get(node.labels[0]);
  return { id: node.id, labels: node.labels, caption: nodeName(node, captions), color: style && PALETTE[theme].nodes[style.color] };
}
const sameNode = (a?: PickedNode, b?: PickedNode) => a?.id === b?.id && a?.caption === b?.caption && a?.color === b?.color;

/** A tab's results, newest first: one at a time in tabs, or side by side with the newest on the right. */
export function Results({
  results,
  theme,
  onClose,
  onNodeChange,
}: {
  results: ShownResult[];
  theme: Theme;
  onClose(id: string): void;
  /** The node selected in the result on show (side by side: the one clicked last), for the assistant. */
  onNodeChange?(node: PickedNode | undefined): void;
}) {
  const [layout, setLayout] = useState<Layout>(() => (stored("studio.resultLayout") === "columns" ? "columns" : "tabs"));
  const chooseLayout = (value: string) => {
    if (value !== "tabs" && value !== "columns") return; // a click on the pressed item would unset it
    setLayout(value);
    store("studio.resultLayout", value);
  };
  const newest = results[0]?.id;
  // A new result is shown at once; closing the shown one shows the newest.
  const [selected, setSelected] = useState(newest);
  const [seen, setSeen] = useState(newest);
  if (seen !== newest) {
    setSeen(newest);
    setSelected(newest);
  }
  const shownId = results.some((r) => r.id === selected) ? selected : newest;

  // Each result's selected node; side by side, the result clicked last counts.
  const [nodes, setNodes] = useState<Map<string, PickedNode | undefined>>(() => new Map());
  const [touched, setTouched] = useState<string>();
  const viewChanged = (id: string, state: ResultViewState) => {
    const node = picked(state, theme);
    setNodes((now) => (sameNode(now.get(id), node) ? now : new Map(now).set(id, node)));
    if (node) setTouched(id);
  };
  const reported = layout === "tabs" ? shownId : touched;
  const node = reported === undefined || !results.some((r) => r.id === reported) ? undefined : nodes.get(reported);
  const nodeChange = useRef(onNodeChange);
  nodeChange.current = onNodeChange;
  useEffect(() => nodeChange.current?.(node), [node]);

  const columns = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (layout === "columns") columns.current?.lastElementChild?.scrollIntoView({ inline: "end", block: "nearest" });
  }, [newest, layout]);

  if (!results.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Run a query</EmptyTitle>
          <EmptyDescription>
            Write Cypher above and press <span className="whitespace-nowrap"><Kbd>{keys.run}</Kbd>,</span> or click a label in Schema.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  const withConnection = new Set(results.map((r) => r.connectionId)).size > 1;
  const view = (shown: ShownResult) => (
    <ResultView
      result={shown.result}
      theme={theme}
      expandNode={(id) => expand(shown.connectionId, id)}
      onViewChange={(state) => viewChanged(shown.id, state)}
      actions={
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close result" onClick={() => onClose(shown.id)}>
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Close result</TooltipContent>
        </Tooltip>
      }
    />
  );

  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={layout} onValueChange={chooseLayout} aria-label="Result layout">
          <ToggleGroupItem value="tabs" className="h-7 px-2">Tabs</ToggleGroupItem>
          <ToggleGroupItem value="columns" className="h-7 px-2">Side by side</ToggleGroupItem>
        </ToggleGroup>
        {layout === "tabs" && (
          <Tabs value={shownId} onValueChange={setSelected} className="min-w-0">
            <TabsList variant="line" className="h-9 max-w-full justify-start overflow-x-auto p-0">
              {results.map((shown) => (
                <Tooltip key={shown.id}>
                  {/* TabsTrigger outside TooltipTrigger, so the tab's data-state wins over the tooltip's. */}
                  <TabsTrigger value={shown.id} className="max-w-64 flex-none data-[state=active]:shadow-[inset_0_-2px_0_var(--foreground)]!" asChild>
                    <TooltipTrigger>
                      <Title shown={shown} withConnection={withConnection} />
                    </TooltipTrigger>
                  </TabsTrigger>
                  <FullQuery shown={shown} />
                </Tooltip>
              ))}
            </TabsList>
          </Tabs>
        )}
      </div>
      {layout === "tabs" ? (
        results.map((shown) => (
          // All stay mounted, so each keeps its camera and expansions while another is shown.
          <div key={shown.id} className={shown.id === shownId ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            {view(shown)}
          </div>
        ))
      ) : (
        <div ref={columns} className="grid min-h-0 flex-1 auto-cols-[minmax(360px,1fr)] grid-flow-col grid-rows-[minmax(0,1fr)] overflow-x-auto">
          {[...results].reverse().map((shown) => (
            <div key={shown.id} className="flex min-h-0 min-w-0 flex-col border-r last:border-r-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <p tabIndex={0} className="flex h-9 shrink-0 items-center gap-1.5 border-b px-3 text-sm [&_svg]:size-4 [&_svg]:shrink-0">
                    <Title shown={shown} withConnection />
                  </p>
                </TooltipTrigger>
                <FullQuery shown={shown} />
              </Tooltip>
              {view(shown)}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
