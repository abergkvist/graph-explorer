import { useEffect, useRef, useState } from "react";
import { CircleAlert } from "lucide-react";
import type { SchemaNames } from "@mcp-graph-explorer/normalizer";
import {
  Alert,
  AlertDescription,
  Button,
  CodeEditor,
  Kbd,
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
import { names as loadNames } from "../api.ts";
import { isMacPlatform, keyLabels } from "../shortcuts.ts";
import { store, stored } from "../storage.ts";
import type { QueryTab as Tab } from "../tabs.ts";
import { isWrite } from "./connection-bar.tsx";
import { Results, type ShownResult } from "./results.tsx";

const keys = keyLabels(isMacPlatform());
const splitStorage = { getItem: stored, setItem: store };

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
  onCloseResult,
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
  onCloseResult(id: string): void;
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

  const split = useDefaultLayout({ id: "studio.split", storage: splitStorage });

  return (
    <ResizablePanelGroup orientation="vertical" defaultLayout={split.defaultLayout} onLayoutChanged={split.onLayoutChanged}>
      <ResizablePanel id="editor" defaultSize="35" minSize="15">
        <section aria-label="Query" className="flex h-full min-h-0 flex-col gap-2 px-3 pb-2">
          {write ? <p className="flex h-7 shrink-0 items-center text-sm text-destructive">Write mode: queries can change and delete data</p> : <div className="h-1 shrink-0" />}
          <div ref={editor} className="studio-editor min-h-0 flex-1 overflow-auto">
            <CodeEditor value={tab.draft} onChange={onEdit} onRun={() => onRun(tab.draft)} onRunSelection={onRun} label="Query" names={names} />
          </div>
          {error && (
            <Alert variant="destructive" className="max-h-32 shrink-0 overflow-auto py-2">
              <CircleAlert />
              <AlertDescription className="text-xs break-words whitespace-pre-wrap">{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex shrink-0 justify-end gap-2" data-slot="query-actions">
            {/* Task 10 puts Save here. */}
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
          <Results results={results} theme={theme} onClose={onCloseResult} />
        </section>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
