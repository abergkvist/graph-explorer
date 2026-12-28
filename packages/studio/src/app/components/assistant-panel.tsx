import { useEffect, useRef, useState, type ReactNode } from "react";
import { Chat, useChat, type UIMessage } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart } from "ai/ui";
import { CircleAlert, FileCode, Settings, TriangleAlert, X } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "@graph-explorer/ui-core";
import {
  Bubble,
  BubbleContent,
  CodeBlockView,
  Markdown,
  Message,
  MessageContent,
  MessageCopy,
  MessageFooter,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  PromptInput,
  Suggestions,
  Trace,
} from "@graph-explorer/ui-core/ai";
import { OUTSIDE_SUMMARY, type AiState, type ChatContext, type Connection, type SuggestedQuery } from "../../api.ts";
import type { OpenTab } from "../App.tsx";
import { ApiCallError, CHAT_TOO_LONG, chatFetch, token } from "../api.ts";
import { chips, fallbackQuery, outputError, shortSummary, toolName, withoutChip, type ChipKey, type ToolPart } from "../chat.ts";
import { isWrite } from "./connection-bar.tsx";
import { ManageUsage } from "./chatgpt-account.tsx";
import { ToolStep } from "./tool-step.tsx";

/** A connection's chat. It lives in App, so it keeps streaming while the panel is closed or shows another connection. */
export interface ChatSession {
  connectionId: string;
  chat: Chat<UIMessage>;
  /** User messages whose answer the user stopped. */
  stopped: Set<string>;
  /** The context of the last question, for Retry. */
  lastContext?: ChatContext;
}

export function newSession(connectionId: string): ChatSession {
  const transport = new DefaultChatTransport({
    api: "/api/chat",
    headers: { "X-Studio-Token": token },
    body: () => ({ connectionId }),
    fetch: chatFetch(connectionId),
  });
  return { connectionId, chat: new Chat({ transport }), stopped: new Set() };
}

const busy = (chat: Chat<UIMessage>) => chat.status === "submitted" || chat.status === "streaming";

/** Sends a question with its own context; ignored while an answer is coming. */
export function ask(session: ChatSession, text: string, context: ChatContext): void {
  if (busy(session.chat)) return;
  session.lastContext = context;
  void session.chat.sendMessage({ text }, { body: { context } });
}

export function stopAnswer(session: ChatSession): void {
  const lastUser = session.chat.messages.findLast((m) => m.role === "user");
  if (lastUser) session.stopped.add(lastUser.id);
  session.chat.stop();
}

const SUGGESTIONS = ["What is in this graph?", "Which nodes have the most relationships?", "Explain the query in my editor"];
const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
/** A question on one line: the name of the tabs opened from its answer. */
const tabTitle = (question: UIMessage | undefined) => (question ? textOf(question).replace(/\s+/g, " ").trim().slice(0, 80) : "");

