import { createSign, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { streamText, tool } from "ai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { chatGptModel, chatGptModels } from "../src/server/agent/chatgpt-model.ts";
import { createChatGpt, type ChatGpt } from "../src/server/chatgpt.ts";
import { createSecrets, type Secrets } from "../src/server/secrets.ts";
import { openStore, type Store } from "../src/server/store.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ALL_SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function idToken(claims: object): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const head = `${part({ alg: "RS256", kid: "k1" })}.${part(claims)}`;
  return `${head}.${createSign("RSA-SHA256").update(head).sign(privateKey).toString("base64url")}`;
}

/** Plays OpenAI's account server. A test changes the fields to make it misbehave. */
function fakeOpenAi() {
  const fake = {
    scope: ALL_SCOPES,
    subject: "user-1",
    nonce: undefined as string | undefined, // overrides the one from the authorize URL
    asked: "", // the nonce from the authorize URL
    issued: 0,
    calls: [] as { path: string; body: Record<string, string> }[],
    refresh: undefined as (() => Promise<Response>) | undefined,
    of: (path: string) => fake.calls.filter((c) => c.path === path).map((c) => c.body),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const body = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
      if (path === "/.well-known/jwks.json") return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }] });
      fake.calls.push({ path: path.replace("/api/accounts/oauth", ""), body });
      if (path.endsWith("/revoke")) return new Response(null, { status: 200 });
      if (body.grant_type === "refresh_token" && fake.refresh) return fake.refresh();
      return fake.tokens(body.client_id!);
    }) as typeof fetch,
    tokens: (clientId: string) => {
      const n = ++fake.issued;
      const id_token = idToken({
        iss: "https://auth.openai.com", aud: clientId, sub: fake.subject, email: "me@example.com",
        nonce: fake.nonce ?? fake.asked, exp: Date.now() / 1000 + 3600,
      });
      return json({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, id_token, expires_in: 3600, scope: fake.scope });
    },
  };
  return fake;
}

let dir: string;
let store: Store;
let secrets: Secrets;
let openai: ReturnType<typeof fakeOpenAi>;
let chatgpt: ChatGpt;

const create = () => createChatGpt({ store, secrets, fetch: openai.fetch });
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "studio-chatgpt-"));
  store = openStore(dir);
  secrets = createSecrets(() => Promise.reject(new Error("none")));
  openai = fakeOpenAi();
  chatgpt = create();
});
afterEach(() => {
  chatgpt.close();
  rmSync(dir, { recursive: true, force: true });
});

/** The browser's part: comes back to the studio's callback with a code. */
async function approve(url: string, extra: Record<string, string> = {}): Promise<Response> {
  const asked = new URL(url).searchParams;
  openai.asked = asked.get("nonce")!;
  const dynamic = asked.get("client_id") === "dynamic_agent_client";
  const query = new URLSearchParams({ code: "code-1", state: asked.get("state")!, ...(dynamic ? { client_id: "oaiapp_1" } : {}), ...extra });
  return fetch(`${asked.get("redirect_uri")}?${query}`);
}
const signIn = async (options: { newAccount?: boolean } = {}) => approve((await chatgpt.signIn({ remember: false, ...options })).url);

