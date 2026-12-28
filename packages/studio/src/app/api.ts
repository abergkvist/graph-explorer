import type { SchemaData } from "@graph-explorer/core";
import type { GraphResult, SchemaNames, ViewQuery } from "@graph-explorer/normalizer";
import type { AiSettings, AiState, ApiError, Connection, ConnectionSettings, ErrorCode, HistoryEntry, ModelInfo, SavedQuery } from "../api.ts";

export class ApiCallError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Asks the user for a connection's password, stores it with `setPassword`, then runs `retry`.
 * Resolves with the retry's result, or rejects when the user cancels.
 */
export type PasswordPrompt = (connectionId: string, retry: () => Promise<unknown>) => Promise<unknown>;

/** Sent as X-Studio-Token with every call. */
export const token = document.querySelector<HTMLMetaElement>('meta[name="studio-token"]')?.content ?? "";
let prompt: PasswordPrompt | undefined;

/** One prompt for the whole app, so no call site handles PASSWORD_REQUIRED itself. */
export function onPasswordRequired(handler: PasswordPrompt | undefined): void {
  prompt = handler;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { "X-Studio-Token": token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const value: unknown = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw failure(response, value as ApiError | undefined);
  return value as T;
}

function failure(response: Response, body: ApiError | undefined): ApiCallError {
  const error = body?.error;
  // The token changes on every start, so a 403 means the page is from an earlier run.
  if (error?.code === "FORBIDDEN") return new ApiCallError("FORBIDDEN", "The studio was restarted. Reload the page.");
  return new ApiCallError(error?.code ?? "QUERY_FAILED", error?.message ?? `${response.status} ${response.statusText}`);
}

/** A call that needs the connection open: a missing password opens the prompt, which retries it. */
async function withConnection<T>(connectionId: string, method: string, path: string, body?: unknown): Promise<T> {
  const call = () => send<T>(method, path, body);
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof ApiCallError) || error.code !== "PASSWORD_REQUIRED" || !prompt) throw error;
    return (await prompt(connectionId, call)) as T;
  }
}

/**
 * The fetch of a connection's chat. A JSON error from before the stream becomes an ApiCallError,
 * and PASSWORD_REQUIRED goes through the prompt, which sends the question again.
 */
/** The panel offers "New chat" instead of Retry for this one: the same chat would be refused again. */
export const CHAT_TOO_LONG = "The chat is too long. Start a new chat.";

export function chatFetch(connectionId: string): typeof fetch {
  return async (input, init) => {
    const call = async () => {
      const response = await fetch(input, init);
      if (response.status === 413) throw new ApiCallError("INVALID_ARGUMENT", CHAT_TOO_LONG);
      if (response.ok || !response.headers.get("content-type")?.includes("application/json")) return response;
      throw failure(response, (await response.json().catch(() => undefined)) as ApiError | undefined);
    };
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof ApiCallError) || error.code !== "PASSWORD_REQUIRED" || !prompt) throw error;
      return (await prompt(connectionId, call)) as Response;
    }
  };
}

const at = (id: string) => `/api/connections/${encodeURIComponent(id)}`;

export const listConnections = () => send<Connection[]>("GET", "/api/connections");
/** `password` undefined keeps the stored one; `remember` only counts with a password. */
export const saveConnection = (settings: ConnectionSettings, options: { id?: string; password?: string; remember?: boolean } = {}) =>
  send<Connection>(options.id ? "PUT" : "POST", options.id ? at(options.id) : "/api/connections", {
    settings,
    password: options.password,
    remember: options.remember ?? false,
  });
export const deleteConnection = (id: string) => send<void>("DELETE", at(id));
export const setPassword = (id: string, password: string, remember: boolean) =>
  send<Connection>("POST", `${at(id)}/password`, { password, remember });

export const names = (id: string) => withConnection<SchemaNames>(id, "GET", `${at(id)}/names`);
export const schema = (id: string) => withConnection<SchemaData>(id, "GET", `${at(id)}/schema`);
export const runQuery = (id: string, query: ViewQuery) => withConnection<GraphResult>(id, "POST", `${at(id)}/query`, { query });
export const expand = (id: string, nodeId: string) => withConnection<GraphResult>(id, "POST", `${at(id)}/expand`, { nodeId });

export const history = (connectionId?: string) =>
  send<HistoryEntry[]>("GET", connectionId ? `/api/history?connectionId=${encodeURIComponent(connectionId)}` : "/api/history");
export const clearHistory = (connectionId: string) => send<void>("DELETE", `/api/history?connectionId=${encodeURIComponent(connectionId)}`);
export const savedQueries = () => send<SavedQuery[]>("GET", "/api/saved");
export const saveQuery = (saved: Omit<SavedQuery, "id">) => send<SavedQuery>("POST", "/api/saved", saved);
export const deleteSavedQuery = (id: string) => send<void>("DELETE", `/api/saved/${encodeURIComponent(id)}`);

export const aiState = () => send<AiState>("GET", "/api/ai");
/** `key` undefined keeps the stored one; `remember` only counts with a key. */
export const saveAi = (settings: AiSettings, options: { key?: string; remember?: boolean } = {}) =>
  send<AiState>("PUT", "/api/ai", { settings, key: options.key, remember: options.remember ?? false });
export const forgetKey = (provider: "anthropic" | "openai") => send<void>("DELETE", `/api/ai/key/${provider}`);
/** Returns OpenAI's page to open; aiState tells when the user is done there. */
export const signInToChatGpt = (options: { remember: boolean; newAccount: boolean }) => send<{ url: string }>("POST", "/api/ai/chatgpt/sign-in", options);
export const signOutOfChatGpt = () => send<{ revoked: boolean }>("DELETE", "/api/ai/chatgpt");
/** A typed key goes in the body of a POST, never in a URL. */
export const listModels = (provider: AiSettings["provider"], baseUrl?: string, key?: string) =>
  key
    ? send<{ models: ModelInfo[]; error?: string }>("POST", "/api/ai/models", { provider, baseUrl, key })
    : send<{ models: ModelInfo[]; error?: string }>("GET", `/api/ai/models?provider=${provider}${baseUrl ? `&baseUrl=${encodeURIComponent(baseUrl)}` : ""}`);
