import type { SchemaData } from "@mcp-graph-explorer/core";
import type { GraphResult, SchemaNames, ViewQuery } from "@mcp-graph-explorer/normalizer";
import type { ApiError, Connection, ConnectionSettings, ErrorCode, HistoryEntry, SavedQuery } from "../api.ts";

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

const token = document.querySelector<HTMLMetaElement>('meta[name="studio-token"]')?.content ?? "";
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
  if (!response.ok) {
    const error = (value as ApiError | undefined)?.error;
    // The token changes on every start, so a 403 means the page is from an earlier run.
    if (error?.code === "FORBIDDEN") throw new ApiCallError("FORBIDDEN", "The studio was restarted. Reload the page.");
    throw new ApiCallError(error?.code ?? "QUERY_FAILED", error?.message ?? `${response.status} ${response.statusText}`);
  }
  return value as T;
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
