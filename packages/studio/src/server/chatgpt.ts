import { createHash, createPublicKey, randomBytes, randomUUID, verify, type JsonWebKeyInput } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { ChatGptState } from "../api.ts";
import { ApiFailure } from "./http.ts";
import type { Secrets } from "./secrets.ts";
import type { Store } from "./store.ts";

// Sign in with ChatGPT for local open-source apps: https://developers.openai.com/siwc/token-sharing-open-source
const ISSUER = "https://auth.openai.com";
const AUTHORIZE = `${ISSUER}/api/accounts/authorize`;
const TOKEN = `${ISSUER}/api/accounts/oauth/token`;
const REVOKE = `${ISSUER}/api/accounts/oauth/revoke`;
const JWKS = `${ISSUER}/.well-known/jwks.json`;
const RESOURCE = "https://api.openai.com/v1";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const CALLBACK = "/auth/callback";
const SECRET_ID = "ai:chatgpt";
const SIGN_IN_MS = 10 * 60_000;
const TIMEOUT_MS = 15_000;
// A question may run for 3 minutes and must not outlive its token.
const MARGIN_MS = 5 * 60_000;

const NOT_ALLOWED = "Using your ChatGPT plan was not allowed. Sign in again and allow it, or use an API key.";
const SIGNED_OUT = "You are not signed in to ChatGPT. Sign in under AI settings.";
const EXPIRED = "Your ChatGPT sign-in is no longer valid. Sign in again under AI settings.";
const DEAD_TOKEN = new Set(["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"]);

/** Kept with the passwords. The access token is only in memory: it lasts an hour, and the keychain on Windows is small. */
interface Credential { clientId: string; refreshToken: string; email?: string }
interface Tokens { access_token: string; refresh_token: string; id_token: string; expires_in: number; scope?: string }
interface Attempt { server: Server; timer: NodeJS.Timeout }

export interface ChatGpt {
  state(): Promise<ChatGptState>;
  /** Starts waiting for the browser to come back, and returns the page to open. Replaces an earlier attempt. */
  signIn(options: { remember: boolean; newAccount?: boolean }): Promise<{ url: string }>;
  /** Always signs out here; `revoked` says whether OpenAI confirmed it too. */
  signOut(): Promise<{ revoked: boolean }>;
  /** Throws ApiFailure AI_NOT_CONFIGURED when not signed in. */
  accessToken(): Promise<string>;
  /** The provider refused the access token: the next call gets a new one. */
  expire(): void;
  close(): void;
}

class TokenError extends Error {
  constructor(readonly code: string) {
    super(`OpenAI refused the sign-in (${code}).`);
  }
}

const random = (bytes = 32) => randomBytes(bytes).toString("base64url");

