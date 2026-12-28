import { mkdtempSync, rmSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createModelFactory, listModels, type ListedProvider } from "../src/server/agent/providers.ts";
import { createChatGpt } from "../src/server/chatgpt.ts";
import { createConnections } from "../src/server/connections.ts";
import { createHttpServer } from "../src/server/http.ts";
import { studioRoutes } from "../src/server/routes.ts";
import { createSecrets } from "../src/server/secrets.ts";
import { openStore } from "../src/server/store.ts";

// A real provider costs money or a local model: only with STUDIO_LIVE_AI=1, and only the providers that are there.
// STUDIO_LIVE_<PROVIDER>_MODEL picks the model; otherwise the provider's first listed one (for Ollama, one that calls tools).
const live = process.env.STUDIO_LIVE_AI === "1";
const ollamaUp = live && (await fetch("http://localhost:11434/api/tags", { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false));
const providers: { provider: ListedProvider; on: boolean }[] = [
  { provider: "anthropic", on: live && !!process.env.ANTHROPIC_API_KEY },
  { provider: "openai", on: live && !!process.env.OPENAI_API_KEY },
  { provider: "ollama", on: ollamaUp },
];
const trains = fileURLToPath(new URL("../../../data/trains.rl", import.meta.url));

const token = "test-token";
let dir: string;
let server: Server;
let port: number;
let connectionId: string;
const secrets = createSecrets(() => Promise.reject(new Error("none"))); // the real keychain is never touched
let store: ReturnType<typeof openStore>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "studio-live-"));
  store = openStore(dir);
  connectionId = store.saveConnection({ kind: "relate", name: "Trains", store: trains }).id;
  const chatgpt = createChatGpt({ store, secrets });
  const routes = studioRoutes(createConnections(store, secrets), store, { secrets, chatgpt, makeModel: createModelFactory(secrets, chatgpt) });
  server = createHttpServer({ token, html: () => "", routes });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  rmSync(dir, { recursive: true, force: true });
});

function ask(question: string) {
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, method: "POST", path: "/api/chat", headers: { host: `127.0.0.1:${port}`, "x-studio-token": token, "content-type": "application/json" } },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify({ connectionId, messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: question }] }] }));
  });
}

describe.each(providers)("live $provider", ({ provider, on }) => {
  it.skipIf(!on)("answers a question with a suggested query", { timeout: 200_000 }, async () => {
    let model = process.env[`STUDIO_LIVE_${provider.toUpperCase()}_MODEL`];
    if (!model) {
      const key = provider === "ollama" ? undefined : process.env[provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY"];
      const models = await listModels({ provider }, key);
      model = (provider === "ollama" ? models.find((m) => m.tools) : models[0])?.id;
    }
    expect(model).toBeDefined();
    store.saveAi({ provider, model: model!, maxToolCalls: 20 });

    const { status, text } = await ask("How many nodes are there?");
    expect(status).toBe(200);
    const chunks = text.split("\n").filter((l) => l.startsWith("data: {")).map((l) => JSON.parse(l.slice(6)));
    const call = chunks.find((c) => c.type === "tool-input-available" && c.toolName === "suggest_query");
    expect(call, `no suggest_query from ${provider} ${model}`).toBeDefined();
    const output = chunks.find((c) => c.type === "tool-output-available" && c.toolCallId === call.toolCallId)?.output;
    expect(output).toMatchObject({ query: { answer_query: expect.any(String) }, summary: expect.any(String) });
  });
});
