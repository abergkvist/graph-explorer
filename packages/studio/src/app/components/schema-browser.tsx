import { useCallback, useEffect, useState } from "react";
import { RotateCw } from "lucide-react";
import type { LabelData, SchemaData } from "@mcp-graph-explorer/core";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  ScrollArea,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@mcp-graph-explorer/ui-core";
import type { Connection } from "../../api.ts";
import { schema } from "../api.ts";
import type { OpenTab } from "../App.tsx";

/** A name as it must be written in Cypher, as core's schema text writes it. */
const written = (name: string) => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) ? name : `\`${name.replaceAll("`", "``")}\``);
const count = (n: number) => n.toLocaleString();
const LIMIT = 25;

type State = { status: "loading" } | { status: "failed"; message: string } | { status: "ready"; labels: LabelData[] };

export function SchemaBrowser({
  connection,
  reloadKey,
  openTab,
  onEdit,
}: {
  connection: Connection;
  /** Changing it reloads the schema (after a write, an edit or Refresh). */
  reloadKey: number;
  openTab: OpenTab;
  onEdit(): void;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    schema(connection.id).then(
      (data: SchemaData) => current && setState({ status: "ready", labels: [...data.labels].sort((a, b) => b.count - a.count) }),
      (error: unknown) => current && setState({ status: "failed", message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      current = false;
    };
  }, [connection.id, reloadKey, attempt]);

  const openLabel = (label: string | null) =>
    openTab({
      connectionId: connection.id,
      title: label ?? "No label",
      draft:
        label === null
          ? `MATCH (n) WHERE size(labels(n)) = 0 RETURN n LIMIT ${LIMIT}`
          : `MATCH (n:${written(label)}) RETURN n LIMIT ${LIMIT}`,
      run: true,
    });
  const openType = (type: string) =>
    openTab({ connectionId: connection.id, title: type, draft: `MATCH p=()-[:${written(type)}]->() RETURN p LIMIT ${LIMIT}`, run: true });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
        <div className="p-2">
          {state.status === "loading" && (
            <div className="grid gap-2 p-1" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          )}
          {state.status === "failed" && (
            <Alert variant="destructive">
              <AlertTitle>Can't reach {connection.name}</AlertTitle>
              <AlertDescription>
                <p className="break-words">{state.message}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="outline" onClick={retry}>
                    Retry
                  </Button>
                  <Button size="sm" variant="ghost" onClick={onEdit}>
                    Edit connection
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
          {state.status === "ready" && state.labels.length === 0 && (
            <Empty className="p-4">
              <EmptyHeader>
                <EmptyTitle>No labels yet</EmptyTitle>
                <EmptyDescription>This database has no nodes.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {state.status === "ready" && state.labels.length > 0 && (
            <SidebarMenu>
              {state.labels.map((label) => (
                <SidebarMenuItem key={label.label ?? ""}>
                  <SidebarMenuButton size="sm" onClick={() => openLabel(label.label)} className="font-medium">
                    <span className="truncate">{label.label ?? "No label"}</span>
                    <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{count(label.count)}</span>
                  </SidebarMenuButton>
                  {label.properties.length > 0 && (
                    <ul className="mb-1 grid gap-0.5 pr-2 pl-5">
                      {label.properties.map((p) => (
                        <li key={p.name} className="flex h-5 items-center gap-2 text-xs">
                          <span className="truncate">{p.name}</span>
                          <span className="ml-auto truncate text-muted-foreground">{p.types.map((t) => t.replaceAll(" NOT NULL", "")).join(" | ")}</span>
                          {p.mark && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="text-muted-foreground" aria-label={p.mark === "unique" ? "Unique" : "Indexed"}>
                                  ◆
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>{p.mark === "unique" ? "Unique" : "Indexed"}</TooltipContent>
                            </Tooltip>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {label.outgoing.map((out) => {
                    const text = `-[:${written(out.type)}]->(${out.to.length ? `:${out.to.map(written).join("|")}` : ""})`;
                    return (
                      <SidebarMenuButton key={out.type} size="sm" className="pl-5 text-xs" onClick={() => openType(out.type)} title={`${text} ×${count(out.count)}`}>
                        <span className="truncate font-mono">{text}</span>
                        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">×{count(out.count)}</span>
                      </SidebarMenuButton>
                    );
                  })}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          )}
        </div>
      </ScrollArea>
      <div className="border-t p-2">
        <Button size="sm" variant="ghost" className="w-full justify-start" onClick={retry} disabled={state.status === "loading"}>
          <RotateCw />
          Refresh
        </Button>
      </div>
    </div>
  );
}