describe("signing in", () => {
  it("registers the studio and keeps the tokens out of studio.json", async () => {
    const { url } = await chatgpt.signIn({ remember: false });
    const asked = Object.fromEntries(new URL(url).searchParams);
    expect(asked).toMatchObject({ client_id: "dynamic_agent_client", agent_name_hint: "Graph Explorer", resource: "https://api.openai.com/v1", scope: ALL_SCOPES, code_challenge_method: "S256" });
    expect(asked.redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(await chatgpt.state()).toMatchObject({ place: "none", pending: true });

    expect((await approve(url)).status).toBe(200);
    expect(await chatgpt.state()).toEqual({ place: "session", email: "me@example.com", known: true, pending: false });
    expect(await chatgpt.accessToken()).toBe("access-1");
    expect(openai.of("/token")[0]).toMatchObject({ grant_type: "authorization_code", client_id: "oaiapp_1", code: "code-1", redirect_uri: asked.redirect_uri });
    const file = readFileSync(join(dir, "studio.json"), "utf8");
    expect(file).toContain("oaiapp_1");
    expect(file).not.toMatch(/access-1|refresh-1|me@example/);
  });

  it("ignores a callback with another state", async () => {
    const { url } = await chatgpt.signIn({ remember: false });
    expect((await approve(url, { state: "forged" })).status).toBe(404);
    expect(openai.calls).toEqual([]);
    expect(await chatgpt.state()).toMatchObject({ place: "none", pending: true });
  });

  it("refuses an ID token made for another sign-in", async () => {
    openai.nonce = "other";
    await signIn();
    expect(await chatgpt.state()).toMatchObject({ place: "none", pending: false, error: expect.stringContaining("could not be verified") });
  });

  it("without permission to use the plan it stores nothing, and asks for consent next time", async () => {
    openai.scope = "openid profile email offline_access";
    await signIn();
    expect(await chatgpt.state()).toMatchObject({ place: "none", error: expect.stringContaining("not allowed") });
    expect(openai.of("/revoke")).toHaveLength(1);
    expect(new URL((await chatgpt.signIn({ remember: false })).url).searchParams.get("prompt")).toBe("consent");
  });

  it("reports a declined sign-in", async () => {
    const { url } = await chatgpt.signIn({ remember: false });
    await approve(url, { error: "access_denied" });
    expect(await chatgpt.state()).toMatchObject({ place: "none", pending: false, error: expect.stringContaining("not allowed") });
    expect(openai.calls).toEqual([]);
  });

  it("signing in again reuses the registration, and refuses another account on it", async () => {
    await signIn();
    await chatgpt.signOut();
    const { url } = await chatgpt.signIn({ remember: false });
    const asked = new URL(url).searchParams;
    expect(asked.get("client_id")).toBe("oaiapp_1");
    expect(asked.has("agent_name_hint")).toBe(false);
    openai.subject = "user-2";
    await approve(url);
    expect(await chatgpt.state()).toMatchObject({ place: "none", error: expect.stringContaining("another account") });
    await signIn({ newAccount: true });
    expect(await chatgpt.state()).toMatchObject({ place: "session" });
  });
});

describe("the access token", () => {
  it("after a restart one refresh serves everyone and the new refresh token is kept", async () => {
    await signIn();
    chatgpt = create();
    expect(await Promise.all([chatgpt.accessToken(), chatgpt.accessToken()])).toEqual(["access-2", "access-2"]);
    expect(openai.of("/token").slice(1)).toEqual([{ grant_type: "refresh_token", client_id: "oaiapp_1", refresh_token: "refresh-1", resource: "https://api.openai.com/v1" }]);
    chatgpt = create();
    await chatgpt.accessToken();
    expect(openai.of("/token").at(-1)).toMatchObject({ refresh_token: "refresh-2" });
  });

  it("a refused refresh signs out", async () => {
    await signIn();
    chatgpt = create();
    openai.refresh = async () => json({ error: { code: "refresh_token_invalidated" } }, 401);
    await expect(chatgpt.accessToken()).rejects.toMatchObject({ code: "AI_NOT_CONFIGURED" });
    expect(await chatgpt.state()).toMatchObject({ place: "none", known: true });
  });

  it("an unreachable OpenAI does not sign out", async () => {
    await signIn();
    chatgpt = create();
    openai.refresh = async () => { throw new TypeError("fetch failed"); };
    await expect(chatgpt.accessToken()).rejects.toThrow("Cannot reach");
    expect(await chatgpt.state()).toMatchObject({ place: "session" });
  });

  it("signing out during a refresh stays signed out", async () => {
    await signIn();
    chatgpt = create();
    let answer!: (response: Response) => void;
    openai.refresh = () => new Promise((resolve) => (answer = resolve));
    const token = chatgpt.accessToken();
    const refused = expect(token).rejects.toMatchObject({ code: "AI_NOT_CONFIGURED" });
    await expect.poll(() => answer).toBeDefined();
    expect(await chatgpt.signOut()).toEqual({ revoked: true });
    answer(openai.tokens("oaiapp_1"));
    await refused;
    expect(await chatgpt.state()).toMatchObject({ place: "none" });
    expect(openai.of("/revoke").map((b) => b.token)).toEqual(["refresh-1", "refresh-2"]);
  });
});

describe("the model", () => {
  const auth = { accessToken: async () => "access-1", expire: () => {} };

  it("sends what ChatGPT plan use requires", async () => {
    let sent: any;
    const model = await chatGptModel(auth, "gpt-6.3-astra", async (_url, init) => {
      sent = { url: String(_url), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) };
      return json({}, 400);
    });
    const tools = { get_schema: tool({ inputSchema: z.object({}) }) };
    await streamText({ model, instructions: "Read only", prompt: "hi", tools, onError() {} }).consumeStream({ onError() {} });
    expect(sent.url).toBe("https://api.openai.com/v1/responses");
    expect(sent.auth).toBe("Bearer access-1");
    expect(sent.body).toMatchObject({ store: false, stream: true, input: [{ role: "developer" }, { role: "user" }], tools: [{ type: "namespace", tools: [{ name: "get_schema" }] }] });
  });

  it("a usage limit is explained and not retried", async () => {
    let calls = 0;
    const model = await chatGptModel(auth, "gpt-6.3-astra", async () => {
      calls++;
      return json({ error: { code: "subscription_sharing_usage_limit_exceeded", message: "limit" } }, 429);
    });
    let error: unknown;
    await streamText({ model, prompt: "hi", onError: (e) => { error = e.error; } }).consumeStream({ onError() {} });
    expect(String(error)).toContain("ChatGPT usage limit");
    expect(calls).toBe(1);
  });

  it("lists the models meant for display", async () => {
    const list = await chatGptModels(auth, async () => json({ models: [{ slug: "a", display_name: "A", visibility: "list" }, { slug: "b", display_name: "B", visibility: "hide" }] }));
    expect(list).toEqual([{ id: "a", name: "A" }]);
  });
});
