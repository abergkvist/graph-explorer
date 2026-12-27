import { ChevronsUpDown, Database, Keyboard, PanelLeft, Pencil, Plus, Settings, Sparkles } from "lucide-react";
import {
  Badge,
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  Kbd,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "@mcp-graph-explorer/ui-core";
import type { Connection } from "../../api.ts";
import { isMacPlatform, keyLabels } from "../shortcuts.ts";

const keys = keyLabels(isMacPlatform());

export const isWrite = (c: Connection | undefined) => c?.kind === "bolt" && c.accessMode === "write";
export const dialectOf = (c: Connection) => (c.kind === "relate" ? "relatedb" : c.dialect);

/** An entry of the palette's "Open tabs" group. */
export type PaletteTab = { id: string; title: string; connectionName: string; shortcut?: string; onSelect(): void };

export function ConnectionBar({
  connections,
  active,
  paletteOpen,
  onPaletteOpenChange,
  tabs = [],
  onChoose,
  onNew,
  onEdit,
  onShortcuts,
  onAiSettings,
  assistantOpen,
  onAssistant,
  onCloseAutoFocus,
}: {
  connections: Connection[];
  active?: Connection;
  paletteOpen: boolean;
  onPaletteOpenChange(open: boolean): void;
  tabs?: PaletteTab[];
  onChoose(connection: Connection): void;
  onNew(): void;
  onEdit(connection: Connection): void;
  /** Opens the shortcut list. */
  onShortcuts(): void;
  /** Opens the AI settings. */
  onAiSettings(): void;
  assistantOpen: boolean;
  /** Opens or closes the assistant panel. */
  onAssistant(): void;
  /** Where focus goes when the palette closes; the default is its trigger. */
  onCloseAutoFocus?(event: Event): void;
}) {
  const { toggleSidebar } = useSidebar();
  const choose = (action: () => void) => () => {
    onPaletteOpenChange(false);
    action();
  };

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3 text-sm">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Show or hide the sidebar" onClick={toggleSidebar}>
            <PanelLeft />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Show or hide the sidebar <Kbd>{keys.sidebar}</Kbd>
        </TooltipContent>
      </Tooltip>
      <span className="mr-2 font-semibold">Graph Explorer</span>
      {active && (
        <>
          <Popover open={paletteOpen} onOpenChange={onPaletteOpenChange}>
            <Tooltip>
              {/* PopoverTrigger outside, so its data-state (open/closed) wins over the tooltip's. */}
              <PopoverTrigger asChild>
                <TooltipTrigger asChild>
                  <Button id="connection-switcher" variant="outline" size="sm" aria-label={`Connection: ${active.name}`} className="max-w-[28rem]">
                    <Database className="text-muted-foreground" />
                    <span className="truncate">{active.name}</span>
                    <span className="text-xs text-muted-foreground">{dialectOf(active)}</span>
                    {isWrite(active) ? <Badge variant="destructive">Write mode</Badge> : <Badge variant="outline">Read-only</Badge>}
                    <ChevronsUpDown className="text-muted-foreground" />
                  </Button>
                </TooltipTrigger>
              </PopoverTrigger>
              <TooltipContent>
                Switch connection or tab <Kbd>{keys.switchConnection}</Kbd>
              </TooltipContent>
            </Tooltip>
            <PopoverContent align="start" className="w-80 p-0" onCloseAutoFocus={onCloseAutoFocus}>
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
                        <CommandItem key={t.id} value={`tab ${t.id} ${t.title} ${t.connectionName}`} onSelect={choose(t.onSelect)}>
                          <span className="truncate">{t.title}</span>
                          <span className="truncate text-xs text-muted-foreground">{t.connectionName}</span>
                          {t.shortcut && <CommandShortcut>{t.shortcut}</CommandShortcut>}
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
                    <CommandItem value="action assistant" onSelect={choose(onAssistant)}>
                      <Sparkles />
                      Assistant
                      <CommandShortcut>{keys.assistant}</CommandShortcut>
                    </CommandItem>
                    <CommandItem value="action ai settings" onSelect={choose(onAiSettings)}>
                      <Settings />
                      AI settings…
                    </CommandItem>
                    <CommandItem value="action keyboard shortcuts" onSelect={choose(onShortcuts)}>
                      <Keyboard />
                      Keyboard shortcuts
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
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Keyboard shortcuts" className="ml-auto" onClick={onShortcuts}>
            <Keyboard />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Keyboard shortcuts</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant={assistantOpen ? "secondary" : "ghost"} size="sm" aria-pressed={assistantOpen} onClick={onAssistant}>
            <Sparkles />
            Assistant
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Assistant <Kbd>{keys.assistant}</Kbd>
        </TooltipContent>
      </Tooltip>
    </header>
  );
}