function SuggestedQueryBlock({ suggestion, title, question, connection, replaceable, openTab }: { suggestion: SuggestedQuery; title?: string; question: string; connection: Connection; replaceable: boolean; openTab: OpenTab }) {
  const { query, summary, writes } = suggestion;
  // Shown like a write, but it may only read: the server checks writes first, so this one does not write.
  const outside = writes && summary === OUTSIDE_SUMMARY;
  const open = () => openTab({ connectionId: connection.id, draft: query.answer_query, title: question || "Assistant", run: !writes });
  return (
    <div className="grid gap-2">
      <CodeBlockView code={query.answer_query} language="cypher" title={title ?? (writes && !outside ? "Suggested change" : "Suggested query")} />
      {writes ? (
        <p className="flex gap-1.5 text-xs text-muted-foreground">
          <TriangleAlert className="size-3.5 shrink-0 translate-y-px" />
          <span>
            {outside ? (
              "Not run: this query reaches outside the database. Open it in a tab to run it."
            ) : (
              <>
                Not run: this query changes data. Open it in a tab to run it.
                {!isWrite(connection) && " This connection is read-only, so it will be refused until you allow writes."}
              </>
            )}
          </span>
        </p>
      ) : suggestion.summary && (
        <p className="text-xs whitespace-pre-line text-muted-foreground">{shortSummary(summary)}</p>
      )}
      {query.params && Object.keys(query.params).length > 0 && (
        <p className="text-xs text-muted-foreground">Uses parameters, which tabs do not keep yet. Put the values in the query before you run it.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={open}>
          Open in new tab
        </Button>
        {!writes && replaceable && (
          <Button size="sm" variant="outline" onClick={() => openTab({ connectionId: connection.id, draft: query.answer_query, replace: true })}>
            Replace draft
          </Button>
        )}
      </div>
    </div>
  );
}

/** An answer's parts in order: text as Markdown, tool calls as steps, the suggested query as its own block. */
function Answer({ message, question, streaming, ended, connection, replaceable, openTab }: { message: UIMessage; question: string; streaming: boolean; ended: boolean; connection: Connection; replaceable: boolean; openTab: OpenTab }) {
  const blocks: ReactNode[] = [];
  let steps: ReactNode[] = [];
  const flush = () => {
    if (steps.length) blocks.push(<Trace key={`trace-${blocks.length}`}>{steps}</Trace>);
    steps = [];
  };
  message.parts.forEach((part, index) => {
    if (part.type === "text") {
      flush();
      if (part.text) blocks.push(<Markdown key={index} streaming={streaming}>{part.text}</Markdown>);
    } else if (isToolUIPart(part)) {
      const tool = part as ToolPart;
      if (toolName(tool) === "suggest_query" && tool.state === "output-available" && outputError(tool.output) === undefined) {
        flush();
        blocks.push(<SuggestedQueryBlock key={index} suggestion={tool.output as SuggestedQuery} question={question} connection={connection} replaceable={replaceable} openTab={openTab} />);
      } else steps.push(<ToolStep key={index} part={tool} ended={ended} />);
    }
  });
  flush();
  // Only a finished answer: the query the assistant ran last stands in for a suggestion it did not make.
  const fallback = streaming ? undefined : fallbackQuery(message.parts.filter(isToolUIPart) as ToolPart[]);
  if (fallback) {
    blocks.push(<SuggestedQueryBlock key="fallback" suggestion={{ query: fallback, summary: "", writes: false }} title="Last query the assistant ran" question={question} connection={connection} replaceable={replaceable} openTab={openTab} />);
  }
  return <>{blocks}</>;
}

/** What to show for a failed request: the server's or the stream's message, and which buttons. */
function failure(error: Error): { message: string; settings: boolean; newChat: boolean; usage?: boolean } {
  if (error instanceof ApiCallError) {
    return { message: error.message, settings: error.code === "AI_NOT_CONFIGURED", newChat: error.message === CHAT_TOO_LONG };
  }
  return {
    message: error.message,
    settings: /key was refused|ChatGPT refused|cannot use its plan/.test(error.message),
    newChat: false,
    usage: /ChatGPT usage limit/.test(error.message),
  };
}

export function AssistantPanel({
  session,
  connection,
  ai,
  context,
  draftTitle,
  nodeColor,
  replaceable,
  focusKey,
  openTab,
  onNewChat,
  onClose,
  onOpenSettings,
}: {
  session: ChatSession;
  /** The chat's connection, which is the active tab's. */
  connection: Connection;
  /** From GET /api/ai; undefined while it loads. */
  ai?: AiState;
  /** The default context: the active tab's draft, selection, error and the selected node. */
  context: ChatContext;
  draftTitle: string;
  nodeColor?: string;
  /** Whether the active tab is on the chat's connection, so its draft can be replaced. */
  replaceable: boolean;
  /** Each new value puts focus in the prompt. */
  focusKey: number;
  openTab: OpenTab;
  onNewChat(): void;
  onClose(): void;
  onOpenSettings?(): void;
}) {
  const { messages, status, error } = useChat({ chat: session.chat });
  const streaming = status === "submitted" || status === "streaming";
  const [input, setInput] = useState("");
  // × removes a chip for the next question only.
  const [removed, setRemoved] = useState<Set<ChipKey>>(() => new Set());
  const [shownSession, setShownSession] = useState(session);
  if (shownSession !== session) {
    // Another connection's chat, or a new chat: the chips start over.
    setShownSession(session);
    setRemoved(new Set());
  }
  const asked = (Object.keys(context) as ChipKey[]).reduce((c, key) => (removed.has(key) ? withoutChip(c, key) : c), context);
  const notSetUp = ai !== undefined && !ai.settings;
  const maxToolCalls = ai?.settings?.maxToolCalls ?? 20;

  // Opening the panel in a small window makes room by closing the drawer.
  const { setOpen } = useSidebar();
  useEffect(() => {
    // Not remembered: the auto-close must not become the user's stored choice.
    if (window.innerWidth < 1280) setOpen(false, false);
  }, []);

  const prompt = useRef<HTMLTextAreaElement>(null);
  useEffect(() => prompt.current?.focus(), [focusKey]);

  const send = (text: string) => {
    if (notSetUp) return onOpenSettings?.();
    ask(session, text, asked);
    setInput("");
    setRemoved(new Set());
  };
  const retry = () => void session.chat.regenerate({ body: { context: session.lastContext ?? {} } });

  const last = messages.at(-1);
  const toolCalls = last?.role === "assistant" ? last.parts.filter(isToolUIPart).length : 0;
  // Whenever the model works with nothing new to show: before the first part, after a finished tool call, and while
  // it reasons (reasoning is not shown).
  const tail = last?.role === "assistant" ? last.parts.at(-1) : undefined;
  const thinking =
    streaming &&
    (!tail ||
      tail.type === "step-start" ||
      tail.type === "reasoning" ||
      (tail.type === "text" && !tail.text) ||
      (isToolUIPart(tail) && (tail.state === "output-available" || tail.state === "output-error")));
  const shownError = error && failure(error);

  return (
    <aside aria-label="Assistant" className="flex h-full min-h-0 flex-col border-l">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b pr-1 pl-3 text-sm">
        <span className="min-w-0 flex-1 truncate font-medium">
          Assistant{ai?.settings && <span className="font-normal text-muted-foreground"> · {ai.settings.model}</span>}
        </span>
        <Button size="sm" variant="ghost" onClick={onNewChat}>
          New chat
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="AI settings" onClick={onOpenSettings}>
              <Settings />
            </Button>
          </TooltipTrigger>
          <TooltipContent>AI settings</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Close the assistant" onClick={onClose}>
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Close the assistant</TooltipContent>
        </Tooltip>
      </div>
      {isWrite(connection) && <p className="shrink-0 border-b px-3 py-1.5 text-xs text-muted-foreground">The assistant only reads. It suggests changes; you run them.</p>}

      <div className="min-h-0 flex-1">
        {notSetUp ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Set up the assistant</EmptyTitle>
              <EmptyDescription>Use your ChatGPT plan, an API key for Claude or OpenAI, or a local Ollama model.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={onOpenSettings}>
                AI settings
              </Button>
            </EmptyContent>
          </Empty>
        ) : !messages.length ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Ask about {connection.name}</EmptyTitle>
              <EmptyDescription>The assistant reads the schema and runs read-only queries. It hands you the query it used.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <MessageScrollerProvider defaultScrollPosition="end">
            <MessageScroller>
              <MessageScrollerViewport aria-label="Chat">
                <MessageScrollerContent className="gap-4 p-3">
                  {messages.map((message, index) => {
                    const next = messages[index + 1];
                    const turnEnd = !next || next.role === "user";
                    const isLast = index === messages.length - 1;
                    const turnUser = messages.slice(0, index + 1).findLast((m) => m.role === "user");
                    const stopped = turnEnd && turnUser !== undefined && session.stopped.has(turnUser.id) && !(isLast && streaming);
                    return (
                      <MessageScrollerItem key={message.id} messageId={message.id} scrollAnchor={message.role === "user"}>
                        {message.role === "user" ? (
                          <Message align="end">
                            <MessageContent>
                              <Bubble align="end" variant="muted">
                                <BubbleContent className="whitespace-pre-wrap">{textOf(message)}</BubbleContent>
                              </Bubble>
                            </MessageContent>
                          </Message>
                        ) : (
                          <Message>
                            <MessageContent>
                              <Answer
                                message={message}
                                question={tabTitle(turnUser)}
                                streaming={isLast && streaming}
                                ended={!(isLast && streaming)}
                                connection={connection}
                                replaceable={replaceable}
                                openTab={openTab}
                              />
                              {stopped && <p className="text-xs text-muted-foreground">Stopped.</p>}
                            </MessageContent>
                            {!(isLast && streaming) && textOf(message) && (
                              <MessageFooter className="absolute -bottom-7 px-0 opacity-0 group-hover/message:opacity-100 focus-within:opacity-100">
                                <MessageCopy text={textOf(message)} />
                              </MessageFooter>
                            )}
                          </Message>
                        )}
                        {/* Stopped before the answer started: the turn ends with the question. */}
                        {message.role === "user" && stopped && <p className="mt-2 text-xs text-muted-foreground">Stopped.</p>}
                      </MessageScrollerItem>
                    );
                  })}
                  {thinking && <span className="shimmer text-sm text-muted-foreground">Thinking…</span>}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}
      </div>

      <div className="grid shrink-0 gap-2 p-3 pt-2">
        {shownError && (
          <Alert variant="destructive" className="py-2">
            <CircleAlert />
            <AlertDescription className="text-xs">
              <p className="break-words whitespace-pre-wrap">{shownError.message}</p>
              <div className="mt-1 flex gap-2">
                {/* After a restart only a reload helps. */}
                {shownError.newChat ? (
                  <Button size="xs" variant="outline" className="text-foreground" onClick={onNewChat}>
                    New chat
                  </Button>
                ) : (
                  !(error instanceof ApiCallError && error.code === "FORBIDDEN") && (
                    <Button size="xs" variant="outline" className="text-foreground" onClick={retry}>
                      Retry
                    </Button>
                  )
                )}
                {shownError.usage && <ManageUsage />}
                {shownError.settings && (
                  <Button size="xs" variant="outline" className="text-foreground" onClick={onOpenSettings}>
                    AI settings
                  </Button>
                )}
              </div>
            </AlertDescription>
          </Alert>
        )}
        {!notSetUp && !messages.length && <Suggestions items={SUGGESTIONS} onPick={send} />}
        <ChipRow context={asked} draftTitle={draftTitle} nodeColor={nodeColor} onRemove={(key) => setRemoved((now) => new Set(now).add(key))} />
        <PromptInput
          value={input}
          onValueChange={setInput}
          onSubmit={send}
          onStop={() => stopAnswer(session)}
          streaming={streaming}
          placeholder="Ask about this graph…"
          textareaRef={prompt}
          footer={(streaming || toolCalls > 0) && `${toolCalls} of ${maxToolCalls} tool calls`}
        />
        {ai?.settings?.provider === "chatgpt" && ai.chatgpt.place !== "none" && (
          <p className="text-xs text-muted-foreground">
            Using ChatGPT plan · <ManageUsage />
          </p>
        )}
      </div>
    </aside>
  );
}

function ChipRow({ context, draftTitle, nodeColor, onRemove }: { context: ChatContext; draftTitle: string; nodeColor?: string; onRemove(key: ChipKey): void }) {
  const list = chips(context, draftTitle);
  if (!list.length) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5">
      {list.map(({ key, label }) => (
        <Badge key={key} variant="outline" className="max-w-full gap-1 pr-0.5">
          {key === "draft" && <FileCode />}
          {key === "error" && <CircleAlert />}
          {key === "node" && <span aria-hidden className="size-2 shrink-0 rounded-full bg-muted-foreground" style={nodeColor ? { backgroundColor: nodeColor } : undefined} />}
          <span className="truncate">{label}</span>
          <button type="button" aria-label={`Remove ${label} from the context`} className="rounded-sm p-0.5 hover:bg-muted" onClick={() => onRemove(key)}>
            <X className="size-3" />
          </button>
        </Badge>
      ))}
    </div>
  );
}
