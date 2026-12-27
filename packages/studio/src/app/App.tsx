import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  mayChangeSchema,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  SidebarProvider,
  Spinner,
  TooltipProvider,
  useDefaultLayout,
} from "@mcp-graph-explorer/ui-core";
import { toast, Toaster } from "@mcp-graph-explorer/ui-core/toast";
import type { ViewQuery } from "@mcp-graph-explorer/normalizer";
import type { AiState, ChatContext, Connection } from "../api.ts";
import { aiState, listConnections } from "./api.ts";
import { contextFor, type PickedNode } from "./chat.ts";
import { ask, AssistantPanel, newSession, stopAnswer, type ChatSession } from "./components/assistant-panel.tsx";
import { AiSettings } from "./components/ai-settings.tsx";
import { ConnectionBar, isWrite } from "./components/connection-bar.tsx";
import { ConnectionForm } from "./components/connection-form.tsx";
import { HistoryPanel } from "./components/history-panel.tsx";
import { PasswordPrompt } from "./components/password-prompt.tsx";
import { QueryTabs } from "./components/query-tabs.tsx";
import { SavedPanel } from "./components/saved-panel.tsx";
import { SchemaBrowser } from "./components/schema-browser.tsx";
import { ShortcutList } from "./components/shortcut-list.tsx";
import { sidebarStartsOpen, StudioSidebar } from "./components/studio-sidebar.tsx";
import { isMacPlatform, keyLabels, shortcutFor } from "./shortcuts.ts";
import { store, stored } from "./storage.ts";
import { restoreTabs, tabsReducer, type TabAction, type TabsState } from "./tabs.ts";
import { useTheme } from "./use-theme.ts";

export type OpenTabOptions = {
  connectionId: string;
  draft: string;
  title?: string;
  run?: boolean;
  /** Put the draft into the active tab instead of opening a new one. */
  replace?: boolean;
};
export type OpenTab = (options: OpenTabOptions) => void;

const mac = isMacPlatform();
/** Open modals; the palette is a popover and keeps the shortcuts. */
const MODALS = '[data-slot="dialog-content"], [data-slot="alert-dialog-content"], [data-slot="sheet-content"]';
const keys = keyLabels(mac);
const layoutStorage = { getItem: stored, setItem: store };
const EXPLAIN_PROMPT = "Why did this query fail, and how do I fix it?";
const PLAN_PROMPT = "Explain the plan of this query and how to make it faster.";
// Memgraph refuses PROFILE inside the transaction the studio runs queries in.
const MEMGRAPH_PLAN = " Use EXPLAIN: Memgraph cannot PROFILE inside a transaction.";

type FormState = { connection?: Connection } | undefined;

