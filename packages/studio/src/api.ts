import type { ViewQuery } from "@graph-explorer/normalizer";

export type AccessMode = "read" | "write";
export type ConnectionSettings =
  | { kind: "bolt"; name: string; uri: string; user: string; database?: string; dialect: string; accessMode: AccessMode; ontology?: string }
  | { kind: "relate"; name: string; store: string; ontology?: string };
/** `password` says where it is kept, never what it is. */
export type Connection = ConnectionSettings & { id: string; password: "keychain" | "session" | "none" };
export interface HistoryEntry { id: string; connectionId: string; query: ViewQuery; ranAt: string; error?: string }
export interface SavedQuery { id: string; name: string; query: ViewQuery; connectionId?: string }
export type ErrorCode = "FORBIDDEN" | "NOT_FOUND" | "INVALID_ARGUMENT" | "PASSWORD_REQUIRED" | "AUTH_FAILED" | "AI_NOT_CONFIGURED" | "QUERY_FAILED";
export interface ApiError { error: { code: ErrorCode; message: string } }

export type ProviderId = "anthropic" | "openai" | "chatgpt" | "ollama";
export interface AiSettings { provider: ProviderId; model: string; baseUrl?: string; maxToolCalls: number }
/** Where a key is kept, never what it is. */
export type KeyPlace = "keychain" | "session" | "env" | "none";
export interface AiState { settings?: AiSettings; keys: Record<"anthropic" | "openai", KeyPlace>; chatgpt: ChatGptState }
/** The sign-in with a ChatGPT account. `known`: the account has signed in here before. `pending`: waiting for the browser. */
export interface ChatGptState { place: "keychain" | "session" | "none"; email?: string; known: boolean; pending: boolean; error?: string }
export interface ModelInfo { id: string; name?: string; tools?: boolean }

/** What the user is looking at, sent with each question. */
export interface ChatContext {
  draft?: string; // the active tab's editor text
  selection?: string; // text selected in the editor
  node?: { id: string; labels: string[]; caption?: string }; // node selected in the graph
  error?: string; // the active tab's last query error
}
export interface ChatBody { connectionId: string; context?: ChatContext; messages: unknown[] } // UIMessage[]
/** The output of the suggest_query tool, which the app renders as a query the user can open. */
export interface SuggestedQuery { query: ViewQuery; summary: string; writes: boolean }
/** The summary of a suggestion the assistant did not run because it reads files or URLs; it has `writes: true`. */
export const OUTSIDE_SUMMARY = "Not run: this query reaches outside the database. The user can run it from a tab.";
