import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PenLine, Plus, X } from "lucide-react";
import type { ViewQuery } from "@mcp-graph-explorer/normalizer";
import { Button, Kbd, Tabs, TabsContent, TabsList, TabsTrigger, Tooltip, TooltipContent, TooltipTrigger, type Theme } from "@mcp-graph-explorer/ui-core";
import type { Connection } from "../../api.ts";
import { runQuery } from "../api.ts";
import { isMacPlatform, keyLabels } from "../shortcuts.ts";
import type { PickedNode } from "../chat.ts";
import type { QueryTab as Tab, TabAction, TabsState } from "../tabs.ts";
import { isWrite } from "./connection-bar.tsx";
import { QueryTab } from "./query-tab.tsx";
import type { ShownResult } from "./results.tsx";

const keys = keyLabels(isMacPlatform());
/** A tab keeps its newest results; a fifth run drops the oldest. */
const KEPT = 4;

type RunState = { busy?: boolean; error?: string };

export function QueryTabs({
  state,
  dispatch,
  connections,
  theme,
  namesKey,
  runRequest,
  focusTab,
  onFocused,
  onNew,
  onClose,
  onRan,
  onSaved,
  onSelectionChange,
  onNodeChange,
  onErrorChange,
  onExplain,
  onPlan,
  banner,
}: {
  state: TabsState;
  dispatch(action: TabAction): void;
  connections: Connection[];
  theme: Theme;
  namesKey: number;
  /** Runs that tab's draft once per new object, e.g. after a click on a label. */
  runRequest?: { tabId: string };
  /** The tab whose editor gets focus once it is shown. */
  focusTab?: string;
  onFocused(): void;
  onNew(): void;
  onClose(id: string): void;
  /** After every run, failed or not, on the connection it ran on. */
  onRan(connectionId: string, query: ViewQuery): void;
  /** After a query was saved from a tab. */
  onSaved(): void;
  /** What the active tab shows the assistant: the editor's selection, the selected node, the last error. */
  onSelectionChange(text: string): void;
  onNodeChange(node: PickedNode | undefined): void;
  onErrorChange(error: string | undefined): void;
  onExplain(tab: Tab, error: string): void;
  /** Only offered on connections whose dialect shows plans. */
  onPlan(tab: Tab, text: string): void;
  /** Shown between the tab strip and the editor, e.g. the welcome. */
  banner?: ReactNode;
}) {
  // Results live only here: a reload starts without them.
  const [results, setResults] = useState<Map<string, ShownResult[]>>(() => new Map());
  const [runs, setRuns] = useState<Map<string, RunState>>(() => new Map());
  const inFlight = useRef(new Set<string>());
  const connectionOf = (tab: Tab) => connections.find((c) => c.id === tab.connectionId) ?? connections[0]!;
  const latest = useRef({ connections, onRan });
  latest.current = { connections, onRan };

  const setRun = (tabId: string, run: RunState) => setRuns((now) => new Map(now).set(tabId, run));
  const run = useCallback(async (tab: Tab, text: string) => {
    // One run at a time per tab: a second ⌘↵ while one is in flight is ignored, not queued.
    if (inFlight.current.has(tab.id) || !text.trim()) return;
    inFlight.current.add(tab.id);
    const connection = latest.current.connections.find((c) => c.id === tab.connectionId);
    const query: ViewQuery = { answer_query: text };
    setRun(tab.id, { busy: true });
    try {
      const result = await runQuery(tab.connectionId, query);
      const shown: ShownResult = {
        id: crypto.randomUUID(),
        query,
        connectionId: tab.connectionId,
        connectionName: connection?.name ?? tab.connectionId,
        ranAt: new Date().toISOString(),
        result,
      };
      setResults((now) => new Map(now).set(tab.id, [shown, ...(now.get(tab.id) ?? [])].slice(0, KEPT)));
      setRun(tab.id, {});
    } catch (error) {
      setRun(tab.id, { error: error instanceof Error ? error.message : String(error) });
    } finally {
      inFlight.current.delete(tab.id);
    }
    latest.current.onRan(tab.connectionId, query);
  }, []);

  // Each request runs once: one left over from before a remount (e.g. after all connections were deleted) is not run again.
  const handledRun = useRef(runRequest);
  useEffect(() => {
    if (runRequest === handledRun.current) return;
    handledRun.current = runRequest;
    const tab = runRequest && state.tabs.find((t) => t.id === runRequest.tabId);
    if (tab) void run(tab, tab.draft);
  }, [runRequest]);

  // Forget the results of closed tabs.
  useEffect(() => {
    const open = new Set(state.tabs.map((t) => t.id));
    const prune = <T,>(map: Map<string, T>) => ([...map.keys()].every((id) => open.has(id)) ? map : new Map([...map].filter(([id]) => open.has(id))));
    setResults(prune);
    setRuns(prune);
  }, [state.tabs]);

  const closeResult = (tabId: string, id: string) =>
    setResults((now) => new Map(now).set(tabId, (now.get(tabId) ?? []).filter((r) => r.id !== id)));

  const active = state.tabs.find((t) => t.id === state.activeId)!;
  const activeError = runs.get(active.id)?.error;
  const errorChange = useRef(onErrorChange);
  errorChange.current = onErrorChange;
  useEffect(() => errorChange.current(activeError), [activeError]);

  return (
    <Tabs value={state.activeId} onValueChange={(id) => dispatch({ type: "activate", id })} className="flex min-h-0 flex-1 flex-col gap-0">
      <div className="flex h-9 shrink-0 items-center border-b pr-2">
        <TabsList variant="line" aria-label="Query tabs" className="h-9 min-w-0 justify-start overflow-x-auto rounded-none p-0">
          {/* The active mark is on the wrapper: the trigger's own underline sits below the list, where overflow-x-auto clips it. */}
          {state.tabs.map((tab, index) => {
            const connection = connectionOf(tab);
            const write = isWrite(connection);
            return (
              <div key={tab.id} className="flex h-full shrink-0 items-center border-r pr-1 data-[active=true]:shadow-[inset_0_-2px_0_var(--foreground)]" data-active={tab.id === state.activeId}>
                {/* TabsTrigger outside TooltipTrigger, so the tab's data-state wins over the tooltip's. */}
                <Tooltip>
                  <TabsTrigger value={tab.id} className="max-w-64 flex-none data-[state=active]:text-foreground" asChild>
                    <TooltipTrigger>
                      {write && <PenLine className="text-destructive" />}
                      <span className="truncate">{tab.title}</span>
                    </TooltipTrigger>
                  </TabsTrigger>
                  <TooltipContent>
                    {write ? `${connection.name}, write mode` : connection.name}
                    {index < 9 && <Kbd>{keys.tab(index + 1)}</Kbd>}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-xs" aria-label={`Close ${tab.title}`} onClick={() => onClose(tab.id)}>
                      <X />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Close tab {tab.id === state.activeId && <Kbd>{keys.closeTab}</Kbd>}
                  </TooltipContent>
                </Tooltip>
              </div>
            );
          })}
        </TabsList>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="New tab" onClick={onNew}>
              <Plus />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            New tab <Kbd>{keys.newTab}</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>
      <TabsContent value={active.id} className="flex min-h-0 flex-1 flex-col">
        {banner}
        {/* Only the active tab is mounted, which keeps the number of graph canvases (WebGL contexts) low. */}
        <QueryTab
          key={active.id}
          tab={active}
          connection={connectionOf(active)}
          results={results.get(active.id) ?? []}
          busy={runs.get(active.id)?.busy ?? false}
          error={activeError}
          theme={theme}
          namesKey={namesKey}
          focus={focusTab === active.id}
          onFocused={onFocused}
          onEdit={(draft) => dispatch({ type: "edit", id: active.id, draft })}
          onRun={(text) => void run(active, text)}
          onSaved={onSaved}
          onCloseResult={(id) => closeResult(active.id, id)}
          onSelectionChange={onSelectionChange}
          onNodeChange={onNodeChange}
          onExplain={() => activeError && onExplain(active, activeError)}
          // Relate shows no plans.
          onPlan={connectionOf(active).kind === "relate" ? undefined : (text) => onPlan(active, text)}
        />
      </TabsContent>
    </Tabs>
  );
}