export function createChatGpt({ store, secrets, fetch = globalThis.fetch }: { store: Store; secrets: Secrets; fetch?: typeof globalThis.fetch }): ChatGpt {
  let access: { token: string; expires: number } | undefined;
  let credential: Promise<Credential | undefined> | undefined;
  let refreshing: Promise<string> | undefined;
  let attempt: Attempt | undefined;
  let error: string | undefined;
  let askConsent = false;
  // Bumped by signing in and out, so a refresh that was under way cannot bring an old sign-in back.
  let generation = 0;

  async function read(): Promise<Credential | undefined> {
    // Without a registration there is nothing to find, and the keychain may ask the user.
    if (!store.chatgpt()?.clientId) return undefined;
    try {
      return JSON.parse((await secrets.get(SECRET_ID)) ?? "null") ?? undefined;
    } catch {
      return undefined;
    }
  }
  const current = () => (credential ??= read());

  async function keep(next: Credential, tokens: Tokens, remember: boolean): Promise<void> {
    credential = Promise.resolve(next);
    access = { token: tokens.access_token, expires: Date.now() + tokens.expires_in * 1000 };
    await secrets.set(SECRET_ID, JSON.stringify(next), remember);
  }

  async function forget(): Promise<void> {
    generation++;
    credential = Promise.resolve(undefined);
    access = undefined;
    refreshing = undefined;
    await secrets.delete(SECRET_ID);
  }

  async function request(url: string, form?: Record<string, string>): Promise<Response> {
    try {
      return await fetch(url, { ...(form ? { method: "POST", body: new URLSearchParams(form) } : {}), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error(`Cannot reach ${ISSUER}.`);
    }
  }

  async function getTokens(form: Record<string, string>): Promise<Tokens> {
    const response = await request(TOKEN, { ...form, resource: RESOURCE });
    const body = (await response.json().catch(() => undefined)) as (Partial<Tokens> & { error?: string | { code?: string } }) | undefined;
    if (!response.ok) {
      const code = typeof body?.error === "string" ? body.error : body?.error?.code;
      throw new TokenError(typeof code === "string" ? code : String(response.status));
    }
    if (!body?.access_token || !body.refresh_token) throw new Error("OpenAI's answer had no tokens.");
    return { ...body, expires_in: body.expires_in ?? 3600 } as Tokens;
  }

  async function revoke(clientId: string, refreshToken: string): Promise<boolean> {
    try {
      return (await request(REVOKE, { token: refreshToken, token_type_hint: "refresh_token", client_id: clientId })).ok;
    } catch {
      return false;
    }
  }

  async function verified(idToken: string, clientId: string, nonce: string): Promise<{ sub: string; email?: string }> {
    const failed = new Error("The sign-in could not be verified. Try again.");
    const { keys } = (await (await request(JWKS)).json()) as { keys: (JsonWebKeyInput["key"] & { kid?: string })[] };
    try {
      const [head, payload, signature] = idToken.split(".") as [string, string, string];
      const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
      const { alg, kid } = decode(head);
      const claims = decode(payload);
      const key = keys.find((k) => k.kid === kid);
      const ok =
        alg === "RS256" && key !== undefined &&
        verify("RSA-SHA256", Buffer.from(`${head}.${payload}`), createPublicKey({ key, format: "jwk" }), Buffer.from(signature, "base64url")) &&
        claims.iss === ISSUER && [claims.aud].flat().includes(clientId) && claims.nonce === nonce &&
        claims.exp * 1000 > Date.now() && typeof claims.sub === "string";
      if (ok) return { sub: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
    } catch {
      // malformed: the same answer
    }
    throw failed;
  }

  function stop(): void {
    if (!attempt) return;
    clearTimeout(attempt.timer);
    attempt.server.close();
    attempt = undefined;
  }

  async function refresh(): Promise<string> {
    const started = generation;
    // Read again: another studio may have replaced the refresh token since.
    const from = await (credential = read());
    if (!from) throw new ApiFailure("AI_NOT_CONFIGURED", SIGNED_OUT);
    const remember = (await secrets.where(SECRET_ID)) === "keychain";
    let tokens: Tokens;
    try {
      tokens = await getTokens({ grant_type: "refresh_token", client_id: from.clientId, refresh_token: from.refreshToken });
    } catch (failure) {
      if (started !== generation) throw new ApiFailure("AI_NOT_CONFIGURED", SIGNED_OUT);
      if (!(failure instanceof TokenError) || !DEAD_TOKEN.has(failure.code)) throw failure;
      await forget();
      error = EXPIRED;
      throw new ApiFailure("AI_NOT_CONFIGURED", EXPIRED);
    }
    if (started !== generation) {
      await revoke(from.clientId, tokens.refresh_token);
      throw new ApiFailure("AI_NOT_CONFIGURED", SIGNED_OUT);
    }
    await keep({ ...from, refreshToken: tokens.refresh_token }, tokens, remember);
    return tokens.access_token;
  }

  return {
    async state() {
      const kept = await current();
      return {
        place: kept ? ((await secrets.where(SECRET_ID)) as ChatGptState["place"]) : "none",
        ...(kept?.email ? { email: kept.email } : {}),
        known: store.chatgpt()?.subject !== undefined,
        pending: attempt !== undefined,
        ...(error ? { error } : {}),
      };
    },

    async signIn({ remember, newAccount = false }) {
      stop();
      error = undefined;
      const hostId = store.chatgpt()?.hostId ?? `urn:uuid:${randomUUID()}`;
      const known = newAccount ? undefined : store.chatgpt();
      const state = random();
      const nonce = random();
      const verifier = random(48);
      let redirect = "";

      const complete = async (query: URLSearchParams, stillWanted: () => boolean) => {
        const refusal = query.get("error");
        if (refusal) throw new Error(refusal === "access_denied" ? NOT_ALLOWED : `OpenAI refused the sign-in (${refusal}).`);
        const issued = query.get("client_id");
        const clientId = known?.clientId ?? issued;
        const code = query.get("code");
        const issuer = query.get("iss");
        if (!code || !clientId || (issued && issued !== clientId) || (issuer && issuer !== ISSUER)) throw new Error("OpenAI's answer was incomplete. Try again.");
        const tokens = await getTokens({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: redirect });
        try {
          const { sub, email } = await verified(tokens.id_token, clientId, nonce);
          if (known?.subject && known.subject !== sub) throw new Error("You signed in with another account. Choose “Use another account” to switch.");
          if (!tokens.scope?.split(" ").includes(PLAN_SCOPE)) {
            askConsent = true;
            store.saveChatGpt({ hostId, clientId, subject: sub });
            throw new Error(NOT_ALLOWED);
          }
          if (!stillWanted()) throw new Error("This sign-in was replaced.");
          generation++;
          refreshing = undefined;
          askConsent = false;
          store.saveChatGpt({ hostId, clientId, subject: sub });
          await keep({ clientId, refreshToken: tokens.refresh_token, email }, tokens, remember);
        } catch (failure) {
          await revoke(clientId, tokens.refresh_token);
          throw failure;
        }
      };

      let used = false;
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const answer = (status: number, text: string) =>
          res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", connection: "close" }).end(text);
        if (used || req.method !== "GET" || url.pathname !== CALLBACK || url.searchParams.get("state") !== state) return void answer(404, "Not found");
        used = true;
        const wanted = () => attempt === mine;
        complete(url.searchParams, wanted)
          .then(
            () => answer(200, "You are signed in. Close this tab and go back to the studio."),
            (failure: unknown) => {
              if (wanted()) error = failure instanceof Error ? failure.message : String(failure);
              answer(400, "The sign-in did not work. Go back to the studio to see why.");
            },
          )
          .finally(() => wanted() && stop());
      });
      const timer = setTimeout(() => {
        if (attempt !== mine) return;
        error = "The sign-in took too long. Try again.";
        stop();
      }, SIGN_IN_MS);
      timer.unref();
      const mine: Attempt = { server, timer };
      attempt = mine;
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      server.unref();
      redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}${CALLBACK}`;
      if (!store.chatgpt()) store.saveChatGpt({ hostId });

      const query = new URLSearchParams({
        client_id: known?.clientId ?? "dynamic_agent_client",
        ...(known?.clientId ? {} : { agent_name_hint: "Graph Explorer" }),
        ext_agent_host_id: hostId,
        response_type: "code",
        redirect_uri: redirect,
        scope: SCOPE,
        resource: RESOURCE,
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        ...(askConsent ? { prompt: "consent" } : {}),
      });
      return { url: `${AUTHORIZE}?${query}` };
    },

    async signOut() {
      stop();
      error = undefined;
      const kept = await read();
      await forget();
      return { revoked: kept ? await revoke(kept.clientId, kept.refreshToken) : true };
    },

    async accessToken() {
      if (access && access.expires - Date.now() > MARGIN_MS) return access.token;
      const mine = (refreshing ??= refresh());
      try {
        return await mine;
      } finally {
        if (refreshing === mine) refreshing = undefined;
      }
    },

    expire() {
      access = undefined;
    },

    close: stop,
  };
}
