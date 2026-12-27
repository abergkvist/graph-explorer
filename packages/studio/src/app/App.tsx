import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Database, History, Star } from "lucide-react";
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
  Kbd,
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TooltipProvider,
  useSidebar,
} from "@mcp-graph-explorer/ui-core";
import { toast, Toaster } from "@mcp-graph-explorer/ui-core/toast";
import type { Connection } from "../api.ts";
import { listConnections } from "./api.ts";
import { ConnectionBar, isWrite } from "./components/connection-bar.tsx";
import { ConnectionForm } from "./components/connection-form.tsx";
import { PasswordPrompt } from "./components/password-prompt.tsx";
import { SchemaBrowser } from "./components/schema-browser.tsx";

export type OpenTabOptions = { connectionId: string; draft: string; title?: string; run?: boolean };
export type OpenTab = (options: OpenTabOptions) => void;

type Panel = "schema" | "history" | "saved";
const PANELS: { value: Panel; label: string; icon: typeof Database }[] = [
  { value: "schema", label: "Schema", icon: Database },
  { value: "history", label: "History", icon: History },
  { value: "saved", label: "Saved", icon: Star },
];
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice lasts until reload.
  }
};

/** Follows the system theme, as the studio has no setting of its own. */
function useTheme(): "light" | "dark" {
  const [query] = useState(() => window.matchMedia("(prefers-color-scheme: dark)"));
  const [dark, setDark] = useState(query.matches);
  useEffect(() => {
    const change = (event: MediaQueryListEvent) => setDark(event.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [query]);
  useEffect(() => void document.documentElement.classList.toggle("dark", dark), [dark]);
  return dark ? "dark" : "light";
}

// shadcn keeps the sidebar's state in this cookie; without one, small windows start collapsed.
function sidebarStartsOpen(): boolean {
  const cookie = /(?:^|; )sidebar_state=(true|false)/.exec(document.cookie);
  return cookie ? cookie[1] === "true" : window.innerWidth >= 1280;
}

type FormState = { connection?: Connection } | undefined;

export function App() {
  const theme = useTheme();
  const [connections, setConnections] = useState<Connection[]>();
  const [loadError, setLoadError] = useState<string>();
  const [form, setForm] = useState<FormState>();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [schemaKey, setSchemaKey] = useState(0);
  const [welcomeDismissed, setWelcomeDismissed] = useState(() => stored("studio.welcomeDismissed") === "true");

  // The seam Task 9 replaces with query tabs: the active tab's connection, and the last tab asked for.
  const [activeConnectionId, setActiveConnectionId] = useState<string>();
  const [requestedTab, setRequestedTab] = useState<OpenTabOptions>();
  const openTab: OpenTab = useCallback((options) => {
    setActiveConnectionId(options.connectionId);
    setRequestedTab(options);
  }, []);

  const reload = useCallback(
    () =>
      listConnections().then(
        (list) => {
          setConnections(list);
          setLoadError(undefined);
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

  // A deleted or unknown connection falls back to the first one.
  const active = connections?.find((c) => c.id === activeConnectionId) ?? connections?.[0];

  const dismissWelcome = () => {
    store("studio.welcomeDismissed", "true");
    setWelcomeDismissed(true);
  };

  const saved = (connection: Connection, added: boolean) => {
    setForm(undefined);
    void reload();
    setActiveConnectionId(connection.id);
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

  const formFallback = form?.connection && connections?.find((c) => c.id !== form.connection?.id)?.name;

  return (
    <TooltipProvider>
      {isWrite(active) && <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 bg-destructive" />}
      <SidebarProvider defaultOpen={sidebarStartsOpen()} className="h-svh min-h-0 flex-col">
        <ConnectionBar
          connections={connections ?? []}
          active={active}
          paletteOpen={paletteOpen}
          onPaletteOpenChange={setPaletteOpen}
          onChoose={(c) => setActiveConnectionId(c.id)}
          onNew={() => setForm({})}
          onEdit={(connection) => setForm({ connection })}
        />
        {connections === undefined ? (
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
        ) : !active ? (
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
            />
            <main className="flex min-w-0 flex-1 flex-col">
              {/* Task 9 puts the query tabs, the editor and the results here. */}
              {!welcomeDismissed && (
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
              )}
              {isWrite(active) && <p className="flex h-7 items-center px-3 text-sm text-destructive">Write mode: queries can change and delete data</p>}
              {requestedTab && (
                <section aria-label="Query" className="m-3 mb-0 rounded-md border p-3">
                  <p className="mb-1 text-xs text-muted-foreground">{requestedTab.title}</p>
                  <pre className="font-mono text-[13px] whitespace-pre-wrap">{requestedTab.draft}</pre>
                </section>
              )}
              <section aria-label="Results" className="flex flex-1">
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>Run a query</EmptyTitle>
                    <EmptyDescription>
                      Write Cypher above and press <span className="whitespace-nowrap"><Kbd>{isMac ? "⌘↵" : "Ctrl+Enter"}</Kbd>,</span> or click a label in Schema.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </section>
            </main>
          </div>
        )}
      </SidebarProvider>
      {form && (
        <ConnectionForm connection={form.connection} fallbackName={formFallback || undefined} onClose={() => setForm(undefined)} onSaved={saved} onDeleted={deleted} />
      )}
      <PasswordPrompt connections={connections ?? []} onStored={() => void reload()} />
      <Toaster theme={theme} />
    </TooltipProvider>
  );
}

function StudioSidebar({ schema }: { schema: ReactNode }) {
  const [panel, setPanel] = useState<Panel>(() => {
    const kept = stored("studio.sidebarTab");
    return PANELS.some((p) => p.value === kept) ? (kept as Panel) : "schema";
  });
  const { setOpen } = useSidebar();
  const choose = (value: Panel) => {
    setPanel(value);
    store("studio.sidebarTab", value);
  };

  return (
    <Sidebar collapsible="icon" className="top-11! h-[calc(100svh-2.75rem)]!">
      <SidebarContent className="gap-0">
        {/* Collapsed: a rail of the three panels; a click opens the sidebar on that panel. */}
        <SidebarMenu className="hidden p-2 group-data-[collapsible=icon]:flex">
          {PANELS.map(({ value, label, icon: Icon }) => (
            <SidebarMenuItem key={value}>
              <SidebarMenuButton
                tooltip={label}
                isActive={panel === value}
                onClick={() => {
                  choose(value);
                  setOpen(true);
                }}
              >
                <Icon />
                <span>{label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
        <Tabs value={panel} onValueChange={(v) => choose(v as Panel)} className="flex min-h-0 flex-1 gap-0 group-data-[collapsible=icon]:hidden">
          <TabsList className="m-2 mb-0 w-auto">
            {PANELS.map(({ value, label }) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="schema" className="flex min-h-0 flex-col">
            {schema}
          </TabsContent>
          {/* History and Saved arrive in Task 10. */}
          <TabsContent value="history" />
          <TabsContent value="saved" />
        </Tabs>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
