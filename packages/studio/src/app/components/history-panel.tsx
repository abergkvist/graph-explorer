import { useEffect, useMemo, useState } from "react";
import { CircleAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Input,
  ScrollArea,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@mcp-graph-explorer/ui-core";
import type { Connection, HistoryEntry } from "../../api.ts";
import { clearHistory, history } from "../api.ts";
import type { OpenTab } from "../App.tsx";

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const firstLine = (text: string) => text.trim().split("\n")[0] ?? "";

export function HistoryPanel({ connection, reloadKey, openTab }: { connection: Connection; reloadKey: number; openTab: OpenTab }) {
  const [entries, setEntries] = useState<HistoryEntry[]>();
  const [failed, setFailed] = useState<string>();
  const [filter, setFilter] = useState("");
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let current = true;
    // The list of the previous connection must not show under the new name.
    history(connection.id).then(
      (list) => {
        if (!current) return;
        setEntries(list);
        setFailed(undefined);
      },
      (error: unknown) => current && setFailed(error instanceof Error ? error.message : String(error)),
    );
    return () => void (current = false);
  }, [connection.id, reloadKey]);
  useEffect(() => setEntries(undefined), [connection.id]);

  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (entries ?? []).filter((e) => !needle || e.query.answer_query.toLowerCase().includes(needle));
  }, [entries, filter]);

  const clear = () =>
    clearHistory(connection.id).then(
      () => setEntries([]),
      (error: unknown) => setFailed(error instanceof Error ? error.message : String(error)),
    );

  const choose = (entry: HistoryEntry, replace: boolean) =>
    openTab({ connectionId: connection.id, draft: entry.query.answer_query, replace });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2 p-2">
        <Input aria-label="Filter history" placeholder="Filter history" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8" />
        <Button size="sm" variant="ghost" disabled={!entries?.length} onClick={() => setConfirming(true)}>
          Clear
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
        <div className="px-2 pb-2">
          {failed && <p className="p-2 text-sm text-destructive break-words">{failed}</p>}
          {!failed && !entries && (
            <div className="grid gap-2 p-1" aria-busy="true">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          )}
          {entries && entries.length === 0 && (
            <Empty className="p-4">
              <EmptyHeader>
                <EmptyTitle>No queries run on {connection.name} yet</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
          {entries && entries.length > 0 && shown.length === 0 && <p className="p-2 text-sm text-muted-foreground">Nothing matches “{filter.trim()}”</p>}
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
            {shown.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={(event) => choose(entry, event.altKey)}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-hidden"
                >
                  <span className="shrink-0 text-muted-foreground tabular-nums">{time(entry.ranAt)}</span>
                  <span className="min-w-0 flex-1 truncate font-mono" title="Click opens a new tab · Alt-click replaces the draft">
                    {firstLine(entry.query.answer_query)}
                  </span>
                  {entry.error !== undefined && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <CircleAlert className="size-3.5 shrink-0 text-destructive" aria-label={`Failed: ${entry.error}`} />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs break-words">{entry.error}</TooltipContent>
                    </Tooltip>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </ScrollArea>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear the history of {connection.name}?</AlertDialogTitle>
            <AlertDialogDescription>This removes {entries?.length ?? 0} {entries?.length === 1 ? "query" : "queries"}.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void clear()}>Clear history</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
