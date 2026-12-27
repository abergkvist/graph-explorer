import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import {
  adapterFor,
  createRelateRunner,
  createRunner,
  dialects,
  type DialectAdapter,
  type QueryRunner,
} from "@mcp-graph-explorer/core";
import type { Dialect } from "@mcp-graph-explorer/normalizer";
import type { Connection, ConnectionSettings } from "../api.ts";
import { ApiFailure } from "./http.ts";
import type { Secrets } from "./secrets.ts";
import type { Store } from "./store.ts";

export type MakeRunner = (settings: ConnectionSettings, password: string) => QueryRunner;
type Used = { runner: QueryRunner; adapter: DialectAdapter; settings: ConnectionSettings };

export interface Connections {
  list(): Promise<Connection[]>;
  save(settings: ConnectionSettings, id?: string, password?: { value: string; remember: boolean }): Promise<Connection>;
  remove(id: string): Promise<void>;
  setPassword(id: string, password: string, remember: boolean): Promise<Connection>;
  /** The open runner, made on first use; throws ApiFailure NOT_FOUND or PASSWORD_REQUIRED. */
  use(id: string): Promise<Used>;
  closeAll(): Promise<void>;
}

const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

export const defaultMakeRunner: MakeRunner = (settings, password) =>
  settings.kind === "relate"
    ? createRelateRunner(settings.store)
    : createRunner({
        uri: settings.uri,
        user: settings.user,
        password,
        database: settings.database,
        dialect: settings.dialect as Dialect,
        accessMode: settings.accessMode,
      });

export function createConnections(store: Store, secrets: Secrets, makeRunner: MakeRunner = defaultMakeRunner): Connections {
  // The promise is cached, so two first uses at once share one runner.
  const open = new Map<string, Promise<Used>>();

  async function drop(id: string): Promise<void> {
    const pending = open.get(id);
    open.delete(id);
    if (pending) await pending.then((used) => used.runner.close(), () => {});
  }

  async function describe(settings: ConnectionSettings & { id: string }): Promise<Connection> {
    const password = settings.kind === "bolt" ? await secrets.where(settings.id) : "none";
    return { ...settings, password };
  }

  async function create(id: string, settings: ConnectionSettings): Promise<Used> {
    const password = settings.kind === "bolt" ? await secrets.get(id) : "";
    if (settings.kind === "bolt" && settings.user !== "" && password === undefined) {
      throw new ApiFailure("PASSWORD_REQUIRED", `A password is needed for ${settings.name}.`);
    }
    const adapter = adapterFor(settings.kind === "relate" ? "relatedb" : settings.dialect);
    return { runner: makeRunner(settings, password ?? ""), adapter, settings };
  }

  const find = (id: string) => {
    const found = store.connections().find((c) => c.id === id);
    if (!found) throw new ApiFailure("NOT_FOUND", "This connection does not exist.");
    return found;
  };

  return {
    async list() {
      return Promise.all(store.connections().map(describe));
    },

    async save(settings, id, password) {
      if (settings.kind === "bolt" && !Object.hasOwn(dialects, settings.dialect)) {
        throw new ApiFailure("INVALID_ARGUMENT", `Unknown dialect "${settings.dialect}". Use one of: ${Object.keys(dialects).join(", ")}.`);
      }
      // A relative path would depend on the directory the studio was started from.
      if (settings.ontology !== undefined && !isAbsolute(settings.ontology)) {
        throw new ApiFailure("INVALID_ARGUMENT", "Use an absolute path for the ontology file.");
      }
      if (settings.ontology !== undefined && !isFile(settings.ontology)) {
        throw new ApiFailure("INVALID_ARGUMENT", `No file at ${settings.ontology}.`);
      }
      if (id !== undefined) find(id);
      const saved = store.saveConnection(settings, id);
      await drop(saved.id);
      if (password && settings.kind === "bolt") await secrets.set(saved.id, password.value, password.remember);
      // Again after the slow keychain write: a use() during it may have cached a runner with the old password.
      await drop(saved.id);
      return describe(saved);
    },

    async remove(id) {
      find(id);
      store.deleteConnection(id);
      await drop(id);
      await secrets.delete(id);
      await drop(id);
    },

    async setPassword(id, password, remember) {
      const found = find(id);
      await secrets.set(id, password, remember);
      await drop(id);
      return describe(found);
    },

    use(id) {
      const found = find(id);
      const cached = open.get(id);
      if (cached) return cached;
      const pending = create(id, found);
      open.set(id, pending);
      // A failed attempt is not kept, so the next call tries again.
      pending.catch(() => {
        if (open.get(id) === pending) open.delete(id);
      });
      return pending;
    },

    async closeAll() {
      await Promise.all([...open.keys()].map(drop));
    },
  };
}
