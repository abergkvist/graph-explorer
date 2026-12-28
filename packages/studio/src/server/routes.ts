import {
  applyLimits,
  LIMITS,
  neighborhood,
  readNames,
  runCypher,
  type SchemaData,
} from "@graph-explorer/core";
import { APICallError, createAgentUIStream, createUIMessageStream, pipeUIMessageStreamToResponse } from "ai";
import { z } from "zod";
import type { Connections } from "./connections.ts";
import type { AiState, KeyPlace, ProviderId } from "../api.ts";
import { createGraphAgent } from "./agent/agent.ts";
import { chatGptModels, planError } from "./agent/chatgpt-model.ts";
import { type ModelFactory, findKey, isKeyed, KEY_ENV, keyId, listModels, probeOllama, PROVIDER_NAME, type KeyedProvider } from "./agent/providers.ts";
import type { ChatGpt } from "./chatgpt.ts";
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
    ontology: z.string().min(1).optional(),
  }),
  z.object({ kind: z.literal("relate"), name: z.string().min(1), store: z.string().min(1), ontology: z.string().min(1).optional() }),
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
const anyProvider = z.enum(["anthropic", "openai", "chatgpt", "ollama"]);
const aiBody = z.object({
  settings: z.object({
    provider: anyProvider,
    model: z.string().min(1),
    baseUrl: z.string().min(1).optional(),
    maxToolCalls: z.number().int().min(1).max(50),
  }),
  key: z.string().optional(),
  remember: z.boolean().default(false),
});
const chatBody = z.object({
  connectionId: z.string(),
  context: z
    .object({
      draft: z.string().optional(),
      selection: z.string().optional(),
      node: z.object({ id: z.string(), labels: z.array(z.string()), caption: z.string().optional() }).optional(),
      error: z.string().optional(),
    })
    .optional(),
  messages: z.array(z.unknown()),
});
const CHAT_MAX_BODY = 4 * 1024 * 1024; // chats grow
const CHAT_TIMEOUT_MS = 180_000;
const keyedProvider = z.enum(["anthropic", "openai"]);
const modelsQuery = z.object({ provider: anyProvider, baseUrl: z.string().optional() });
const modelsBody = modelsQuery.extend({ key: z.string().optional() });
const signInBody = z.object({ remember: z.boolean().default(false), newAccount: z.boolean().default(false) });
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
  chatgpt: ChatGpt;
  makeModel: ModelFactory;
  env?: NodeJS.ProcessEnv;
}

export function studioRoutes(connections: Connections, store: Store, ai: AiDeps): (Route | StreamRoute)[] {
  return mapAuthFailures<Route | StreamRoute>([...routeList(connections, store), ...aiRoutes(store, ai), chatRoute(connections, store, ai)]);
}

/** Error text that is safe to stream: the key is masked, and a refused key says only that. */
function safeError(error: unknown, provider: ProviderId, key: string | undefined): string {
  const plan = provider === "chatgpt" ? planError(error) : undefined;
  if (plan) return plan;
  if (key && isKeyed(provider) && APICallError.isInstance(error) && (error.statusCode === 401 || error.statusCode === 403)) {
    return `The ${PROVIDER_NAME[provider]} key was refused.`;
  }
  const text = error instanceof Error ? error.message : String(error);
  return key ? text.replaceAll(key, "***") : text;
}

function chatRoute(connections: Connections, store: Store, { secrets, chatgpt, makeModel, env = process.env }: AiDeps): StreamRoute {
  return {
    method: "POST",
    path: "/api/chat",
    stream: true,
    maxBody: CHAT_MAX_BODY,
    handle: async ({ body, response, signal }) => {
      const { connectionId, context, messages } = chatBody.parse(body);
      // Everything that can fail cleanly does so here, as JSON, before the stream starts.
      const { runner, adapter, settings } = await connections.use(connectionId);
      const ai = store.ai();
      if (!ai) throw new ApiFailure("AI_NOT_CONFIGURED", "Choose a provider and a model in the AI settings.");
      if (ai.provider === "ollama") await probeOllama(ai.baseUrl);
      const model = await makeModel(ai);
      const key = isKeyed(ai.provider) ? await findKey(ai.provider, secrets, env) : ai.provider === "chatgpt" ? await chatgpt.accessToken() : undefined;
      const onError = (error: unknown) => safeError(error, ai.provider, key);

      const { agent, capped } = createGraphAgent({ model, runner, adapter, settings, context, maxToolCalls: ai.maxToolCalls });
      const stream = createUIMessageStream({
        onError,
        execute: async ({ writer }) => {
          const chunks = await createAgentUIStream({
            agent,
            uiMessages: messages,
            abortSignal: signal,
            timeout: { totalMs: CHAT_TIMEOUT_MS },
            onError,
          });
          for await (const chunk of chunks) {
            // The cap note goes in before "finish", so the client keeps it in the same message.
            if (chunk.type === "finish" && capped()) {
              const id = "tool-call-cap";
              writer.write({ type: "text-start", id });
              writer.write({ type: "text-delta", id, delta: `I stopped after ${ai.maxToolCalls} tool calls. Ask again to continue.` });
              writer.write({ type: "text-end", id });
            }
            writer.write(chunk);
          }
        },
      });
      await pipeUIMessageStreamToResponse({ response, stream });
    },
  };
}

function aiRoutes(store: Store, { secrets, chatgpt, env = process.env }: AiDeps): Route[] {
  const place = async (provider: KeyedProvider): Promise<KeyPlace> => {
    const stored = await secrets.where(keyId(provider));
    return stored !== "none" ? stored : env[KEY_ENV[provider]] ? "env" : "none";
  };
  const state = async (): Promise<AiState> => ({
    settings: store.ai(),
    keys: { anthropic: await place("anthropic"), openai: await place("openai") },
    chatgpt: await chatgpt.state(),
  });

  const models = async (provider: ProviderId, baseUrl?: string, candidate?: string) => {
    const key = isKeyed(provider) ? candidate || (await findKey(provider, secrets, env)) : undefined;
    try {
      if (provider === "chatgpt") return { models: await chatGptModels(chatgpt) };
      return { models: await listModels({ provider, baseUrl: baseUrl || undefined }, key) };
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      return { models: [], error: key ? text.replaceAll(key, "***") : text };
    }
  };

  return [
    { method: "GET", path: "/api/ai", handle: state },
    {
      method: "PUT",
      path: "/api/ai",
      handle: async ({ body }) => {
        const { settings, key, remember } = aiBody.parse(body);
        const trimmed = key?.trim(); // a pasted key often carries a newline
        if (trimmed && isKeyed(settings.provider)) await secrets.set(keyId(settings.provider), trimmed, remember);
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
    { method: "POST", path: "/api/ai/chatgpt/sign-in", handle: async ({ body }) => chatgpt.signIn(signInBody.parse(body)) },
    { method: "DELETE", path: "/api/ai/chatgpt", handle: () => chatgpt.signOut() },
    {
      method: "GET",
      path: "/api/ai/models",
      handle: async ({ query }) => {
        const { provider, baseUrl } = modelsQuery.parse({ provider: query.get("provider"), baseUrl: query.get("baseUrl") ?? undefined });
        return models(provider, baseUrl);
      },
    },
    {
      // A key typed in the dialog and not saved yet; it is used for this call only, so it stays out of the URL.
      method: "POST",
      path: "/api/ai/models",
      handle: async ({ body }) => {
        const { provider, baseUrl, key } = modelsBody.parse(body);
        return models(provider, baseUrl, key?.trim());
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
