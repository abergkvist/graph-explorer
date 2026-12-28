import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, wrapLanguageModel, type LanguageModel } from "ai";
import type { ModelInfo } from "../../api.ts";
import type { ChatGpt } from "../chatgpt.ts";

// Explicit, so OPENAI_BASE_URL cannot send a ChatGPT token anywhere else.
const BASE_URL = "https://api.openai.com/v1";
const NAMESPACE = { name: "graph", description: "Read the user's graph database and suggest queries." };
type Auth = Pick<ChatGpt, "accessToken" | "expire">;

/** What to tell the user about a refused request; undefined when it is not one that ChatGPT plan use explains. */
export function planError(error: unknown): string | undefined {
  // Before the stream the code is in the response body, during it in the error event itself.
  const isCall = APICallError.isInstance(error);
  const text = isCall ? (error.responseBody ?? "") : error instanceof Error ? error.message : (JSON.stringify(error) ?? "");
  if (text.includes("subscription_sharing_usage_limit_exceeded")) return "You have reached a ChatGPT usage limit, for your plan or for this app. See Manage usage.";
  if (text.includes("subscription_sharing_user_not_eligible")) return "This ChatGPT account cannot use its plan here. Use another account or an API key.";
  if (/subscription_sharing_(usage|user)_unavailable/.test(text)) return "ChatGPT cannot check your plan right now. Try again later.";
  if (isCall && error.statusCode === 401) return "ChatGPT refused the sign-in. Try again, or sign in again under AI settings.";
  return undefined;
}

/** The Responses API paid by the user's ChatGPT plan: https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations */
export async function chatGptModel(auth: Auth, model: string, fetch?: typeof globalThis.fetch): Promise<LanguageModel> {
  const apiKey = await auth.accessToken();
  return wrapLanguageModel({
    model: createOpenAI({ apiKey, baseURL: BASE_URL, fetch })(model),
    middleware: {
      specificationVersion: "v4",
      transformParams: async ({ params }) => ({
        ...params,
        providerOptions: { ...params.providerOptions, openai: { ...params.providerOptions?.openai, store: false, systemMessageMode: "developer" } },
        tools: params.tools?.map((tool) =>
          tool.type === "function" ? { ...tool, providerOptions: { ...tool.providerOptions, openai: { ...tool.providerOptions?.openai, namespace: NAMESPACE } } } : tool,
        ),
      }),
      wrapStream: async ({ doStream }) => {
        try {
          return await doStream();
        } catch (error) {
          if (APICallError.isInstance(error) && error.statusCode === 401) auth.expire();
          const message = planError(error);
          // A plain Error is not retried: asking again at once gives the same answer.
          throw message ? new Error(message) : error;
        }
      },
    },
  });
}

/** Throws an Error whose text is safe to show. The list differs from the API's: `models` with a slug. */
export async function chatGptModels(auth: Auth, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<ModelInfo[]> {
  const token = await auth.accessToken();
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/models`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new Error("Cannot reach https://api.openai.com.");
  }
  if (response.status === 401) auth.expire();
  if (!response.ok) throw new Error(`ChatGPT did not list its models (${response.status}).`);
  const body = (await response.json()) as { models?: { slug: string; display_name?: string; visibility?: string }[] };
  return (body.models ?? []).filter((m) => m.visibility === "list").map((m) => ({ id: m.slug, ...(m.display_name ? { name: m.display_name } : {}) }));
}
