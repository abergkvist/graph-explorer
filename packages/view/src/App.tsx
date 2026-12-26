import { useEffect, useRef, useState } from "react";
import type { GraphResult } from "@mcp-graph-explorer/normalizer";
import { useHost, type Host } from "./host.ts";
import { Button, Fallback, Message, QueryPanel, ResultView, type Selection, type Theme, type ResultViewState } from "@mcp-graph-explorer/ui-core";
import { modelContext } from "./model.ts";

/** Holds what is shown: Claude's result, or that of the user's latest run. */
function QueryableResult({ result: initial, host, expand, theme }: {
  result: GraphResult;
  theme: Theme;
  expand?: () => void;
  host: Pick<Host, "selectNode" | "shareContext" | "expandNode" | "runQuery" | "resetQuery" | "setCaptions" | "loadNames">;
}) {
  const [{ shown, userRan }, setShown] = useState({ shown: initial, userRan: false });
  const [editing, setEditing] = useState(false);
  // Nothing is sent until the user does something, so reopening an old view stays silent.
  const sharedContext = useRef<string | undefined>(undefined);
  const onViewChange = (state: ResultViewState) => {
    const context = modelContext(state.result, state.selected, userRan, state.captions);
    if (context === sharedContext.current) return;
    sharedContext.current = context;
    host.shareContext(context);
  };
  // Dev only: ?select=<node id> starts with a node selected, for visual checks.
  const [initialSelection] = useState<Selection | undefined>(() => {
    const id = import.meta.env.DEV ? new URLSearchParams(location.search).get("select") : null;
    return id ? { kind: "node", id } : undefined;
  });
  const query = initial.query;
  const reset = () => {
    setShown({ shown: { ...initial }, userRan: false }); // a copy, so that expansions are dropped too
    host.resetQuery();
  };
  return (
    <ResultView
      result={shown}
      theme={theme}
      expandNode={host.expandNode}
      // Claude only knows about nodes; selecting a relationship forgets the earlier node.
      onSelect={(s) => host.selectNode(s?.kind === "node" ? s.id : null)}
      onCaptionsChange={host.setCaptions} // every new answer opens a new view, which gets them from the server
      onViewChange={onViewChange}
      initialSelection={initialSelection}
      actions={
        <>
          {query && (
            <Button variant={editing ? "secondary" : "outline"} size="sm" aria-expanded={editing} onClick={() => setEditing(!editing)}>
              Cypher
            </Button>
          )}
          {expand && <Button variant="outline" size="sm" onClick={expand}>Open in panel</Button>}
        </>
      }
      panel={
        query && (
          <QueryPanel
            original={query}
            hidden={!editing}
            onRun={async (q) => setShown({ shown: await host.runQuery(q), userRan: true })}
            onReset={reset}
            loadNames={host.loadNames}
          />
        )
      }
    />
  );
}

export function App() {
  const { state, frame, openInPanel, selectNode, shareContext, expandNode, runQuery, resetQuery, setCaptions, loadNames } = useHost();
  // On the root element, so that the body, scrollbars and menus follow the theme too.
  useEffect(() => void document.documentElement.classList.toggle("dark", frame.theme === "dark"), [frame.theme]);
  return (
    <main className="relative flex flex-col overflow-hidden bg-background text-foreground" style={{ height: frame.height, padding: frame.padding }}>
      {frame.hostLabel && (
        <span className="pointer-events-none absolute right-2 bottom-1 z-10 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
          {frame.hostLabel}
        </span>
      )}
      {state.kind === "loading" && <Message text="Running query…" />}
      {state.kind === "message" && <Message text={state.text} error={state.error} />}
      {state.kind === "result" && (
        <Fallback>
          <QueryableResult
            result={state.result}
            theme={frame.theme}
            expand={frame.canExpand ? openInPanel : undefined}
            host={{ selectNode, shareContext, expandNode, runQuery, resetQuery, setCaptions, loadNames }}
          />
        </Fallback>
      )}
    </main>
  );
}