export function App() {
  const theme = useTheme();
  const [connections, setConnections] = useState<Connection[]>();
  const [loadError, setLoadError] = useState<string>();
  const [form, setForm] = useState<FormState>();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [schemaKey, setSchemaKey] = useState(0);
  const [historyKey, setHistoryKey] = useState(0);
  const [savedKey, setSavedKey] = useState(0);
  const [welcomeDismissed, setWelcomeDismissed] = useState(() => stored("studio.welcomeDismissed") === "true");

  // The ref is the state as of the last action, so actions in one event see each other.
  const [tabs, setTabs] = useState<TabsState>();
  const tabsRef = useRef<TabsState>(undefined);
  const apply = useCallback((action: TabAction) => {
    if (!tabsRef.current) return undefined;
    const next = tabsReducer(tabsRef.current, action);
    tabsRef.current = next;
    setTabs(next);
    return next;
  }, []);
  // Saved on every change; drafts hold no secrets.
  useEffect(() => void (tabs && store("studio.tabs", JSON.stringify(tabs))), [tabs]);
  const [focusTab, setFocusTab] = useState<string>();
  const [runRequest, setRunRequest] = useState<{ tabId: string }>();

  // The assistant: one chat per connection, in memory only, kept while the panel is closed.
  const [assistantOpen, setAssistantOpen] = useState(() => stored("studio.assistantOpen") === "true");
  const [assistantFocus, setAssistantFocus] = useState(0);
  const [ai, setAi] = useState<AiState>();
  const sessions = useRef(new Map<string, ChatSession>());
  const [, setSessionsChanged] = useState(0);
  const sessionFor = (connectionId: string) => {
    let session = sessions.current.get(connectionId);
    if (!session) sessions.current.set(connectionId, (session = newSession(connectionId)));
    return session;
  };
  const showAssistant = useCallback((open: boolean) => {
    setAssistantOpen(open);
    store("studio.assistantOpen", String(open));
    if (open) setAssistantFocus((n) => n + 1);
  }, []);
  useEffect(() => {
    // Read again on each opening: the settings may have changed meanwhile.
    if (assistantOpen) aiState().then(setAi, () => undefined);
  }, [assistantOpen]);
  const assistantLayout = useDefaultLayout({ id: "studio.assistant", storage: layoutStorage, panelIds: assistantOpen ? ["main", "assistant"] : ["main"] });
  // What the active tab shows, for the assistant's context.
  const [editorSelection, setEditorSelection] = useState("");
  const [pickedNode, setPickedNode] = useState<PickedNode>();
  const [tabError, setTabError] = useState<string>();

  const openTab: OpenTab = useCallback(
    ({ connectionId, draft, title, run, replace }) => {
      if (replace && tabsRef.current) {
        const id = tabsRef.current.activeId;
        apply({ type: "edit", id, draft });
        setFocusTab(id);
        return;
      }
      const next = apply({ type: "open", connectionId, draft, title });
      if (!next) return;
      setFocusTab(next.activeId);
      if (run) setRunRequest({ tabId: next.activeId });
    },
    [apply],
  );

  /** The first load restores the tabs; later loads move tabs off deleted connections. */
  const syncTabs = (list: Connection[]) => {
    if (!list.length) return;
    const ids = list.map((c) => c.id);
    if (!tabsRef.current) {
      tabsRef.current = restoreTabs(stored("studio.tabs"), ids, ids[0]!);
      setTabs(tabsRef.current);
      return;
    }
    for (const tab of tabsRef.current.tabs) if (!ids.includes(tab.connectionId)) apply({ type: "setConnection", id: tab.id, connectionId: ids[0]! });
    // A deleted connection takes its chat with it.
    for (const [id, session] of sessions.current) {
      if (ids.includes(id)) continue;
      session.chat.stop();
      sessions.current.delete(id);
    }
  };

  const reload = useCallback(
    () =>
      listConnections().then(
        (list) => {
          setConnections(list);
          setLoadError(undefined);
          syncTabs(list);
          return list;
        },
        (error: unknown) => {
          setLoadError(error instanceof Error ? error.message : String(error));
          return undefined;
        },
      ),
    [],
  );
  useEffect(() => void reload(), [reload]);

  const activeTab = tabs?.tabs.find((t) => t.id === tabs.activeId);
  // A deleted or unknown connection falls back to the first one.
  const active = connections?.find((c) => c.id === activeTab?.connectionId) ?? connections?.[0];

  // Opened with Alt+K: focus goes back where it was. After choosing a connection or tab: to the editor.
  // After "Assistant" in the palette, focus goes to the panel's prompt.
  const paletteReturn = useRef<{ chose: boolean; to: Element | null; assistant?: boolean }>({ chose: false, to: null });
  const paletteClosed = (event: Event) => {
    const { chose, to, assistant } = paletteReturn.current;
    paletteReturn.current = { chose: false, to: null };
    if (assistant) {
      event.preventDefault();
      setAssistantFocus((n) => n + 1);
    } else if (chose && tabsRef.current) {
      event.preventDefault();
      setFocusTab(tabsRef.current.activeId);
    } else if (to instanceof HTMLElement && to.isConnected) {
      event.preventDefault();
      to.focus();
    }
  };
  const fromPalette =
    <A extends unknown[]>(action: (...args: A) => void) =>
    (...args: A) => {
      paletteReturn.current.chose = true;
      action(...args);
    };

  // ⌥I opens the panel with focus in its prompt, or closes it when focus is already there.
  const toggleAssistant = (fromKey: boolean) => {
    const inPanel = document.activeElement?.closest('aside[aria-label="Assistant"]');
    if (!assistantOpen) showAssistant(true);
    else if (fromKey && !inPanel) setAssistantFocus((n) => n + 1);
    else showAssistant(false);
  };
  const askAssistant = (connectionId: string, text: string, context: ChatContext) => {
    showAssistant(true);
    if (ai && !ai.settings) return; // the panel shows how to set it up
    ask(sessionFor(connectionId), text, context);
  };

  const latest = useRef({ active, openTab, toggleAssistant });
  latest.current = { active, openTab, toggleAssistant };
  useEffect(() => {
    // Capture phase, so the editor never sees these keys.
    const onKey = (event: KeyboardEvent) => {
      const shortcut = shortcutFor(event, mac);
      const state = tabsRef.current;
      const { active, openTab, toggleAssistant } = latest.current;
      // Behind a modal (connection form, password prompt, shortcut list) the keys belong to the modal.
      if (!shortcut || !state || !active || document.querySelector(MODALS)) return;
      event.preventDefault();
      if (shortcut.type === "assistant") {
        if (!event.repeat) toggleAssistant(true);
      } else if (shortcut.type === "newTab") openTab({ connectionId: active.id, draft: "" });
      else if (shortcut.type === "closeTab") {
        // Holding Alt+W must not close one tab after another.
        if (!event.repeat) setFocusTab(apply({ type: "close", id: state.activeId })?.activeId);
      }
      else if (shortcut.type === "tab") {
        if (state.tabs[shortcut.index]) setFocusTab(apply({ type: "activateIndex", index: shortcut.index })?.activeId);
      } else {
        paletteReturn.current = { chose: false, to: document.activeElement };
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [apply]);

  const dismissWelcome = () => {
    store("studio.welcomeDismissed", "true");
    setWelcomeDismissed(true);
  };

  const saved = (connection: Connection, added: boolean) => {
    setForm(undefined);
    void reload();
    // The active tab moves to a connection just added.
    if (added && tabsRef.current) apply({ type: "setConnection", id: tabsRef.current.activeId, connectionId: connection.id });
    setSchemaKey((n) => n + 1);
    if (added) {
      dismissWelcome();
      toast(`Added ${connection.name}`);
    }
  };
  const deleted = (connection: Connection) => {
    setForm(undefined);
    void reload();
    toast(`Deleted ${connection.name}`);
  };
  const ran = useCallback((_connectionId: string, query: ViewQuery) => {
    // The query may have added labels, types or properties.
    if (mayChangeSchema(query)) setSchemaKey((n) => n + 1);
    setHistoryKey((n) => n + 1);
  }, []);
  const focused = useCallback(() => setFocusTab(undefined), []);

  const formFallback = form?.connection && connections?.find((c) => c.id !== form.connection?.id)?.name;
  const paletteTabs = (tabs?.tabs ?? []).map((tab, index) => ({
    id: tab.id,
    title: tab.title,
    connectionName: connections?.find((c) => c.id === tab.connectionId)?.name ?? "",
    shortcut: index < 9 ? keys.tab(index + 1) : undefined,
    onSelect: fromPalette(() => void apply({ type: "activate", id: tab.id })),
  }));

  return (
    <TooltipProvider>
      {isWrite(active) && <div aria-hidden className="pointer-events-none fixed inset-0 z-50 border-2 border-destructive" />}
      <SidebarProvider defaultOpen={sidebarStartsOpen()} className="h-svh min-h-0 flex-col">
        <ConnectionBar
          connections={connections ?? []}
          active={active}
          paletteOpen={paletteOpen}
          onPaletteOpenChange={setPaletteOpen}
          tabs={paletteTabs}
          onChoose={fromPalette((c: Connection) => void (tabsRef.current && apply({ type: "setConnection", id: tabsRef.current.activeId, connectionId: c.id })))}
          onNew={() => setForm({})}
          onEdit={(connection) => setForm({ connection })}
          onShortcuts={() => setShortcutsOpen(true)}
          onAiSettings={() => setAiSettingsOpen(true)}
          assistantOpen={assistantOpen}
          onAssistant={() => {
            if (paletteOpen) paletteReturn.current.assistant = true;
            toggleAssistant(false);
          }}
          onCloseAutoFocus={paletteClosed}
        />
        {connections === undefined || (active && !tabs) ? (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            {loadError ? (
              <Alert variant="destructive" className="max-w-md">
                <AlertTitle>The studio did not answer</AlertTitle>
                <AlertDescription>{loadError}</AlertDescription>
              </Alert>
            ) : (
              <Spinner />
            )}
          </div>
        ) : !active || !tabs ? (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyTitle>No connections</EmptyTitle>
              <EmptyDescription>Add a database to start querying.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => setForm({})}>
                New connection
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="flex min-h-0 flex-1">
            <StudioSidebar
              schema={<SchemaBrowser connection={active} reloadKey={schemaKey} openTab={openTab} onEdit={() => setForm({ connection: active })} />}
              history={<HistoryPanel connection={active} reloadKey={historyKey} openTab={openTab} />}
              saved={<SavedPanel connections={connections} active={active} reloadKey={savedKey} openTab={openTab} />}
            />
            <ResizablePanelGroup
              orientation="horizontal"
              className="min-w-0 flex-1"
              defaultLayout={assistantLayout.defaultLayout}
              onLayoutChanged={assistantLayout.onLayoutChanged}
            >
              <ResizablePanel id="main" minSize="40" className="flex min-w-0 flex-col">
                <main className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <QueryTabs
                    state={tabs}
                    dispatch={apply}
                    connections={connections}
                    theme={theme}
                    namesKey={schemaKey}
                    runRequest={runRequest}
                    focusTab={focusTab}
                    onFocused={focused}
                    onNew={() => openTab({ connectionId: active.id, draft: "" })}
                    onClose={(id) => apply({ type: "close", id })}
                    onRan={ran}
                    onSaved={() => setSavedKey((n) => n + 1)}
                    onSelectionChange={setEditorSelection}
                    onNodeChange={setPickedNode}
                    onErrorChange={setTabError}
                    onExplain={(tab, error) => askAssistant(tab.connectionId, EXPLAIN_PROMPT, { draft: tab.draft, error })}
                    onPlan={(tab, text) => {
                      const connection = connections.find((c) => c.id === tab.connectionId);
                      const memgraph = connection?.kind === "bolt" && connection.dialect === "memgraph";
                      askAssistant(tab.connectionId, PLAN_PROMPT + (memgraph ? MEMGRAPH_PLAN : ""), text === tab.draft ? { draft: text } : { selection: text });
                    }}
                    banner={
                      !welcomeDismissed && (
                        <Alert className="m-3 mb-0 w-auto">
                          <AlertTitle>This is an example graph of trains, stored with the studio.</AlertTitle>
                          <AlertDescription>
                            <p>Click a label to see its nodes, or add your own database.</p>
                            <div className="mt-2 flex gap-2">
                              <Button size="sm" onClick={() => setForm({})}>
                                New connection
                              </Button>
                              <Button size="sm" variant="ghost" onClick={dismissWelcome}>
                                Dismiss
                              </Button>
                            </div>
                          </AlertDescription>
                        </Alert>
                      )
                    }
                  />
                </main>
              </ResizablePanel>
              {assistantOpen && (
                <>
                  <ResizableHandle />
                  <ResizablePanel id="assistant" defaultSize="28" minSize="320px" maxSize="45">
                    <AssistantPanel
                      session={sessionFor(active.id)}
                      connection={active}
                      ai={ai}
                      context={contextFor({ title: activeTab?.title ?? "", draft: activeTab?.draft ?? "", selection: editorSelection, error: tabError }, pickedNode)}
                      draftTitle={activeTab?.title ?? ""}
                      nodeColor={pickedNode?.color}
                      replaceable={activeTab?.connectionId === active.id}
                      focusKey={assistantFocus}
                      openTab={openTab}
                      onNewChat={() => {
                        const old = sessions.current.get(active.id);
                        if (old) stopAnswer(old);
                        sessions.current.set(active.id, newSession(active.id));
                        setSessionsChanged((n) => n + 1);
                      }}
                      onClose={() => showAssistant(false)}
                      onOpenSettings={() => setAiSettingsOpen(true)}
                    />
                  </ResizablePanel>
                </>
              )}
            </ResizablePanelGroup>
          </div>
        )}
      </SidebarProvider>
      {form && (
        <ConnectionForm connection={form.connection} fallbackName={formFallback || undefined} onClose={() => setForm(undefined)} onSaved={saved} onDeleted={deleted} />
      )}
      <PasswordPrompt connections={connections ?? []} onStored={() => void reload()} />
      {aiSettingsOpen && <AiSettings onClose={() => setAiSettingsOpen(false)} onSaved={setAi} />}
      <ShortcutList open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      {/* At the bottom they cover the assistant's Send button or a dialog's buttons in a short window. */}
      <Toaster theme={theme} position="top-center" />
    </TooltipProvider>
  );
}
