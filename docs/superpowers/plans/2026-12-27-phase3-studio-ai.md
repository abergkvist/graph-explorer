# Phase 3: Built-in AI in the Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The studio gets an assistant panel on the right. It answers questions about the open connection's graph with the user's own key: Claude (Anthropic), ChatGPT (OpenAI API) or a local Ollama model. It reads the schema, runs read-only queries, fixes its own failed queries, explains errors and query plans, and hands its final query to the user as a tab. The left sidebar becomes a drawer that collapses away.

**Architecture:**
- **Server.** The agent loop runs in the studio server, in a new `src/server/agent/` folder. It is an AI SDK 7 `ToolLoopAgent` whose tools call `core` functions on the connection's guarded runner: `readSchema`, `queryData` with writing off, `runCypher` and a new `explainQuery`. The tools never write, not even on a write connection.
- **Endpoint.** `POST /api/chat` streams AI SDK UI messages through `pipeAgentUIStreamToResponse` to the plain `node:http` response. It aborts the run when the browser disconnects, and it goes through the same Host, token and Origin checks as every other route.
- **Keys.** They are kept like passwords, in `secrets.ts` under their own accounts, with the provider's environment variable as a fallback. They never leave the server.
- **App.** It uses `@ai-sdk/react`'s `useChat` with a `DefaultChatTransport` that sends the studio token. It renders the chat from AI Elements patterns copied into `ui-core`.

