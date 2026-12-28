import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AiSettings, ConnectionSettings, HistoryEntry, SavedQuery } from "../api.ts";

const HISTORY_LIMIT = 200;

export interface Store {
  connections(): (ConnectionSettings & { id: string })[];
  saveConnection(settings: ConnectionSettings, id?: string): ConnectionSettings & { id: string };
  deleteConnection(id: string): boolean;
  /** Newest first. */
  history(connectionId?: string): HistoryEntry[];
  addHistory(entry: Omit<HistoryEntry, "id">): void;
  /** One connection's runs, or all of them when no id is given (an empty id clears nothing). */
  clearHistory(connectionId?: string): void;
  saved(): SavedQuery[];
  saveQuery(query: Omit<SavedQuery, "id">): SavedQuery;
  deleteQuery(id: string): boolean;
  ai(): AiSettings | undefined;
  saveAi(settings: AiSettings): void;
  chatgpt(): ChatGptRegistration | undefined;
  saveChatGpt(registration: ChatGptRegistration): void;
}

/** What OpenAI knows this studio as. No secrets: it is kept after signing out, so the next sign-in reuses it. */
export interface ChatGptRegistration { hostId: string; clientId?: string; subject?: string }

interface Data {
  version: 1;
  connections: (ConnectionSettings & { id: string })[];
  history: HistoryEntry[]; // oldest first on disk
  saved: SavedQuery[];
  ai?: AiSettings;
  chatgpt?: ChatGptRegistration;
}

export function openStore(dir: string): Store {
  const file = join(dir, "studio.json");
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  let data: Data;
  const firstStart = !existsSync(file);
  if (firstStart) {
    data = { version: 1, connections: [], history: [], saved: [] };
  } else {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<Data>;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
      for (const key of ["connections", "history", "saved"] as const) {
        if (parsed[key] !== undefined && !Array.isArray(parsed[key])) throw new Error(`"${key}" is not an array`);
        for (const item of parsed[key] ?? []) {
          const entry = item as Record<string, unknown> | null;
          const ok = typeof entry === "object" && entry !== null && typeof entry.id === "string" && (key !== "connections" || typeof entry.kind === "string");
          if (!ok) throw new Error(`"${key}" has an invalid entry`);
        }
      }
      if (parsed.ai !== undefined && (typeof parsed.ai !== "object" || parsed.ai === null || Array.isArray(parsed.ai))) {
        throw new Error('"ai" is not an object');
      }
      if (parsed.chatgpt !== undefined && typeof parsed.chatgpt?.hostId !== "string") throw new Error('"chatgpt" has no hostId');
      data = { version: 1, connections: parsed.connections ?? [], history: parsed.history ?? [], saved: parsed.saved ?? [], ai: parsed.ai, chatgpt: parsed.chatgpt };
    } catch (e) {
      // Never overwrite a file we could not read: it may be the user's only copy.
      throw new Error(`Cannot read ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Temp file + rename, so a crash cannot leave half a file.
  const flush = () => {
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  };
  if (firstStart) flush();

  return {
    connections: () => data.connections,
    saveConnection(settings, id) {
      const entry = { ...settings, id: id ?? randomUUID() };
      const at = data.connections.findIndex((c) => c.id === entry.id);
      if (at >= 0) data.connections[at] = entry;
      else data.connections.push(entry);
      flush();
      return entry;
    },
    deleteConnection(id) {
      const before = data.connections.length;
      data.connections = data.connections.filter((c) => c.id !== id);
      if (data.connections.length === before) return false;
      flush();
      return true;
    },
    history: (connectionId) =>
      data.history.filter((h) => !connectionId || h.connectionId === connectionId).reverse(),
    addHistory(entry) {
      data.history.push({ ...entry, id: randomUUID() });
      if (data.history.length > HISTORY_LIMIT) data.history = data.history.slice(-HISTORY_LIMIT);
      flush();
    },
    clearHistory(connectionId) {
      data.history = connectionId !== undefined ? data.history.filter((h) => h.connectionId !== connectionId) : [];
      flush();
    },
    saved: () => data.saved,
    saveQuery(query) {
      const entry = { ...query, id: randomUUID() };
      data.saved.push(entry);
      flush();
      return entry;
    },
    deleteQuery(id) {
      const before = data.saved.length;
      data.saved = data.saved.filter((q) => q.id !== id);
      if (data.saved.length === before) return false;
      flush();
      return true;
    },
    ai: () => data.ai,
    saveAi(settings) {
      data.ai = settings;
      flush();
    },
    chatgpt: () => data.chatgpt,
    saveChatGpt(registration) {
      data.chatgpt = registration;
      flush();
    },
  };
}
