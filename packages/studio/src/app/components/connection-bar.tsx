import { ChevronsUpDown, Database, Pencil, Plus } from "lucide-react";
import {
  Badge,
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@mcp-graph-explorer/ui-core";
import type { Connection } from "../../api.ts";

export const isWrite = (c: Connection | undefined) => c?.kind === "bolt" && c.accessMode === "write";
export const dialectOf = (c: Connection) => (c.kind === "relate" ? "relatedb" : c.dialect);

/** The palette's "Open tabs" group; Task 9 fills it. */
export type PaletteTab = { id: string; title: string; onSelect(): void };

export function ConnectionBar({
  connections,
  active,
  paletteOpen,
  onPaletteOpenChange,
  tabs = [],
  onChoose,
  onNew,
  onEdit,
}: {
  connections: Connection[];
  active?: Connection;
  paletteOpen: boolean;
  onPaletteOpenChange(open: boolean): void;
  tabs?: PaletteTab[];
  onChoose(connection: Connection): void;
  onNew(): void;
  onEdit(connection: Connection): void;
}) {
  const choose = (action: () => void) => () => {
    onPaletteOpenChange(false);
    action();
  };

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3 text-sm">
      <span className="mr-2 font-semibold">Graph Explorer</span>
      {active && (
        <>
          <Popover open={paletteOpen} onOpenChange={onPaletteOpenChange}>
            <PopoverTrigger asChild>
              <Button id="connection-switcher" variant="outline" size="sm" aria-label={`Connection: ${active.name}`} className="max-w-[28rem]">
                <Database className="text-muted-foreground" />
                <span className="truncate">{active.name}</span>
                <span className="text-xs text-muted-foreground">{dialectOf(active)}</span>
                {isWrite(active) ? <Badge variant="destructive">Write mode</Badge> : <Badge variant="outline">Read-only</Badge>}
                <ChevronsUpDown className="text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-0">
              <Command>
                <CommandInput placeholder="Find a connection or action…" />
                <CommandList>
                  <CommandEmpty>Nothing matches.</CommandEmpty>
                  <CommandGroup heading="Connections">
                    {connections.map((c) => (
                      <CommandItem key={c.id} value={`connection ${c.id} ${c.name}`} onSelect={choose(() => onChoose(c))}>
                        <span className="truncate">{c.name}</span>
                        {isWrite(c) && <Badge variant="destructive">Write</Badge>}
                        <span className="ml-auto text-xs text-muted-foreground">{dialectOf(c)}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  {tabs.length > 0 && (
                    <CommandGroup heading="Open tabs">
                      {tabs.map((t) => (
                        <CommandItem key={t.id} value={`tab ${t.id} ${t.title}`} onSelect={choose(t.onSelect)}>
                          <span className="truncate">{t.title}</span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  )}
                  <CommandGroup heading="Actions">
                    <CommandItem value="action new connection" onSelect={choose(onNew)}>
                      <Plus />
                      New connection…
                    </CommandItem>
                    <CommandItem value={`action edit ${active.name}`} onSelect={choose(() => onEdit(active))}>
                      <Pencil />
                      Edit {active.name}…
                    </CommandItem>
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Edit ${active.name}`} onClick={() => onEdit(active)}>
                <Pencil />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Edit connection</TooltipContent>
          </Tooltip>
        </>
      )}
      {/* Phase 3 opens its assistant panel from here. */}
      <div className="ml-auto" data-slot="top-bar-end" />
    </header>
  );
}
