import {
  applyLimits,
  LIMITS,
  neighborhood,
  readNames,
  runCypher,
  type SchemaData,
} from "@mcp-graph-explorer/core";
import { z } from "zod";
import type { Connections } from "./connections.ts";
import type { AiState, KeyPlace } from "../api.ts";
import { type ModelFactory, findKey, KEY_ENV, keyId, listModels, type KeyedProvider } from "./agent/providers.ts";
import { ApiFailure, type Route, type StreamRoute } from "./http.ts";
import type { Secrets } from "./secrets.ts";
import type { Store } from "./store.ts";

// A password in the URI would end up in studio.json, the connection list and error text.
function noUserinfo(uri: string): boolean {
  try {
    const url = new URL(uri);
    return url.username === "" && url.password === "";
  } catch {
    return true; // left to the driver
  }
}

const settingsSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("bolt"),
    name: z.string().min(1),
    uri: z.string().min(1).refine(noUserinfo, "Put the user and password in their own fields."),
    user: z.string(),
    database: z.string().min(1).optional(),
    dialect: z.string(),
    accessMode: z.enum(["read", "write"]).default("read"),
  }),
  z.object({ kind: z.literal("relate"), name: z.string().min(1), store: z.string().min(1) }),
]);
const saveBody = z.object({ settings: settingsSchema, password: z.string().optional(), remember: z.boolean().default(false) });
const passwordBody = z.object({ password: z.string(), remember: z.boolean().default(false) });
const viewQuery = z.object({
  answer_query: z.string(),
  context_query: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  connect: z.union([z.literal("auto"), z.boolean()]).optional(),
});
const queryBody = z.object({ query: viewQuery });
const aiBody = z.object({
  settings: z.object({
    provider: z.enum(["anthropic", "openai", "ollama"]),
    model: z.string().min(1),
    baseUrl: z.string().min(1).optional(),
    maxToolCalls: z.number().int().min(1).max(50),
  }),
  key: z.string().optional(),
  remember: z.boolean().default(false),
});
const keyedProvider = z.enum(["anthropic", "openai"]);
const modelsQuery = z.object({ provider: z.enum(["anthropic", "openai", "ollama"]), baseUrl: z.string().optional() });
const expandBody = z.object({ nodeId: z.string() });
const savedBody = z.object({ name: z.string().min(1), query: viewQuery, connectionId: z.string().optional() });

// Bolt servers refuse a login with a Neo.ClientError.Security.* code; the page tells that from a failed query.
function refusedLogin(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.startsWith("Neo.ClientError.Security.");
}

function mapAuthFailures<R extends Route | StreamRoute>(routes: R[]): R[] {
  return routes.map((route) => ({
    ...route,
    handle: async (request: never) => {
      try {
        return await (route.handle as (request: never) => Promise<unknown>)(request);
      } catch (error) {
        if (refusedLogin(error)) throw new ApiFailure("AUTH_FAILED", "The database refused the user name or password.");
        throw error;
      }
    },
  })) as R[];
}

export interface AiDeps {
  secrets: Secrets;
  makeModel: ModelFactory;
  env?: NodeJS.ProcessEnv;
}

export function studioRoutes(connections: Connections, store: Store, ai: AiDeps): Route[] {
  return mapAuthFailures([...routeList(connections, store), ...aiRoutes(store, ai)]);
}

function aiRoutes(store: Store, { secrets, env = process.env }: AiDeps): Route[] {
  const place = async (provider: KeyedProvider): Promise<KeyPlace> => {
    const stored = await secrets.where(keyId(provider));
    return stored !== "none" ? stored : env[KEY_ENV[provider]] ? "env" : "none";
  };
  const state = async (): Promise<AiState> => ({
    settings: store.ai(),
    keys: { anthropic: await place("anthropic"), openai: await place("openai") },
  });

  return [
    { method: "GET", path: "/api/ai", handle: state },
    {
      method: "PUT",
      path: "/api/ai",
      handle: async ({ body }) => {
        const { settings, key, remember } = aiBody.parse(body);
        if (key && settings.provider !== "ollama") await secrets.set(keyId(settings.provider), key, remember);
        store.saveAi(settings);
        return state();
      },
    },
    {
      method: "DELETE",
      path: "/api/ai/key/:provider",
      handle: async ({ params }) => {
        await secrets.delete(keyId(keyedProvider.parse(params.provider)));
      },
    },
    {
      method: "GET",
      path: "/api/ai/models",
      handle: async ({ query }) => {
        const { provider, baseUrl } = modelsQuery.parse({ provider: query.get("provider"), baseUrl: query.get("baseUrl") ?? undefined });
        const key = provider === "ollama" ? undefined : await findKey(provider, secrets, env);
        try {
          return { models: await listModels({ provider, baseUrl: baseUrl || undefined }, key) };
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          return { models: [], error: key ? text.replaceAll(key, "***") : text };
        }
      },
    },
  ];
}

