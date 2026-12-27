import { CircleAlert } from "lucide-react";
import { CodeBlockView, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from "@mcp-graph-explorer/ui-core/ai";
import { outputError, stepOf, toolName, type ToolPart } from "../chat.ts";

/** Tool output is cut to its first lines: a schema or a result can be long. */
const OUTPUT_LINES = 50;

function cut(text: string): string {
  const lines = text.split("\n");
  return lines.length > OUTPUT_LINES ? `${lines.slice(0, OUTPUT_LINES).join("\n")}\n…` : text;
}

/** One tool call, collapsed: its title, and when opened its query and its output. */
export function ToolStep({ part, ended }: { part: ToolPart; ended: boolean }) {
  const { state, title } = stepOf(part, ended);
  const input = (part.input ?? {}) as { query?: unknown; answer_query?: unknown };
  const query = input.query ?? input.answer_query;
  const error = part.state === "output-error" ? part.errorText : outputError(part.output);
  const plan = toolName(part) === "explain_query" ? (part.output as { plan?: unknown } | undefined)?.plan : undefined;
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={state === "running" ? "running" : state === "failed" ? "error" : undefined}>
          {state === "failed" && (
            <TraceIcon>
              <CircleAlert />
            </TraceIcon>
          )}
          <TraceTitle>{title}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="grid gap-2 text-xs">
        {typeof query === "string" && <CodeBlockView code={query} language="cypher" title="Query" />}
        {error !== undefined ? (
          <p className="break-words whitespace-pre-wrap text-destructive">{error}</p>
        ) : typeof plan === "string" ? (
          <CodeBlockView code={cut(plan)} language="text" title="Plan" />
        ) : (
          part.state === "output-available" && <CodeBlockView code={cut(JSON.stringify(part.output, null, 2))} language="json" title="Output" />
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
