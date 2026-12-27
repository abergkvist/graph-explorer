import { guardOutside, type DialectAdapter, type QueryRunner } from "@mcp-graph-explorer/core";
import { type Agent, type LanguageModel, type ModelMessage, pruneMessages, type StopCondition, ToolLoopAgent, type ToolSet } from "ai";
import type { ChatContext, ConnectionSettings } from "../../api.ts";
import { contextText, instructions } from "./instructions.ts";
import { graphTools } from "./tools.ts";

/** The runner and adapter reach the tools by closure: the agent lives for one question. */
export function createGraphAgent(options: {
  model: LanguageModel;
  runner: QueryRunner;
  adapter: DialectAdapter;
  settings: ConnectionSettings;
  context?: ChatContext;
  maxToolCalls: number;
}): { agent: Agent<never, ToolSet>; capped(): boolean } {
  let capped = false;
  // Counts tool calls, not steps: one step may hold several.
  const toolCallCap: StopCondition<ToolSet> = ({ steps }) => {
    capped = steps.reduce((sum, step) => sum + step.toolCalls.length, 0) >= options.maxToolCalls;
    return capped;
  };
  const context = contextText(options.context);
  const agent = new ToolLoopAgent({
    model: options.model,
    instructions: instructions(options.adapter, options.settings),
    // Only the assistant refuses LOAD CSV and apoc.load: injected text could make it fetch or send data.
    tools: graphTools(guardOutside(options.runner), options.adapter, options.settings.ontology),
    stopWhen: toolCallCap,
    // Step 0 holds only the chat so far; what it returns is the base for later steps.
    prepareStep: ({ stepNumber, messages }) => (stepNumber === 0 ? { messages: firstStep(messages, context) } : undefined),
  });
  // capped: whether the run ended because it used up maxToolCalls.
  return { agent, capped: () => capped };
}

/**
 * Earlier turns lose their tool calls and outputs, which chats grow by, and their thinking: Anthropic
 * refuses a thinking block whose preceding content changed. The question gets the context.
 */
function firstStep(messages: ModelMessage[], context: string | undefined): ModelMessage[] {
  const pruned = pruneMessages({ messages, reasoning: "before-last-message", toolCalls: "all", emptyMessages: "remove" });
  const last = pruned.at(-1);
  if (!context || last?.role !== "user") return pruned;
  const content = typeof last.content === "string" ? [{ type: "text" as const, text: last.content }] : last.content;
  return [...pruned.slice(0, -1), { ...last, content: [...content, { type: "text", text: context }] }];
}