function routeList(connections: Connections, store: Store): Route[] {
  const withPassword = (body: z.infer<typeof saveBody>) =>
    body.password === undefined ? undefined : { value: body.password, remember: body.remember };

  return [
    { method: "GET", path: "/api/connections", handle: () => connections.list() },
    {
      method: "POST",
      path: "/api/connections",
      handle: async ({ body }) => {
        const parsed = saveBody.parse(body);
        return connections.save(parsed.settings, undefined, withPassword(parsed));
      },
    },
    {
      method: "PUT",
      path: "/api/connections/:id",
      handle: async ({ params, body }) => {
        const parsed = saveBody.parse(body);
        return connections.save(parsed.settings, params.id, withPassword(parsed));
      },
    },
    {
      method: "DELETE",
      path: "/api/connections/:id",
      handle: async ({ params }) => {
        await connections.remove(params.id);
      },
    },
    {
      method: "POST",
      path: "/api/connections/:id/password",
      handle: async ({ params, body }) => {
        const { password, remember } = passwordBody.parse(body);
        return connections.setPassword(params.id, password, remember);
      },
    },
    {
      method: "GET",
      path: "/api/connections/:id/names",
      handle: async ({ params }) => {
        const { runner, adapter } = await connections.use(params.id);
        return readNames(runner, adapter);
      },
    },
    {
      method: "GET",
      path: "/api/connections/:id/schema",
      handle: async ({ params }): Promise<SchemaData> => {
        const { runner, adapter } = await connections.use(params.id);
        await runner.run("RETURN 1"); // an unreachable database fails here, once
        return adapter.readSchema(runner);
      },
    },
    {
      method: "POST",
      path: "/api/connections/:id/query",
      handle: async ({ params, body }) => {
        const { query } = queryBody.parse(body);
        const { runner, adapter, settings } = await connections.use(params.id);
        const entry = { connectionId: params.id, query, ranAt: new Date().toISOString() };
        try {
          const result = await runCypher(runner, adapter, query, { write: settings.kind === "bolt" && settings.accessMode === "write" });
          store.addHistory(entry);
          return result;
        } catch (error) {
          store.addHistory({ ...entry, error: error instanceof Error ? error.message : String(error) });
          throw error;
        }
      },
    },
    {
      method: "POST",
      path: "/api/connections/:id/expand",
      handle: async ({ params, body }) => {
        const { nodeId } = expandBody.parse(body);
        const { runner, adapter } = await connections.use(params.id);
        const found = await neighborhood(runner, adapter, nodeId, LIMITS.maxExpandEdges);
        if (!found) throw new ApiFailure("NOT_FOUND", "This node no longer exists in the database.");
        return applyLimits(found);
      },
    },
    { method: "GET", path: "/api/history", handle: async ({ query }) => store.history(query.get("connectionId") ?? undefined) },
    {
      method: "DELETE",
      path: "/api/history",
      handle: async ({ query }) => {
        store.clearHistory(query.get("connectionId") ?? undefined);
      },
    },
    { method: "GET", path: "/api/saved", handle: async () => store.saved() },
    { method: "POST", path: "/api/saved", handle: async ({ body }) => store.saveQuery(savedBody.parse(body)) },
    {
      method: "DELETE",
      path: "/api/saved/:id",
      handle: async ({ params }) => {
        if (!store.deleteQuery(params.id)) throw new ApiFailure("NOT_FOUND", "This saved query does not exist.");
      },
    },
  ];
}
