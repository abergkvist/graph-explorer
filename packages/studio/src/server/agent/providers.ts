import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { AiSettings, ModelInfo, ProviderId } from "../../api.ts";
import type { ChatGpt } from "../chatgpt.ts";
import { ApiFailure } from "../http.ts";
import type { Secrets } from "../secrets.ts";
import { chatGptModel } from "./chatgpt-model.ts";

export type ModelFactory = (settings: AiSettings) => Promise<LanguageModel>;
export type KeyedProvider = "anthropic" | "openai";
/** The ones listModels covers; ChatGPT has its own list, see chatgpt-model.ts. */
export type ListedProvider = Exclude<ProviderId, "chatgpt">;
export const isKeyed = (provider: ProviderId): provider is KeyedProvider => provider === "anthropic" || provider === "openai";

export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
export const KEY_ENV: Record<KeyedProvider, string> = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY" };
export const PROVIDER_NAME: Record<KeyedProvider, string> = { anthropic: "Anthropic", openai: "OpenAI" };
export const keyId = (provider: KeyedProvider) => `ai:${provider}`;

/** The stored key first, then the environment. An empty value counts as none. */
export async function findKey(provider: KeyedProvider, secrets: Secrets, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  return (await secrets.get(keyId(provider))) || env[KEY_ENV[provider]] || undefined;
}

const trimSlash = (url: string) => url.replace(/\/+$/, "");

export function createModelFactory(secrets: Secrets, chatgpt: ChatGpt, env: NodeJS.ProcessEnv = process.env): ModelFactory {
  return async (settings) => {
    if (settings.provider === "ollama") {
      const baseURL = `${trimSlash(settings.baseUrl || DEFAULT_OLLAMA_URL)}/v1`;
      return createOpenAICompatible({ name: "ollama", baseURL }).chatModel(settings.model);
    }
    if (settings.provider === "chatgpt") return chatGptModel(chatgpt, settings.model);
    const apiKey = await findKey(settings.provider, secrets, env);
    if (!apiKey) {
      throw new ApiFailure(
        "AI_NOT_CONFIGURED",
        `No ${PROVIDER_NAME[settings.provider]} key is set. Add one in the AI settings or set ${KEY_ENV[settings.provider]}.`,
      );
    }
    return settings.provider === "anthropic" ? createAnthropic({ apiKey })(settings.model) : createOpenAI({ apiKey })(settings.model);
  };
}

const TIMEOUT_MS = 5000;

async function getJson(url: string, init: RequestInit, refused?: string): Promise<any> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error(`Cannot reach ${new URL(url).origin}.`);
  }
  // Never pass the provider's body through: it may echo the key.
  if (refused && (response.status === 401 || response.status === 403)) throw new Error(refused);
  if (!response.ok) throw new Error(`${new URL(url).origin} answered ${response.status}.`);
  return response.json();
}

/** Throws ApiFailure AI_NOT_CONFIGURED when Ollama does not answer, so the chat fails before it streams. */
export async function probeOllama(baseUrl?: string): Promise<void> {
  const base = trimSlash(baseUrl || DEFAULT_OLLAMA_URL);
  try {
    await getJson(`${base}/api/tags`, {});
  } catch {
    throw new ApiFailure("AI_NOT_CONFIGURED", `Ollama is not reachable at ${base}. Start it or change the URL in the AI settings.`);
  }
}

const OPENAI_CHAT = /^(gpt-|o\d|chatgpt-)/;

/** Throws an Error whose text is safe to show: it never contains the key or a provider body. */
export async function listModels(settings: { provider: ListedProvider; baseUrl?: string }, key?: string): Promise<ModelInfo[]> {
  if (settings.provider === "ollama") {
    const base = trimSlash(settings.baseUrl || DEFAULT_OLLAMA_URL);
    const tags = await getJson(`${base}/api/tags`, {});
    const names: string[] = (tags.models ?? []).map((m: { name: string }) => m.name);
    return Promise.all(
      names.map(async (id): Promise<ModelInfo> => {
        try {
          const shown = await getJson(`${base}/api/show`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ model: id }),
          });
          return Array.isArray(shown.capabilities) ? { id, tools: shown.capabilities.includes("tools") } : { id };
        } catch {
          return { id }; // capabilities unknown
        }
      }),
    );
  }

  const name = PROVIDER_NAME[settings.provider];
  if (!key) throw new Error(`No ${name} key is set.`);
  const refused = `The ${name} key was refused.`;
  if (settings.provider === "anthropic") {
    const body = await getJson(
      "https://api.anthropic.com/v1/models?limit=100",
      { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } },
      refused,
    );
    return (body.data ?? []).map((m: { id: string; display_name?: string }) => ({ id: m.id, ...(m.display_name ? { name: m.display_name } : {}) }));
  }
  const body = await getJson("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${key}` } }, refused);
  return (body.data ?? [])
    .map((m: { id: string }) => ({ id: m.id }))
    .filter((m: ModelInfo) => OPENAI_CHAT.test(m.id))
    .sort((a: ModelInfo, b: ModelInfo) => a.id.localeCompare(b.id));
}
