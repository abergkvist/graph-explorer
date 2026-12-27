import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, ListTree } from "lucide-react";
import type { SchemaNames } from "@mcp-graph-explorer/normalizer";
import { toast } from "@mcp-graph-explorer/ui-core/toast";
import {
  Alert,
  AlertDescription,
  Button,
  CodeEditor,
  Input,
  Kbd,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useDefaultLayout,
  type Theme,
} from "@mcp-graph-explorer/ui-core";
import type { Connection } from "../../api.ts";
import { names as loadNames, saveQuery } from "../api.ts";
import type { PickedNode } from "../chat.ts";
import { isMacPlatform, keyLabels } from "../shortcuts.ts";
import { store, stored } from "../storage.ts";
import type { QueryTab as Tab } from "../tabs.ts";
import { isWrite } from "./connection-bar.tsx";
import { Results, type ShownResult } from "./results.tsx";

const keys = keyLabels(isMacPlatform());
const splitStorage = { getItem: stored, setItem: store };

function SaveButton({ tab, connection, onSaved }: { tab: Tab; connection: Connection; onSaved(): void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [failed, setFailed] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    saveQuery({ name: trimmed, query: { answer_query: tab.draft }, connectionId: connection.id }).then(
      () => {
        setOpen(false);
        toast(`Saved “${trimmed}”`);
        onSaved();
      },
      (error: unknown) => setFailed(error instanceof Error ? error.message : String(error)),
    );
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setName(tab.title);
          setFailed(undefined);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" disabled={!tab.draft.trim()}>
          Save
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <form onSubmit={submit} className="grid gap-2">
          <label htmlFor="save-name" className="text-sm font-medium">
            Name
          </label>
          <Input id="save-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus onFocus={(e) => e.currentTarget.select()} />
          {failed && <p className="text-xs text-destructive break-words">{failed}</p>}
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function QueryTab({
  tab,
  connection,
  results,
  busy,
  error,
  theme,
  namesKey,
  focus,
  onFocused,
  onEdit,
  onRun,
  onSaved,
  onCloseResult,
  onSelectionChange,
  onNodeChange,
  onExplain,
  onPlan,
}: {
  tab: Tab;
  connection: Connection;
  results: ShownResult[];
  busy: boolean;
  error?: string;
  theme: Theme;
  /** +1 reads the names for completion again, after a query that may have added some. */
  namesKey: number;
  /** Put focus in the editor, then call `onFocused`. */
  focus: boolean;
  onFocused(): void;
  onEdit(draft: string): void;
  onRun(text: string): void;
  onSaved(): void;
  onCloseResult(id: string): void;
  /** The editor's selection and the graph's selected node, for the assistant's context. */
  onSelectionChange(text: string): void;
  onNodeChange(node: PickedNode | undefined): void;
  /** Asks the assistant why the shown error happened. */
  onExplain(): void;
  /** Asks the assistant to explain the plan of this text; undefined when the dialect shows no plans. */
  onPlan?(text: string): void;
}) {
  const write = isWrite(connection);
  const [names, setNames] = useState<SchemaNames>();
  useEffect(() => {
    let current = true;
    setNames(undefined);
    // A failure shows in the Schema panel; completion just goes without names.
    loadNames(connection.id).then((loaded) => current && setNames(loaded), () => undefined);
    return () => void (current = false);
  }, [connection.id, namesKey]);

  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    editor.current?.querySelector<HTMLElement>(".cm-content")?.focus();
    onFocused();
  }, [focus, onFocused]);

  // What the assistant sees goes with the tab: the next tab starts with no selection.
  const selection = useRef("");
  const report = useRef({ onSelectionChange, onNodeChange });
  report.current = { onSelectionChange, onNodeChange };
  useEffect(
    () => () => {
      report.current.onSelectionChange("");
      report.current.onNodeChange(undefined);
    },
    [],
  );

  const split = useDefaultLayout({ id: "studio.split", storage: splitStorage });

  return (
    <ResizablePanelGroup orientation="vertical" defaultLayout={split.defaultLayout} onLayoutChanged={split.onLayoutChanged}>
      <ResizablePanel id="editor" defaultSize="35" minSize="15">
        <section aria-label="Query" className="flex h-full min-h-0 flex-col gap-2 px-3 pb-2">
          {write ? <p className="flex h-7 shrink-0 items-center text-sm text-destructive">Write mode: queries can change and delete data</p> : <div className="h-1 shrink-0" />}
          <div ref={editor} className="studio-editor min-h-0 flex-1 overflow-auto">
            <CodeEditor
              value={tab.draft}
              onChange={onEdit}
              onRun={() => onRun(tab.draft)}
              onRunSelection={onRun}
              label="Query"
              names={names}
              onSelectionChange={(text) => {
                selection.current = text;
                onSelectionChange(text);
              }}
            />
          </div>
          {error && (
            <Alert variant="destructive" className="max-h-32 shrink-0 overflow-auto py-2">
              <CircleAlert />
              <AlertDescription className="flex items-start gap-2 text-xs">
                <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{error}</span>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button size="xs" variant="outline" className="shrink-0 text-foreground" onClick={onExplain}>
                      Explain
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Ask the assistant why this failed</TooltipContent>
                </Tooltip>
              </AlertDescription>
            </Alert>
          )}
          <div className="flex shrink-0 justify-end gap-2" data-slot="query-actions">
            {onPlan && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="outline" disabled={!tab.draft.trim()} onClick={() => onPlan(selection.current.trim() ? selection.current : tab.draft)}>
                    <ListTree />
                    Plan
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Ask the assistant to explain the plan</TooltipContent>
              </Tooltip>
            )}
            <SaveButton tab={tab} connection={connection} onSaved={onSaved} />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="sm" variant={write ? "destructive" : "default"} disabled={busy || !tab.draft.trim()} onClick={() => onRun(tab.draft)}>
                  {busy ? (
                    <>
                      <Spinner />
                      Running…
                    </>
                  ) : (
                    `Run ${keys.run}`
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Run the draft <Kbd>{keys.run}</Kbd> · the selection <Kbd>{keys.runSelection}</Kbd>
              </TooltipContent>
            </Tooltip>
          </div>
        </section>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="results" defaultSize="65" minSize="30">
        <section aria-label="Results" className="flex h-full min-h-0 flex-col">
          <Results results={results} theme={theme} onClose={onCloseResult} onNodeChange={onNodeChange} />
        </section>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
