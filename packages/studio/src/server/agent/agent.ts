import type { DialectAdapter, QueryRunner } from "@mcp-graph-explorer/core";
import { type Agent, type LanguageModel, type StopCondition, ToolLoopAgent, type ToolSet } from "ai";
import type { ChatContext, ConnectionSettings } from "../../api.ts";
import { instructions } from "./instructions.ts";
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
  const agent = new ToolLoopAgent({
    model: options.model,
    instructions: instructions(options.adapter, options.settings, options.context),
    tools: graphTools(options.runner, options.adapter, options.settings.ontology),
    stopWhen: toolCallCap,
  });
  // capped: whether the run ended because it used up maxToolCalls.
  return { agent, capped: () => capped };
}
