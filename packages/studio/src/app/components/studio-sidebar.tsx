import { useState, type ReactNode } from "react";
import { Database, History, Star } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useSidebar,
} from "@mcp-graph-explorer/ui-core";
import { store, stored } from "../storage.ts";

type Panel = "schema" | "history" | "saved";
const PANELS: { value: Panel; label: string; icon: typeof Database }[] = [
  { value: "schema", label: "Schema", icon: Database },
  { value: "history", label: "History", icon: History },
  { value: "saved", label: "Saved", icon: Star },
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
          <TabsContent value="history" className="flex min-h-0 flex-col">
            {history}
          </TabsContent>
          <TabsContent value="saved" className="flex min-h-0 flex-col">
            {saved}
          </TabsContent>
        </Tabs>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