**Tech Stack:** As in phase 2, plus:
- `ai` ^7.1;
- `@ai-sdk/anthropic` ^4, `@ai-sdk/openai` ^4 and `@ai-sdk/openai-compatible` ^3, which serves Ollama's OpenAI-compatible `/v1` endpoint;
- `@ai-sdk/react` ^4;
- AI Elements patterns (https://ui.shadcn.com/docs/ai-elements), copied in as code with no package.

AI SDK 7 renamed much of v5 and v6:
- `instructions`, not `system`;
- `isStepCount`, not `stepCountIs`;
- `onEnd`, not `onFinish`;
- stateless stream helpers;
- `MockLanguageModelV4`;
- tool `context` and `toolsContext`.

Before you write AI SDK code, read the bundled docs in `node_modules/ai/docs/` (above all `03-agents/`, `07-reference/01-ai-sdk-core/16-tool-loop-agent.mdx`, `18-pipe-agent-ui-stream-to-response.mdx`, `03-ai-sdk-core/55-testing.mdx` and `08-migration-guides/23-migration-guide-7-0.mdx`). Read `node_modules/@ai-sdk/<provider>/docs/` too. Do not write AI SDK code from memory.

**Spec:** `docs/superpowers/specs/2026-12-20-studio-roadmap.md`, sections *Phase 3*, *Safety requirements* and *Quality requirements*. Also `docs/superpowers/specs/2026-12-27-studio-ux-design.md`, which Task 5 extends. The user made these decisions in conversation (2026-12-27):
- Use AI SDK and AI Elements, not CopilotKit or Mastra.
- Support Claude, ChatGPT and Ollama at least.
- The chat panel goes on the right.
- The left sidebar becomes a collapsible drawer.

The defaults below that the user has not yet confirmed are marked **(to confirm)**.

## Global Constraints

- Node and pnpm come from nvm: start each shell with `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"`. AI SDK 7 needs Node ≥ 22, which matches `engines`.
- Branch `feat/studio-ai` from `main` (32b4037). Do not push, open a PR, publish to npm or merge without the user's approval.
- Baseline: `pnpm build && pnpm typecheck && pnpm test && pnpm smoke` pass on `main` (210 unit tests). Every task ends with all earlier tests passing.
- **The agent only reads, also on a write connection (to confirm).** Its tools pass `write: false` to `queryData`, and they never call `runCypher` with `write`. A write query it wants goes to the user as a suggested query, which the user runs from a tab. `guardReads` stays the only write check. The agent adds no read-only logic of its own.
- **Limits.**
  - The `core` limits (rows, nodes, relationships, the database timeout) apply to every agent tool, because the tools call the same `core` functions.
  - The agent stops after **`maxToolCalls`** tool calls per question. This counts tool calls, not steps. The default is 20, the range is 1–50, and it is set in the AI settings.
  - A question is aborted after **180 000 ms** in total.
- **Keys** are never sent to the browser, never written to `studio.json` and never logged. They are kept in `secrets.ts` under the accounts `ai:anthropic` and `ai:openai`: in the keychain when "Remember" is ticked, otherwise in the session. When nothing is stored, the provider's environment variable is used: `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`. The browser only learns where a key is: `"keychain" | "session" | "env" | "none"`. Ollama has no key.
- **Providers**, with their ids:
  - `anthropic`, via `@ai-sdk/anthropic`;
  - `openai`, via `@ai-sdk/openai`;
  - `ollama`, via `@ai-sdk/openai-compatible` with `baseURL` `<baseUrl>/v1`. The default `baseUrl` is `http://localhost:11434`.

  No model ids are hard-coded. The model list comes from the provider at run time:
  - Anthropic and OpenAI: `GET /v1/models` with the key;
  - Ollama: `GET <baseUrl>/api/tags`, plus `POST <baseUrl>/api/show` for its `capabilities`.

  If the list cannot be fetched, the model can still be typed in.
- **`/api/chat`** passes the same Host, token and Origin checks as every route. The only differences are its body limit of **4 MiB** (chats grow) and its streamed answer.
- **UI.** It is built from shadcn/ui, as in phase 2.
  - AI Elements patterns are copied into `packages/ui-core/src/components/ai/` from each pattern page's `.md` URL. They are not hand-written variants, and they are exported from `ui-core/src/index.ts`.
  - Packages those patterns import are allowed as `ui-core` dependencies. Record each one, with the size the studio HTML grows by, in the task report. Add no other UI library.
  - The MCP view must not grow. Do not import the `ai/` components from `packages/view`.
- **The MCP mode does not change.** `queryData`'s new option defaults to today's behaviour, and the server's tools, view and instructions stay as they are.
- **Docs and tests.**
  - Code, comments, docs and commit messages are in English.
  - Write only necessary tests. Test the agent loop with `MockLanguageModelV4` (no network), plus the HTTP API, the new `core` function and the pure app modules. Write no component tests.
  - Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **The agent writes.**
   - On a **write** connection, a model that calls `query_cypher` with `CREATE (n)` gets a tool error naming the write guard. The database stays unchanged.
   - The same holds for `explain_query` with `PROFILE CREATE (n)`, since PROFILE executes the query.
   - Task 1 pins this in `core`, Task 4 with a mock model and a fake runner, and Task 9 against the three databases.
2. **A key leaks.**
   - After a key is saved, `GET /api/ai`, any error body, `studio.json` and every streamed chat chunk must not contain the key string.
   - That includes an error from the provider. For example, a 401 whose text may echo part of the key is replaced by "The <provider> key was refused."
   - Tasks 3 and 4 assert this.
3. **A run that never ends.**
   - The model keeps calling tools: the run stops at `maxToolCalls`, with a final message that says so.
   - The browser closes the tab or presses Stop: the run's `AbortSignal` fires, no further tool call starts, and the runner is not closed. The runner belongs to the connection, not to the chat.
   - Task 4 pins both.
4. **A broken query loops forever.** A query that fails goes back to the model as a tool result with the database's message, not as a thrown error. So the model can fix it, and the cap above still ends a model that never does. Task 4 pins this: the first `query_cypher` fails, the second succeeds, and the answer streams.
5. **No usable AI setup.**
   - Without settings, without a key, or with a stopped Ollama, `POST /api/chat` answers `409 AI_NOT_CONFIGURED` with a message that says what to set. The panel shows that message and an "AI settings" button, never a raw stack.
   - An Ollama model whose `capabilities` lack `"tools"` shows a warning in the settings: "This model cannot call tools, so it cannot query the graph."
   - Tasks 3, 4 and 8 pin this.

---

### Task 1: `core`: `queryData` that only reads, and `explainQuery`

The agent needs exploring queries that never write, and query plans. Today `queryData` writes whenever the runner is in write mode, and there is no way to get a plan.

**Files:**
- Modify: `packages/core/src/query.ts`, `packages/core/src/dialects/*.ts` (one field per adapter)
- Create: `packages/core/src/explain.ts`; export it from `packages/core/src/index.ts`
- Test: `packages/core/test/core.test.ts`, `packages/server/test/server.int.test.ts` (or the studio integration test in Task 9: put the plan cases wherever the dialect integration tests already live)

**Interfaces:**
- Produces:
  - `queryData(runner, adapter, input, options: { write?: boolean } = {}): Promise<string>`. It writes only when `(options.write ?? true) && runner.accessMode === "write"`, so the MCP call sites keep today's behaviour unchanged.
  - `explainQuery(runner, adapter, { query, params?, profile? }: { query: string; params?: Record<string, unknown>; profile?: boolean }): Promise<string>`. It returns the plan as readable text. For an adapter with `plans: "none"`, it throws `Error("<dialect> does not show query plans.")`.
  - `DialectAdapter.plans: "summary" | "rows" | "none"`.

- [ ] **Step 1: Write the failing tests**

In `core.test.ts`, use the existing fake-runner helper:
- `queryData with write: false does not write on a write runner`: with a write-mode runner, the inner `run` receives `write === false`.
- `queryData with write: false rejects CREATE on a guarded write runner`: `guardReads(writeRunner)`, `queryData(..., { query: "CREATE (n)" }, { write: false })` rejects, and the message contains the guard's text.
- `explainQuery rejects PROFILE of a write`: `explainQuery(guarded, adapter, { query: "CREATE (n)", profile: true })` rejects, and the inner `run` was never called.
- `explainQuery says when the dialect has no plans`: the relatedb adapter rejects with "does not show query plans".

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @mcp-graph-explorer/core test`
Expected: the 4 new tests fail.

- [ ] **Step 3: Implement**

`explainQuery` prefixes the query with `EXPLAIN ` or `PROFILE ` and runs it through `runner.run(…, write = false)`, so `guardReads` checks the inner statement. The write guard already treats a leading EXPLAIN/PROFILE as a prefix (`write-guard.ts:112`). Then:
- **`"rows"`** (Memgraph returns the plan as rows): join the rows' text.
- **`"summary"`** (Neo4j returns the plan in the result summary): the runner must hand the summary's `plan`/`profile` back. Add an optional `plan?: unknown` to `RunResult`, filled by `createRunner` only when the query starts with EXPLAIN or PROFILE. Render it as an indented operator tree: operator type, identifiers, estimated rows, and for PROFILE db hits and rows.

  If Bolt servers other than Neo4j fill in the summary plan, the same code serves them.
- **ArcadeDB:** find out against the Docker container. Set `plans` to what it supports, or to `"none"`, and say so in the report.

- [ ] **Step 4: Plans against the real databases**

Add one integration case per dialect, named with the dialect first like the existing ones: `<dialect>: explainQuery returns a plan for MATCH (n) RETURN n LIMIT 1`. It expects a non-empty string, or the "does not show query plans" error where `plans` is `"none"`.

Run: `pnpm test:integration`, with the Docker databases up as in phase 2. If a port is taken, report that database as BLOCKED and do not stop other containers.
Expected: PASS.

- [ ] **Step 5: Run all tests and commit**

Run: `pnpm typecheck && pnpm test`
Expected: PASS.

```bash
git commit -m "feat(core): queryData can refuse to write; explainQuery"
```

---

### Task 2: Studio HTTP: streamed routes and an auth error code

`createHttpServer` only answers JSON. `/api/chat` needs the raw response and a signal that fires when the client goes away. Phase 2 also left a gap: a wrong Bolt password comes back as `QUERY_FAILED`, so the password prompt guesses from the message text.

**Files:**
- Modify: `packages/studio/src/server/http.ts`, `packages/studio/src/api.ts`, `packages/studio/src/server/routes.ts`, `packages/studio/src/server/connections.ts`, `packages/studio/src/app/components/password-prompt.tsx`
- Test: `packages/studio/test/http.test.ts`, `packages/studio/test/api.test.ts`

**Interfaces:**
- Produces:
  - `type StreamRoute = { method: "POST"; path: string; stream: true; maxBody?: number; handle(request: { params; query; body: unknown; response: ServerResponse; signal: AbortSignal }): Promise<void> }`. `Route[]` becomes `(Route | StreamRoute)[]`.
  - `ErrorCode` gains `"AUTH_FAILED"` (401) and `"AI_NOT_CONFIGURED"` (409).

- [ ] **Step 1: Write the failing tests**

In `http.test.ts`, on a real server on port 0:
- `a stream route gets 403 without the token, like any route`.
- `a stream route writes its own response`: the handler writes `text/plain` "ok", and the client reads "ok".
- `a stream route's signal aborts when the client disconnects`: the handler awaits the signal's `abort` event. The client destroys the socket, and the handler resolves.
- `a stream route takes its own maxBody`: 2 MiB is refused on a normal route (413) and accepted on a stream route with `maxBody: 4 * 1024 * 1024`.

In `api.test.ts`:
- `a Bolt auth failure answers AUTH_FAILED`. The fake runner throws an error with `code: "Neo.ClientError.Security.Unauthorized"`, and `POST /query` answers 401 `AUTH_FAILED`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @mcp-graph-explorer/studio test`
Expected: the new tests fail.

- [ ] **Step 3: Implement**

- **Stream routes.** They share the Host, token and Origin checks and the body parsing. The signal comes from an `AbortController` that aborts on `res.on("close")` when the response has not finished. A handler that throws before the headers are sent answers as JSON routes do.
- **Auth failures.** Map them in one place, the route error handler in `routes.ts` or a wrapper around `connections.use` callers. A driver error whose `code` starts with `Neo.ClientError.Security.` becomes `AUTH_FAILED` "The database refused the user name or password." Check in Task 9 that Memgraph and ArcadeDB send the same code.
- **The password prompt.** It drops its message regex and keeps the dialog open only on `AUTH_FAILED`.

- [ ] **Step 4: Run all tests and commit**

Run: `pnpm typecheck && pnpm test`
Expected: PASS.

```bash
git commit -m "feat(studio): streamed routes; AUTH_FAILED for refused logins"
```

---

### Task 3: AI settings, keys and model lists

**Files:**
- Modify: `packages/studio/src/api.ts`, `packages/studio/src/server/store.ts`, `packages/studio/src/server/routes.ts`, `packages/studio/src/server/index.ts`, `packages/studio/package.json`
- Create: `packages/studio/src/server/agent/providers.ts`
- Test: `packages/studio/test/store.test.ts`, `packages/studio/test/api.test.ts`

**Interfaces:**
- Produces, in `api.ts`:
  ```ts
  export type ProviderId = "anthropic" | "openai" | "ollama";
  export interface AiSettings { provider: ProviderId; model: string; baseUrl?: string; maxToolCalls: number }
  export type KeyPlace = "keychain" | "session" | "env" | "none";
  export interface AiState { settings?: AiSettings; keys: Record<"anthropic" | "openai", KeyPlace> }
  export interface ModelInfo { id: string; name?: string; tools?: boolean }
  ```
- `Store` gains `ai(): AiSettings | undefined` and `saveAi(settings: AiSettings): void`. `studio.json` gets an optional `ai` object and stays at `version: 1`. A file without `ai` reads as before. An `ai` that is not an object is refused with the file's path, like the other shape errors.
- In `providers.ts`:
  - `createModelFactory(secrets, env = process.env): ModelFactory`, where `type ModelFactory = (settings: AiSettings) => Promise<LanguageModel>`. It throws `ApiFailure("AI_NOT_CONFIGURED", …)` when the key is missing.
  - `listModels(settings: Pick<AiSettings, "provider" | "baseUrl">, key?: string): Promise<ModelInfo[]>`.
- Routes:
  - `GET /api/ai` → `AiState`.
  - `PUT /api/ai` with body `{ settings: AiSettings; key?: string; remember?: boolean }` → `AiState`. The key is stored under `ai:<provider>`. `maxToolCalls` must be an integer from 1 to 50.
  - `DELETE /api/ai/key/:provider` → 204. It forgets the stored key, and the env var still applies.
  - `GET /api/ai/models?provider=&baseUrl=` → `{ models: ModelInfo[] }`, or `{ models: [], error: string }` when the provider cannot be reached. The error text never contains the key.
- `startStudio` takes an optional `makeModel?: ModelFactory`, so the tests can inject `MockLanguageModelV4`.

- [ ] **Step 1: Write the failing tests**

- `store keeps ai settings and reads an old file without them` (store.test).
- `store refuses an ai that is not an object` (store.test).
- `PUT /api/ai keeps the key out of the answer and studio.json`: save with `key: "sk-test-secret"`. Then `GET /api/ai`, the PUT answer and `studio.json` do not contain "sk-test-secret", and `keys.anthropic` is `"session"`.
- `the key comes from the environment when none is stored`: env `ANTHROPIC_API_KEY=x` gives `keys.anthropic === "env"`.
- `maxToolCalls outside 1-50 is refused`: 400.
- `GET /api/ai/models reports an unreachable Ollama as an error, not a failure`: `baseUrl` `http://127.0.0.1:9` (nothing listens there) gives 200, `models: []` and a non-empty `error`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @mcp-graph-explorer/studio test`
Expected: the new tests fail.

- [ ] **Step 3: Implement**

- **Dependencies.** Add `ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai` and `@ai-sdk/openai-compatible` to the studio's dependencies. They end up in the server's esbuild bundle. Check in Task 6 that `build.mjs` does not need them external.
- **`listModels`** uses `fetch` with a 5 s `AbortSignal.timeout`.
  - Anthropic: `GET https://api.anthropic.com/v1/models`, headers `x-api-key` and `anthropic-version: 2023-06-01`.
  - OpenAI: `GET https://api.openai.com/v1/models`, filtered to ids that start with `gpt-`, `o` followed by a digit, or `chatgpt-`.
  - Ollama: `GET /api/tags`, then `POST /api/show` with `{ model }` per model, and `tools` from `capabilities.includes("tools")`.

  Verify the exact endpoints and headers against the provider docs bundled in `node_modules/@ai-sdk/*/docs/`, or the providers' API references.
- **A refused key**, a 401 or 403 from the provider, becomes "The <Anthropic|OpenAI> key was refused." Never pass the provider's body through.

- [ ] **Step 4: Run all tests and commit**

Run: `pnpm typecheck && pnpm test`
Expected: PASS.

```bash
git commit -m "feat(studio): AI settings, provider keys and model lists"
```

---

### Task 4: The agent and `POST /api/chat`

**Files:**
- Create: `packages/studio/src/server/agent/tools.ts`, `packages/studio/src/server/agent/instructions.ts`, `packages/studio/src/server/agent/agent.ts`
- Modify: `packages/studio/src/server/routes.ts`, `packages/studio/src/api.ts`
- Test: `packages/studio/test/agent.test.ts`

**Interfaces:**
- Consumes:
  - `connections.use(id)`;
  - `queryData(…, { write: false })` and `explainQuery` from Task 1;
  - `readSchema`, `runCypher` and `summarize` from `core`;
  - `ModelFactory` from Task 3;
  - `StreamRoute` from Task 2.
- Produces, in `api.ts`:
  ```ts
  export interface ChatContext {
    draft?: string;                       // the active tab's editor text
    selection?: string;                   // text selected in the editor
    node?: { id: string; labels: string[]; caption?: string }; // node selected in the graph
    error?: string;                       // the active tab's last query error
  }
  export interface ChatBody { connectionId: string; context?: ChatContext; messages: unknown[] } // UIMessage[]
  ```
  Also exported is the tool output type the app renders for `suggest_query`: `{ query: ViewQuery; summary: string; writes: boolean }`.
- **Tools**, all with zod `inputSchema`s and short descriptions modelled on `packages/server/src/server.ts`:
  - `get_schema()` → `readSchema(runner, adapter)` as JSON.
  - `query_cypher({ query, params? })` → `queryData(runner, adapter, input, { write: false })`. "Nothing is shown to the user. Use it to explore and check."
  - `suggest_query({ answer_query, context_query?, params? })` hands the final query to the user.
    - If `checkReadOnly(answer_query)` passes, it runs `runCypher(runner, adapter, input)` (read) and returns `{ query, summary: summarize(result), writes: false }`.
    - If not, it does not run anything and returns `{ query, summary: "Not run: this query changes data. The user can run it from a tab.", writes: true }`.
    - Description: "Call it once per question, with the query that answers it."
  - `explain_query({ query, params?, profile? })` → `explainQuery(…)`. "PROFILE runs the query; it is refused for queries that change data."

  Every tool catches its own errors and returns `{ error: message }` as its output, so the model can fix the query (Review Focus 4).
- `instructions(adapter, settings, context?)`: one system text.
  - The dialect's name, with one line on its Cypher quirks taken from the adapter or dialect notes that already exist.
  - "You can only read. Never try to change data; if the user asks for a change, write the query and pass it to suggest_query, and say that they run it themselves."
  - "Explore with query_cypher, then call suggest_query once with the final query."
  - The `ChatContext` fields that are set, each in its own labelled block.
- `POST /api/chat` (StreamRoute, `maxBody` 4 MiB) takes a `ChatBody` and does the following:
  1. Look up the connection. A missing connection or password answers `NOT_FOUND`/`PASSWORD_REQUIRED` as JSON before streaming.
  2. Build the model. Missing settings or key answer `AI_NOT_CONFIGURED` as JSON before streaming.
  3. Build a `ToolLoopAgent` with the tools, the `instructions` and `toolsContext`, which carries the runner and adapter.
     - `stopWhen` is a function that is true once the steps' tool calls add up to `maxToolCalls`. Check the stop-condition signature in the docs.
     - When the cap ends the run, stream a last text part: "I stopped after <n> tool calls. Ask again to continue."
  4. `pipeAgentUIStreamToResponse({ response, agent, uiMessages: messages, abortSignal: signal, timeout: { totalMs: 180000 } })`.
  5. Replace a provider error in the stream with a message that names no key. Use the stream's `onError` option; find its v7 name in the docs.

- [ ] **Step 1: Write the failing tests**

In `agent.test.ts`, use `MockLanguageModelV4` from `ai/test`, a real studio server on port 0 with an injected `makeModel`, and a fake guarded runner (`guardReads` around a stub, so the real guard runs):
- `the agent explores, suggests and answers`: the mock calls `query_cypher`, then `suggest_query`, then writes text. The stream contains both tool outputs and the text, and the `suggest_query` output has `writes: false`.
- `on a write connection the agent cannot write`: the mock calls `query_cypher` with `CREATE (n)`. The tool output has an `error` from the write guard, and the stub's inner `run` never saw `CREATE`.
- `a write the agent suggests is not run`: `suggest_query` with `MERGE (n:X)` gives `writes: true`, and the stub saw no query.
- `a failed query goes back to the model`: the first `query_cypher` throws in the stub and the second succeeds. The mock receives the error text in its second call's prompt, and the stream ends with text.
- `the run stops at maxToolCalls`: a mock that calls `get_schema` forever, with `maxToolCalls: 3`. Exactly 3 tool calls happen, and the stream ends with "I stopped after 3 tool calls".
- `closing the request stops the run`: the mock's second call blocks until the signal aborts. The client destroys the socket after the first tool output. The mock sees the abort, and no further tool runs.
- `no settings answers AI_NOT_CONFIGURED`: 409 JSON, not a stream.
- `a provider error does not echo the key`: the mock throws `Error("invalid x-api-key sk-test-secret")`. The stream's error text does not contain "sk-test-secret".

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @mcp-graph-explorer/studio test`
Expected: the new tests fail.

- [ ] **Step 3: Implement**

Use what the signatures and tests leave open. Keep `agent.ts` to building the agent and `routes.ts` to the HTTP side.

- [ ] **Step 4: Run all tests and commit**

Run: `pnpm typecheck && pnpm test`
Expected: PASS.

```bash
git commit -m "feat(studio): the assistant agent and POST /api/chat"
```

---

### Task 5: UX design for the assistant and the drawer

The wireframe from 2026-12-27 is the starting point. Add a section to `docs/superpowers/specs/2026-12-27-studio-ux-design.md`, as Task 7 of phase 2 wrote the note.

**Files:**
- Modify: `docs/superpowers/specs/2026-12-27-studio-ux-design.md`, and Tasks 6–8 of this plan if the design changes them.

- [ ] **Step 1: Write the section "Phase 3: assistant"**

Cover each of these:
- **Layout at 1440×900 and 1024×700.**
  - The sidebar becomes a drawer: shadcn `Sidebar` with `collapsible="offcanvas"`. ⌘B/Ctrl+B and a top-bar button toggle it, and the choice is remembered.
  - The assistant is a third horizontal `resizable` panel: default 28 %, min 20 %, max 45 %, kept with `useDefaultLayout` id `"studio.assistant"`. It is opened from the top bar's right-hand slot and by **Alt+I** (⌥I on macOS).
  - At 1024 px with the assistant open, the drawer starts closed.
- **The AI Elements map.** Which pattern renders what:
  - Chat/Conversation for the thread;
  - Message;
  - Prompt Input;
  - Tool for each tool call, collapsed, with its input and output;
  - Code Block for queries;
  - Suggestion for the empty state;
  - Model Selector in the settings;
  - Stack Trace or `alert` for errors.

  Also name which shadcn components are added.
- **Flows**:
  1. Ask a question, see the steps, open the suggested query in a new tab.
  2. "Explain the error" from a failed query.
  3. "Explain the plan" from the editor.
  4. Use the selection as context.
  5. First use with no AI set up.
  6. Switch the connection while a chat is open.
- **States with exact wording**:
  - empty;
  - streaming;
  - stopped by the user;
  - stopped by the cap;
  - `AI_NOT_CONFIGURED`;
  - a refused key;
  - Ollama not running;
  - a model without tools;
  - a provider error;
  - a suggested write ("Not run: this query changes data…").
- **Context chips.** Which context is attached by default (the active tab's draft and the selected node), how a chip is removed, and that an "Explain …" button attaches its own context.
- **The chat's lifetime (to confirm).** There is one chat per connection, kept in the browser's memory for the session, with a "New chat" button. It is not saved to `studio.json` or `localStorage` in phase 3.
- **Write mode.** On a write connection the panel shows "The assistant only reads. It suggests changes; you run them." The red frame stays the app's.
- **The settings dialog**, with its exact wording:
  - the provider;
  - the model: a list from the provider, plus free text;
  - the Ollama address;
  - the key, with Remember;
  - the max tool calls;
  - the note that a ChatGPT or Claude subscription is not an API key, linking `platform.openai.com/api-keys` and `console.anthropic.com/settings/keys`.

- [ ] **Step 2: Check the section against the plan**

Do Tasks 6–8 cover every flow and state? Fix whichever is wrong.

- [ ] **Step 3: Commit**

```bash
git commit -m "docs: UX design for the studio assistant"
```

- [ ] **Step 4: Stop for the user's approval**

Send the user the section and the open (to confirm) points. Do not start Task 6 before they answer.

---

### Task 6: `ui-core`: AI Elements and the drawer

**Files:**
- Create: `packages/ui-core/src/components/ai/*.tsx` (the patterns Task 5 names)
- Create: the shadcn components those patterns use, in `packages/ui-core/src/components/ui/` (by the CLI)
- Modify: `packages/ui-core/src/index.ts`, `packages/ui-core/package.json`, `packages/studio/src/app/components/studio-sidebar.tsx`, `packages/studio/src/app/components/connection-bar.tsx` (the drawer toggle), `packages/studio/src/app/App.tsx`, `packages/studio/src/app/shortcuts.ts`
- Test: `packages/studio/test/shortcuts.test.ts`

**Interfaces:**
- Produces:
  - the AI Elements components, exported from `ui-core`;
  - `Shortcut` gains `{ type: "assistant" }` on Alt+I, with `keyLabels(mac).assistant` = `"⌥I"` or `"Alt+I"`.

- [ ] **Step 1: Write the failing test**

`Alt+I opens the assistant` (shortcuts.test): `shortcutFor({ code: "KeyI", altKey: true, … }, mac)` gives `{ type: "assistant" }` for both `mac` values. With Ctrl or ⌘ held, it gives `undefined`.

- [ ] **Step 2: Add the patterns**

The UX note's §8.2 names them: the AI Elements patterns **Chat, Message, Prompt Input, Tool, Suggestion**, and the shadcn components **Message Scroller, Bubble, Input Group, Trace, Code Block, Collapsible** and Shimmer. Model Selector and Stack Trace are not used.

For each pattern, fetch its page's `.md` (https://ui.shadcn.com/docs/ai-elements/base/…). Add the shadcn components it uses with `pnpm dlx shadcn@latest add <name>` in `packages/ui-core`, as in phase 2. Copy the pattern into `src/components/ai/`, and fix only its imports to the `ui-core` paths. Add Cypher to Code Block's highlighter list; load only the languages used (Cypher, JSON), not Shiki's full bundle. Leave Streamdown's Mermaid and KaTeX plugins out. Record each new package (expected: `streamdown`, `shiki`, `motion`) with its size.

- [ ] **Step 3: The drawer**

`StudioSidebar` changes to `collapsible="offcanvas"`. Remove the icon rail menu. Add a top-bar toggle (lucide `PanelLeft`) at the left of the top bar, with the tooltip "Show or hide the sidebar ⌘B". Keep `sidebarStartsOpen` and its stored choice.

- [ ] **Step 4: Check the size**

Run: `pnpm build`, then compare `packages/view/dist/*.html` and `packages/studio/dist/app/index.html` with `main`.
Expected: the view HTML is unchanged in size, within ±1 KB. Record the studio HTML's growth in the report.

- [ ] **Step 5: Run all tests and commit**

Run: `pnpm typecheck && pnpm test`
Expected: PASS.

```bash
git commit -m "feat(ui-core): AI Elements; studio sidebar as a drawer"
```

---

### Task 7: The assistant panel

**Files:**
- Create: `packages/studio/src/app/components/assistant-panel.tsx`, `packages/studio/src/app/components/tool-step.tsx`, `packages/studio/src/app/chat.ts`
- Modify: `packages/studio/src/app/App.tsx`, `packages/studio/src/app/components/query-tab.tsx`, `packages/studio/src/app/components/results.tsx` (the graph selection, through `ResultView`'s `onSelect`), `packages/studio/src/app/components/connection-bar.tsx` (the Assistant button), `packages/ui-core/src/components/code-editor.tsx` (an `onSelectionChange` callback, for the selection chip), `packages/studio/src/app/api.ts`, `packages/studio/package.json`
- Test: `packages/studio/test/chat.test.ts`

**Interfaces:**
- Consumes:
  - `ChatBody`, `ChatContext` and the `suggest_query` output from Task 4;
  - `OpenTab` from `App.tsx`, the same call history uses: a click opens a new tab, and Alt-click replaces the draft.
- Produces, in `chat.ts`, pure and tested:
  - `contextFor(tab, selection): ChatContext`, which builds the context from the active tab and the graph selection;
  - `chips(context): { key: keyof ChatContext; label: string }[]`;
  - `withoutChip(context, key): ChatContext`;
  - `stepOf(toolPart): { state: "running" | "done" | "failed"; title: string }`, with the titles of the UX note's §8.4. A tool output of the form `{ error }` is `failed`: the server reports database errors that way.

- [ ] **Step 1: Write the failing tests**

In `chat.test.ts`:
- `contextFor takes the draft, the editor selection, the node and the last error`.
- `an empty draft gives no draft chip`.
- `withoutChip removes one field`.
- `a tool output with an error is a failed step`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @mcp-graph-explorer/studio test`
Expected: the new tests fail.

- [ ] **Step 3: Implement the panel**

- **Wiring.** `useChat` uses `new DefaultChatTransport({ api: "/api/chat", headers: { "X-Studio-Token": token }, body: () => ({ connectionId, context }) })`. Check the v7 transport options in `node_modules/ai/docs/04-ai-sdk-ui/21-transport.mdx`.
- **One chat per connection.** Keep a `Map<connectionId, Chat>` in `App` and pass the chat to `useChat`, so that switching the connection switches the thread, and a chat keeps its messages and its stream while the panel is closed or another connection is shown. Check in the v7 docs that `@ai-sdk/react` offers a `Chat` object for this; passing only an `id` may start the thread over. "New chat" replaces the connection's entry.
- **Layout.** The panel is the second panel of a horizontal `resizable` group with the main area: default 28, min `"320px"`, max 45, main min 40, kept with `useDefaultLayout({ id: "studio.assistant" })`. Open or closed is kept in `studio.assistantOpen`. Opening it in a window under 1280px wide closes the drawer. Alt+I and the top bar's Assistant button toggle it.
- **Context chips.** Defaults and removal as the UX note's §8.5: × removes a chip for the next question only.
- **Tool calls** render as collapsed `Tool` steps (`tool-step.tsx`).
- **`suggest_query`** renders as a Code Block with "Open in new tab" (through `OpenTab`, on the chat's connection, title "Assistant", `run: true`) and "Replace draft" (only when the active tab is on that connection; no run). With `writes: true`, on any connection, it shows Task 5's "Not run: this query changes data…" note and only "Open in new tab", which then does not run. With `params`, it shows Task 5's parameters note.
- **Stop** calls the chat's `stop()`. There is also a counter of tool calls out of `maxToolCalls`.
- **Errors.** A JSON error before streaming (`AI_NOT_CONFIGURED`, `PASSWORD_REQUIRED`) shows Task 5's wording, with the server's message verbatim and an "AI settings" button. `PASSWORD_REQUIRED` goes through the existing password prompt, as other calls do, and the question is sent again after it. An error in the stream (a refused key, a provider error) shows its text in an `alert` with "Retry". With no AI settings at all (`GET /api/ai`), the panel shows the "Set up the assistant" state instead of the Suggestions.
- **Stopped.** After `stop()`, the reply ends with "Stopped."; the cap note comes from the server.
- **"Explain"** in a failed query's alert, and **"Plan"** in the editor's action row, open the panel and send a fixed prompt with their own context, ignoring the chips. Task 5 gives the wording. "Plan" is hidden when the connection's dialect shows no plans (Relate), and on Memgraph its prompt asks for EXPLAIN, as Memgraph cannot PROFILE inside a transaction.
- **Write connections.** The panel shows the read-only line from Task 5.

- [ ] **Step 4: Run all tests and commit**

Run: `pnpm typecheck && pnpm test && pnpm build`
Expected: PASS.

```bash
git commit -m "feat(studio): assistant panel"
```

---

### Task 8: The AI settings dialog

**Files:**
- Create: `packages/studio/src/app/components/ai-settings.tsx`
- Modify: `packages/studio/src/app/App.tsx`, `packages/studio/src/app/api.ts`, `packages/studio/src/app/components/connection-bar.tsx` (the palette entry)

**Interfaces:**
- Consumes: `GET`/`PUT /api/ai`, `DELETE /api/ai/key/:provider` and `GET /api/ai/models` from Task 3.

- [ ] **Step 1: Implement**

- The dialog opens from the panel's ⚙, from every "AI settings" button of Task 5's states, and from the command palette ("AI settings…" under Actions). Its wording is the UX note's §8.8.
- **The model.** A combobox from `popover` + `command`, not AI Elements' Model Selector, which takes no free text. The list loads when the provider changes or the Ollama address loses focus, and free text stays possible. A list that fails shows its `error` with "You can still type a model name." A model with `tools: false` shows Review Focus 5's warning.
- **The max tool calls** is a number field, 1–50; outside that range Save is disabled.
- **The subscription note** for Claude and ChatGPT links `https://console.anthropic.com/settings/keys` and `https://platform.openai.com/api-keys`.
- **The key field** is never filled from the server. It shows where the key is (`keychain`, `session`, `env`, `none`), with "Forget" for a stored key (keychain or session). An empty field on Save keeps the current key.
- After a save, a key that was meant to be remembered but landed in the session gets the same toast as connection passwords ("Could not use the keychain…").

- [ ] **Step 2: Typecheck, build and commit**

Run: `pnpm typecheck && pnpm build`
Expected: PASS.

```bash
git commit -m "feat(studio): AI settings dialog"
```

---

### Task 9: The three databases, README, roadmap and UX review

**Files:**
- Modify: `packages/studio/test/studio.int.test.ts`, `README.md`, `docs/superpowers/specs/2026-12-20-studio-roadmap.md`

- [ ] **Step 1: The agent against the real databases**

Add one case per dialect: `<dialect>: the agent reads the schema, queries and cannot write`. It uses a scripted `MockLanguageModelV4` against a **write** connection. It calls `get_schema`, then `query_cypher` with `MATCH (n) RETURN count(n) AS c`, then `query_cypher` with `CREATE (:AgentProbe)`. Expected:
- a schema with labels;
- a count;
- a write-guard error;
- afterwards, `MATCH (n:AgentProbe) RETURN count(n)` returns 0.

Also: `<dialect>: a wrong password answers AUTH_FAILED`.

Run: `pnpm test:integration`
Expected: PASS on neo4j, memgraph and arcadedb.

- [ ] **Step 2: A real provider, if a key is there**

Add `packages/studio/test/agent.live.int.test.ts`. It is skipped unless `STUDIO_LIVE_AI=1` is set, together with `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or a reachable Ollama, so neither `pnpm test` nor a plain `pnpm test:integration` calls a paid API. It asks "How many nodes are there?" on the Relate example and expects a `suggest_query` output. Run it by hand with whatever is available, and report which providers ran.

- [ ] **Step 3: README**

Add:
- **AI configuration**: providers, keys and environment variables. A ChatGPT or Claude subscription is not an API key. For Ollama, say which models can call tools.
- **Security model, assistant**: the assistant only reads; keys stay in the server; there is a cap on tool calls and a timeout; what is sent to the provider (the schema, the query results the agent asks for, and the chat context).
- The new shortcut in the shortcut table.

- [ ] **Step 4: Roadmap**

Add one line under Phase 3 with the choices made: AI SDK 7, AI Elements, the providers, the agent read-only, the chat per connection in memory. Point to this plan.

- [ ] **Step 5: UX review in the browser**

Start the studio on port 7401 with a temp `GRAPH_EXPLORER_STUDIO_DIR`. Go through every flow and state of Task 5 against Ollama if it is running, otherwise against any key that is set. Do it at 1440×900 and 1024×700, in light and dark. Record GIFs `assistant-ask.gif`, `assistant-explain-error.gif` and `assistant-settings.gif`. If the window will not resize or the theme cannot be switched, say so in the report and do not claim it was checked. Fix small findings in one `fix(studio): assistant UX review` commit, and list the rest.

- [ ] **Step 6: Final check and commit**

Run: `pnpm build && pnpm typecheck && pnpm test && pnpm smoke && pnpm test:integration`
Expected: all PASS.

```bash
git commit -m "docs: assistant in README and roadmap; agent integration tests"
```

- [ ] **Step 7 (controller): the phase summary**

The controller, not the implementer, gives the user the summary the roadmap asks for: what was done, deviations, open questions, how to test by hand.

---

### Task 10: The ontology per connection, and `get_ontology` for the agent

The MCP server offers `get_ontology` when `GRAPH_ONTOLOGY` points at a file that says what the graph means (README, "Telling the model what the graph means"; `packages/core/src/ontology.ts`; `packages/server/src/server.ts`). The studio has several connections, each its own graph, so the file is set per connection. The user added this task on 2026-12-27.

**Files:**
- Modify: `packages/studio/src/api.ts`, `packages/studio/src/server/routes.ts` (settings schema), `packages/studio/src/server/agent/tools.ts`, `packages/studio/src/server/agent/instructions.ts`, `packages/studio/src/server/agent/agent.ts` if the tool set is built there, `packages/studio/src/app/components/connection-form.tsx`, `README.md`, `docs/superpowers/specs/2026-12-27-studio-ux-design.md`
- Test: `packages/studio/test/agent.test.ts`, `packages/studio/test/api.test.ts`

**Interfaces:**
- Consumes: `readOntology(path): OntologyFile` from `core`, which re-reads the file, caps it at 256 KB, and gives `format` as `"json"` or `"text"`.
- Produces:
  - Both kinds of `ConnectionSettings` (`bolt` and `relate`) gain `ontology?: string`, an absolute file path. Only the path is stored in `studio.json`, never the file's content. An empty string from the form is sent as absent, like `database`.
  - The agent tool `get_ontology()` is in the tool set **only** when the connection has `ontology`. It returns `{ source, modified, format, ontology }` exactly as the MCP server does: `ontology` is the parsed JSON when `format` is `"json"`, and the text otherwise. A read error goes back to the model as `{ error }`, like every other tool.
  - The tool description and the instructions sentence are copied from `packages/server/src/server.ts`:
    - the `get_ontology` description;
    - the `instructions` prefix: "Call get_ontology and get_schema before writing Cypher: get_schema gives the shape, get_ontology gives what the shape means, and several relationship types in this graph cannot be told apart by shape alone."
  - The `get_schema` description gains the same ontology clause as in the MCP server when the connection has one.

    Move the shared text into `core` as exported constants, for example `ONTOLOGY_TOOL_DESCRIPTION` and `ONTOLOGY_INSTRUCTION`, so the server and the studio cannot drift apart. The MCP server's behaviour and text must stay byte-identical.

- [ ] **Step 1: Write the failing tests**

In `agent.test.ts`, use `MockLanguageModelV4`:
- `without an ontology the agent has no get_ontology`: the tools the mock receives in its first call do not include `get_ontology`.
- `with an ontology the agent reads it`: write a temp JSON file and set `ontology` on the connection. The mock calls `get_ontology`, and the tool output's `ontology` equals the parsed file. The instructions the mock receives contain "Call get_ontology and get_schema".
- `a changed ontology file is read again`: change the file between two `get_ontology` calls in one run. The second output has the new content.
- `an ontology over 256 KB goes back to the model as an error`: the tool output has an `error` that mentions the limit.

In `api.test.ts`:
- `a connection keeps its ontology path, not the file`: `studio.json` contains the path and not a marker string from the file's content.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run packages/studio/test/agent.test.ts packages/studio/test/api.test.ts`
Expected: the new tests fail.

- [ ] **Step 3: Implement**

- **Form.** An optional field "Ontology file" for both connection kinds, with the description "A file that says what the graph's labels and relationships mean. The assistant reads it before writing Cypher." There is no file picker, because the browser cannot give a real path; the user types or pastes the path.
- **Saving.** On save, the server checks that the path exists and is a file (`statSync`). If not, it answers `INVALID_ARGUMENT` "No file at <path>.". The size is checked when the file is read, as in the MCP server.

- [ ] **Step 4: Docs**

- **README:** in the assistant section, a short paragraph that the assistant reads a connection's ontology file when one is set, pointing to "Telling the model what the graph means".
- **UX note:** add to §8 the form field and the fact that the assistant's step list shows "Read the ontology". Add that title to the tool titles in `chat.ts`, with its test.

- [ ] **Step 5: Run all tests and commit**

Run: `pnpm typecheck && pnpm test && pnpm smoke`
Expected: PASS. The MCP server's tests are unchanged and pass.

```bash
git commit -m "feat(studio): ontology per connection; get_ontology for the assistant"
```

---

### Task 11: The last successful query as a fallback suggestion

The live test in Task 9 found that small local models (gemma4:12b, qwen3.5:9b-mlx, qwen3:8b) read the graph and answer correctly, but never call `suggest_query`. The user then gets no query to open in a tab. The user chose this fallback on 2026-12-28, instead of forcing the tool call.

**Files:**
- Modify: `packages/studio/src/app/chat.ts`, `packages/studio/src/app/components/assistant-panel.tsx`, `docs/superpowers/specs/2026-12-27-studio-ux-design.md` (§8.4), and `README.md` (the warning Task 9 wrote about small models)
- Test: `packages/studio/test/chat.test.ts`

**Interfaces:**
- Produces: `fallbackQuery(parts): ViewQuery | undefined` in `chat.ts`. It takes the parts of one assistant message, in the shape `useChat` gives. It returns `undefined` when the message has a `suggest_query` tool part. Otherwise it returns the input of the **last** `query_cypher` part whose output has no `error`, as `{ answer_query: query, params }`. When there is none, it returns `undefined`.

- [ ] **Step 1: Write the failing tests**

In `chat.test.ts`:
- `fallbackQuery is the last query_cypher that worked`: two successful `query_cypher` parts give the second one's query.
- `fallbackQuery skips failed queries`: a later failed part (`output.error`) is passed over for the earlier one that worked.
- `fallbackQuery is undefined when the agent suggested a query`.
- `fallbackQuery is undefined without a successful query`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run packages/studio/test/chat.test.ts`
Expected: the new tests fail.

- [ ] **Step 3: Implement**

When an assistant message is **finished** (not while it streams) and `fallbackQuery` gives a query, render it below the answer with the same block and buttons as a suggested read query. The block's title is "Last query the assistant ran", in place of "Suggested query". "Open in new tab" runs it, as for a suggested read query. Nothing is run again in the panel. A message that has a suggestion shows only the suggestion.

Add the state to §8.4 with its wording. In the README, change the small-model warning to say that the panel then shows the last query the assistant ran.

- [ ] **Step 4: Run all tests and commit**

Run: `pnpm typecheck && pnpm test && pnpm build`
Expected: PASS.

```bash
git commit -m "feat(studio): show the last query the assistant ran when it suggests none"
```
