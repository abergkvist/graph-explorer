import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Input, ScrollArea, Skeleton, Tooltip, TooltipContent, TooltipTrigger } from "@mcp-graph-explorer/ui-core";
import { toast } from "@mcp-graph-explorer/ui-core/toast";
import type { Connection, SavedQuery } from "../../api.ts";
import { deleteSavedQuery, savedQueries, saveQuery } from "../api.ts";
import type { OpenTab } from "../App.tsx";

export function SavedPanel({
  connections,
  active,
  reloadKey,
  openTab,
}: {
  connections: Connection[];
  active: Connection;
  /** Changing it reloads the list (after a Save in a tab). */
  reloadKey: number;
  openTab: OpenTab;
}) {
  const [list, setList] = useState<SavedQuery[]>();
  const [failed, setFailed] = useState<string>();
  const [filter, setFilter] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    savedQueries().then(
      (loaded) => {
        if (!current) return;
        setList(loaded);
        setFailed(undefined);
      },
      (error: unknown) => current && setFailed(error instanceof Error ? error.message : String(error)),
    );
    return () => void (current = false);
  }, [reloadKey, version]);

  const { mine, others } = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const matching = (list ?? []).filter((s) => !needle || s.name.toLowerCase().includes(needle) || s.query.answer_query.toLowerCase().includes(needle));
    return { mine: matching.filter((s) => s.connectionId === active.id), others: matching.filter((s) => s.connectionId !== active.id) };
  }, [list, filter, active.id]);

  const nameOf = (saved: SavedQuery) => connections.find((c) => c.id === saved.connectionId)?.name;
  // A query whose connection is gone opens on the active one.
  const open = (saved: SavedQuery) =>
    openTab({ connectionId: connections.some((c) => c.id === saved.connectionId) ? saved.connectionId! : active.id, draft: saved.query.answer_query, title: saved.name });

  const remove = (saved: SavedQuery) =>
    deleteSavedQuery(saved.id).then(
      () => {
        setVersion((n) => n + 1);
        toast(`Deleted “${saved.name}”`, {
          action: {
            label: "Undo",
            onClick: () => void saveQuery({ name: saved.name, query: saved.query, connectionId: saved.connectionId }).then(() => setVersion((n) => n + 1)),
          },
        });
      },
      (error: unknown) => toast.error(error instanceof Error ? error.message : String(error)),
    );

  const row = (saved: SavedQuery, showConnection: boolean) => (
    <li key={saved.id} className="group/saved flex items-center rounded-md hover:bg-sidebar-accent focus-within:bg-sidebar-accent">
      <button
        type="button"
        onClick={() => open(saved)}
        className="flex h-8 min-w-0 flex-1 flex-col justify-center rounded-md px-2 text-left text-xs focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-hidden"
      >
        <span className="truncate font-medium">{saved.name}</span>
        {showConnection && <span className="truncate text-muted-foreground">{nameOf(saved) ?? "Deleted connection"}</span>}
      </button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon" variant="ghost" className="size-6 shrink-0 opacity-0 group-hover/saved:opacity-100 group-focus-within/saved:opacity-100" aria-label={`Delete “${saved.name}”`} onClick={() => void remove(saved)}>
            <X />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Delete</TooltipContent>
      </Tooltip>
    </li>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-2">
        <Input aria-label="Filter saved" placeholder="Filter saved" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8" />
      </div>
      <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
        <div className="px-2 pb-2">
          {failed && <p className="p-2 text-sm text-destructive break-words">{failed}</p>}
          {!failed && !list && (
            <div className="grid gap-2 p-1" aria-busy="true">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          )}
          {list && list.length === 0 && (
            <Empty className="p-4">
              <EmptyHeader>
                <EmptyTitle>No saved queries</EmptyTitle>
                <EmptyDescription>Save a query from its tab to find it here.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {list && list.length > 0 && !mine.length && !others.length && <p className="p-2 text-sm text-muted-foreground">Nothing matches “{filter.trim()}”</p>}
          {mine.length > 0 && <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">{mine.map((s) => row(s, false))}</ul>}
          {others.length > 0 && (
            <>
              <h3 className="px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">Other connections</h3>
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">{others.map((s) => row(s, true))}</ul>
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
