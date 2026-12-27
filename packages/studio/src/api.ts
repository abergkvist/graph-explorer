import type { ViewQuery } from "@mcp-graph-explorer/normalizer";

export type AccessMode = "read" | "write";
export type ConnectionSettings =
  | { kind: "bolt"; name: string; uri: string; user: string; database?: string; dialect: string; accessMode: AccessMode }
  | { kind: "relate"; name: string; store: string };
/** `password` says where it is kept, never what it is. */
export type Connection = ConnectionSettings & { id: string; password: "keychain" | "session" | "none" };
export interface HistoryEntry { id: string; connectionId: string; query: ViewQuery; ranAt: string; error?: string }
export interface SavedQuery { id: string; name: string; query: ViewQuery; connectionId?: string }
export type ErrorCode = "FORBIDDEN" | "NOT_FOUND" | "INVALID_ARGUMENT" | "PASSWORD_REQUIRED" | "AUTH_FAILED" | "AI_NOT_CONFIGURED" | "QUERY_FAILED";
export interface ApiError { error: { code: ErrorCode; message: string } }

export type ProviderId = "anthropic" | "openai" | "ollama";
export interface AiSettings { provider: ProviderId; model: string; baseUrl?: string; maxToolCalls: number }
/** Where a key is kept, never what it is. */
export type KeyPlace = "keychain" | "session" | "env" | "none";
export interface AiState { settings?: AiSettings; keys: Record<"anthropic" | "openai", KeyPlace> }
export interface ModelInfo { id: string; name?: string; tools?: boolean }
