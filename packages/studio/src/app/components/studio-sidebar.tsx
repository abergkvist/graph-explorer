import { useState, type ReactNode } from "react";
import {
  Sidebar,
  SidebarContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@mcp-graph-explorer/ui-core";
import { store, stored } from "../storage.ts";

type Panel = "schema" | "history" | "saved";
const PANELS: { value: Panel; label: string }[] = [
  { value: "schema", label: "Schema" },
  { value: "history", label: "History" },
  { value: "saved", label: "Saved" },
];

// shadcn keeps the sidebar's state in this cookie; without one, small windows start collapsed.
export function sidebarStartsOpen(): boolean {
  const cookie = /(?:^|; )sidebar_state=(true|false)/.exec(document.cookie);
  return cookie ? cookie[1] === "true" : window.innerWidth >= 1280;
}

export function StudioSidebar({ schema, history, saved }: { schema: ReactNode; history: ReactNode; saved: ReactNode }) {
  const [panel, setPanel] = useState<Panel>(() => {
    const kept = stored("studio.sidebarTab");
    return PANELS.some((p) => p.value === kept) ? (kept as Panel) : "schema";
  });
  const choose = (value: Panel) => {
    setPanel(value);
    store("studio.sidebarTab", value);
  };

  return (
    <Sidebar collapsible="offcanvas" className="top-11! h-[calc(100svh-2.75rem)]!">
      <SidebarContent className="gap-0">
        <Tabs value={panel} onValueChange={(v) => choose(v as Panel)} className="flex min-h-0 flex-1 gap-0">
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
          <TabsContent value="history" className="flex min-h-0 flex-col">
            {history}
          </TabsContent>
          <TabsContent value="saved" className="flex min-h-0 flex-col">
            {saved}
          </TabsContent>
        </Tabs>
      </SidebarContent>
    </Sidebar>
  );
}
