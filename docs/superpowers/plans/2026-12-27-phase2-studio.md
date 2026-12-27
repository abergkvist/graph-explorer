# Phase 2: Studio without AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npx mcp-graph-explorer studio` starts a local graph studio in the browser: several named connections (Neo4j, Memgraph, ArcadeDB, Relate), query tabs, history, saved queries, results side by side or in tabs, keyboard shortcuts and a schema browser. It works without an MCP host.

**Architecture:** A new private package `packages/studio` has two parts. `src/server` is a small `node:http` server on 127.0.0.1, built with `tsc` like `core`; it runs queries only through `core` (`runCypher`, `neighborhood`, `readNames`, `adapter.readSchema`, the guarded runners). `src/app` is a React shell on top of `ui-core`, built by Vite into one HTML file, which the server serves with a per-process token in it. The published `mcp-graph-explorer` package gets a `studio` subcommand: `server/src/index.ts` branches on `argv[2]` before it reads any MCP config. esbuild bundles the studio server, and `build.mjs` copies the built page, as it already does with the view.

**Tech Stack:** TypeScript 7 (strict), pnpm workspaces, vitest 5, `node:http`, zod 4 (already in the server bundle), React 19, Vite 8 + `vite-plugin-singlefile`, Tailwind 4, `ui-core`. New: the optional dependency `@napi-rs/keyring` for the OS keychain.

**Spec:** the Spote note "Kodagent-prompt: Graph Explorer – ui-core + fristående studio med AI (BYO-nyckel)" (https://spote.cloud/app/note/23255967-5582-48df-ba8e-0337554eac3d), section *Phase 2*, and *Safety requirements*. The repo copy `docs/superpowers/specs/2026-12-20-studio-roadmap.md` shortens phase 2 to one paragraph. Task 11 replaces that paragraph with the note's full phase 2 text.

## Global Constraints

- Node and pnpm come from nvm: start each shell with `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"`.
- Branch `feat/studio` from `main` (f13faae). Do not push, open a PR, publish to npm or merge without the user's approval.
- Baseline: `pnpm build && pnpm typecheck && pnpm test && pnpm smoke` pass on `main`. Record the test count before Task 1. Every task ends with all earlier tests passing.
- The studio adds **no** dialect, limit, write-guard or read-only logic of its own. Every query goes through a runner from `createRunner`/`createRelateRunner` (both already wrapped in `guardReads`) and through `core` functions.
- The server binds to `127.0.0.1` only. The default port is **7400**, not the note's suggested 7474, because `docker/compose.yaml` publishes Neo4j Browser on 7474.
- Passwords are never sent to the browser, never written to `studio.json` and never logged. They live in the server process, and in the OS keychain only when the user ticks "Remember".
- Write mode is opt-in per Bolt connection (`accessMode: "write"`, default `"read"`). Relate connections are always `"read"`, as in `server/src/config.ts`.
- `@mcp-graph-explorer/studio` is `"private": true` and a **devDependency** of `mcp-graph-explorer`, like `core` and `view`. `@napi-rs/keyring` goes in the server's `optionalDependencies` (so `build.mjs` keeps it external), and in the studio's.
- The MCP mode does not change: the same tools, the same view, the same behaviour without the `studio` argument.
- **The studio's UI is built from shadcn/ui** (the repo's `packages/ui-core/components.json`: new-york, neutral, CSS variables, lucide). Add components with `pnpm dlx shadcn@latest add <name>` run in `packages/ui-core`, so that they land in `ui-core/src/components/ui/` and both shells can use them. Export each from `ui-core/src/index.ts`. Do not hand-write a component that shadcn has, and add no other UI library. The packages that the generated components bring (e.g. `cmdk`, `react-resizable-panels`, `sonner`) are allowed, as `ui-core` dependencies. The views specific to the studio are compositions of these components in `packages/studio/src/app/components/`.
- Code, comments, docs and commit messages are in English. Write only necessary tests (no component tests; the studio's pure modules and its HTTP API are tested). Follow the repo's comment style: short comments that say why.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **DNS rebinding and CSRF.** A page on `evil.example` that resolves to 127.0.0.1, or that posts to `http://127.0.0.1:7400/api/...`, must get 403, even if it guesses the path. Task 4 pins this: wrong `Host` → 403 even with the right token; an `Origin` that is not the studio's own → 403; a missing or wrong token → 403; `GET /` with a wrong `Host` → 403, so the token cannot be read.
2. **A password leaks.** After a connection is created with a password, neither `GET /api/connections`, nor any error body, nor `studio.json` contains the password string. Task 5 asserts this.
3. **A write slips through on a read connection.** `POST /query` with `CREATE (n)` on a read connection must fail before the runner's inner `run` sees it. On a write connection, the same query must commit and the result must carry `meta.changes`. Task 1 (core) and Task 5 (API) pin both.
4. **A stale runner after an edit.** If a connection's URI, user, password or access mode is changed, the next query must use the new settings. The old driver must be closed, and must not keep running in read mode against a connection the user just set to write mode, or the other way round. Task 5 pins it: after a `PUT`, the runner factory is called again and the old runner's `close` was called.
5. **First start and a broken `studio.json`.** A missing file means first start: seed the bundled example (Relate) and save. A file that is not valid JSON must stop the studio with its path in the message, and must never be overwritten. Task 2 pins both. Also: a tab saved in `localStorage` whose connection has since been deleted moves to the first connection instead of crashing (Task 9, `restoreTabs`).

---

### Task 1: `runCypher` can write when asked

The studio's editor on a write connection must commit writes. Today `runCypher` always reads, and only `queryData` (model JSON) writes.

**Files:**
- Modify: `packages/core/src/query.ts`
- Test: `packages/core/test/core.test.ts` (in `describe("runCypher")`)

**Interfaces:**
- Produces: `runCypher(runner, adapter, input: CypherInput, options?: { write?: boolean }): Promise<GraphResult>`. With `write: true` and `runner.accessMode === "write"`, the answer query runs with `write = true`. Non-empty `run.changes` go to `result.meta.changes` (the field `ui-core`'s `writeNote` already reads). The context query and auto-connect always read. Without the option, the behaviour is unchanged, so the MCP callers need no edit.

- [ ] **Step 1: Write the failing tests** with the existing `fakeRunner` helper:
  - `"writes the answer query only when asked and allowed"`: a runner with `accessMode: "write"` whose `run` records its `write` argument and returns `changes: { nodesCreated: 1 }` when `write`. `runCypher(..., { answer_query: "CREATE (n) RETURN n" }, { write: true })` → the recorded calls are `[true]`, and `result.meta.changes` equals `{ nodesCreated: 1 }`.
  - `"reads when the runner is read-only, even if asked to write"`: `accessMode: "read"` → the recorded calls are `[false]` and `meta.changes` is undefined.
  - `"never writes the context query"`: with `context_query`, the recorded calls are `[true, false]`.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/core/test/core.test.ts -t runCypher`. Expected: the three new tests FAIL.
- [ ] **Step 3: Implement the option** in `query.ts`. Update the doc comment ("Only reads, unless asked to write…").
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS, the baseline count + 3.
- [ ] **Step 5: Commit** `feat(core): runCypher can write on a write connection when asked`.

---

### Task 2: `packages/studio` scaffold and the state file

**Files:**
- Create: `packages/studio/package.json`, `tsconfig.json` (app: copy of `view`'s), `tsconfig.server.json` (node: copy of `core`'s, `rootDir: src`, `outDir: dist`, `include: ["src/server", "src/api.ts"]`), `src/api.ts`, `src/server/paths.ts`, `src/server/store.ts`
- Test: `packages/studio/test/store.test.ts`

**Interfaces:**
- `package.json`: name `@mcp-graph-explorer/studio`, `private: true`, `type: module`. `exports`: `"./server"` → `./dist/server/index.js` + `.d.ts`; `"./api"` → `./src/api.ts` (types only, for the app). Scripts: `build`: `tsc -p tsconfig.server.json && vite build`; `typecheck`: `tsc -p tsconfig.server.json --noEmit && tsc -p tsconfig.json --noEmit`; `dev`: `vite build --watch`. Dependencies: `@mcp-graph-explorer/core`, `@mcp-graph-explorer/normalizer` (`workspace:*`), `zod`. `optionalDependencies`: `@napi-rs/keyring`. The devDependencies are the view's, plus `@mcp-graph-explorer/ui-core`.
- `src/api.ts` (types shared by server and app, no runtime code):
  ```ts
  export type AccessMode = "read" | "write";
  export type ConnectionSettings =
    | { kind: "bolt"; name: string; uri: string; user: string; database?: string; dialect: string; accessMode: AccessMode }
    | { kind: "relate"; name: string; store: string };
  /** `password` says where it is kept, never what it is. */
  export type Connection = ConnectionSettings & { id: string; password: "keychain" | "session" | "none" };
  export interface HistoryEntry { id: string; connectionId: string; query: ViewQuery; ranAt: string; error?: string }
  export interface SavedQuery { id: string; name: string; query: ViewQuery; connectionId?: string }
  export type ErrorCode = "FORBIDDEN" | "NOT_FOUND" | "INVALID_ARGUMENT" | "PASSWORD_REQUIRED" | "QUERY_FAILED";
  export interface ApiError { error: { code: ErrorCode; message: string } }
  ```
- `paths.ts`: `studioDir(env = process.env, platform = process.platform, home = os.homedir()): string`. It returns `env.GRAPH_EXPLORER_STUDIO_DIR` if set. Otherwise: `~/Library/Application Support/mcp-graph-explorer` on darwin, `%APPDATA%\mcp-graph-explorer` on win32, `$XDG_CONFIG_HOME` or `~/.config`, then `/mcp-graph-explorer`, elsewhere.
- `store.ts`: `openStore(dir: string, seed: ConnectionSettings[]): Store`, where
  ```ts
  interface Store {
    connections(): (ConnectionSettings & { id: string })[];
    saveConnection(settings: ConnectionSettings, id?: string): ConnectionSettings & { id: string }; // new id = crypto.randomUUID()
    deleteConnection(id: string): boolean;
    history(connectionId?: string): HistoryEntry[];          // newest first
    addHistory(entry: Omit<HistoryEntry, "id">): void;        // keeps the newest 200
    clearHistory(): void;
    saved(): SavedQuery[];
    saveQuery(query: Omit<SavedQuery, "id">): SavedQuery;
    deleteQuery(id: string): boolean;
  }
  ```
  The file is `<dir>/studio.json` with `{ version: 1, connections, history, saved }`. It is read once at open, and every change is written as a temporary file plus `rename`, so that a crash cannot leave half a file. The directory is created with mode `0o700`.

- [ ] **Step 1: Create the package** and run `pnpm install`. Check that the scaffold typechecks with an empty `src/server/index.ts`.
- [ ] **Step 2: Write the failing tests** in `store.test.ts`, each in its own `mkdtemp` directory:
  - `"seeds the connections on first start and saves them"`: `openStore(dir, [example])` → `connections()` has one entry with `kind: "relate"`, and `studio.json` exists.
  - `"keeps what was saved across opens"`: save a bolt connection, a query and a history entry, open again → all three are there, and the seed is not added a second time.
  - `"refuses a file that is not JSON and leaves it alone"`: write `"{oops"` → `openStore` throws a message that contains the file path. The file still reads `"{oops"`.
  - `"keeps the newest 200 history entries"`: add 205 → `history().length === 200`, and `history()[0]` is the last one added.
  - `"filters history by connection"`.
  - `studioDir`: one `it` with a table of the four cases (env override, darwin, win32, XDG/default).
- [ ] **Step 3: Run** `pnpm exec vitest run packages/studio/test/store.test.ts`. Expected: FAIL (no module).
- [ ] **Step 4: Implement `paths.ts` and `store.ts`.**
- [ ] **Step 5: Run** the tests again. Expected: PASS. `pnpm typecheck` passes.
- [ ] **Step 6: Commit** `feat(studio): package scaffold and the studio.json store`.

---

### Task 3: Passwords: keychain if possible, else the session

**Files:**
- Create: `packages/studio/src/server/secrets.ts`
- Test: `packages/studio/test/secrets.test.ts`

**Interfaces:**
- `createSecrets(load?: () => Promise<KeyringModule>): Secrets`, where
  ```ts
  interface Secrets {
    get(id: string): Promise<string | undefined>;  // session first, then the keychain
    set(id: string, password: string, remember: boolean): Promise<"keychain" | "session">;
    delete(id: string): Promise<void>;              // both places
    where(id: string): Promise<"keychain" | "session" | "none">;
  }
  ```
- The default `load` is a dynamic `import("@napi-rs/keyring")`, with the service name `"mcp-graph-explorer"` and the connection id as the account, as `relate-runner.ts` loads Relate. If loading or a keychain call fails, `set` with `remember` falls back to `"session"`, `get` acts as if nothing is stored, and the studio keeps working. Cache `where` from what `set` and `get` learned, so that `GET /api/connections` does not query the keychain for every connection.

- [ ] **Step 1: Write the failing tests** with a fake keyring module (an in-memory `Entry` class):
  - `"remembers in the keychain when asked"`: `set(id, "pw", true)` → `"keychain"`. A **new** `createSecrets` with the same fake returns `"pw"` from `get` (it survives a restart).
  - `"keeps it for the session only when not asked to remember"`: `set(id, "pw", false)` → `"session"`, and the fake keychain stays empty.
  - `"falls back to the session when the keychain cannot be loaded"`: `load` rejects → `set(id, "pw", true)` resolves `"session"`, and `get` returns `"pw"`.
  - `"delete forgets both"`.
- [ ] **Step 2: Run** the tests and see them FAIL.
- [ ] **Step 3: Implement `secrets.ts`.** Add `@napi-rs/keyring` to the studio's and the server's `optionalDependencies`, then run `pnpm install`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): keep passwords in the OS keychain or the session`.

---

### Task 4: HTTP server: Host check, token, Origin, JSON errors

**Files:**
- Create: `packages/studio/src/server/http.ts`
- Test: `packages/studio/test/http.test.ts`

**Interfaces:**
- `createHttpServer(options: { token: string; html: () => string; routes: Route[] }): http.Server`, where
  ```ts
  type Route = { method: "GET" | "POST" | "PUT" | "DELETE"; path: string /* e.g. "/api/connections/:id/query" */;
    handle(request: { params: Record<string, string>; query: URLSearchParams; body: unknown }): Promise<unknown> };
  class ApiFailure extends Error { constructor(readonly code: ErrorCode, message: string) }
  ```
- Every request: the `Host` header must be `127.0.0.1:<port>` or `localhost:<port>`, where `<port>` is the port the server is listening on. Otherwise 403, also for `GET /`.
- `GET /` serves `html()` with `%STUDIO_TOKEN%` replaced by the token. Headers: `Cache-Control: no-store`, `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'`. The single-file build needs `'unsafe-inline'`.
- `/api/*`: an `X-Studio-Token` header equal to the token, compared with `crypto.timingSafeEqual`. If an `Origin` header is present, it must be `http://<Host>`. Request bodies must be `Content-Type: application/json`, at most 1 MB. Otherwise 403 (415 for a wrong content type, 413 for a body that is too large).
- Answers: a handler's return value as JSON with 200, or 204 for `undefined`. An `ApiFailure` gives `{ error: { code, message } }` with FORBIDDEN 403, NOT_FOUND 404, INVALID_ARGUMENT 400, PASSWORD_REQUIRED 401, QUERY_FAILED 422. A `ZodError` gives INVALID_ARGUMENT. Any other error gives QUERY_FAILED with its message: database errors are worth showing to the user, as they are to the model in `server.ts`. Unknown paths give NOT_FOUND.

- [ ] **Step 1: Write the failing tests.** Listen on port 0. Use `node:http` `request` for the cases that need a custom `Host` (fetch cannot set it), and `fetch` for the rest:
  - `"serves the page with the token, and only to its own host"`: `GET /` → 200, and the body contains the token. With `Host: evil.example:<port>` → 403, and the body does not contain the token.
  - `"rejects API calls without the right token"`: none → 403, wrong → 403, right → 200.
  - `"rejects a rebound host even with the token"`.
  - `"rejects a foreign Origin"`: `Origin: http://evil.example` → 403. `Origin: http://127.0.0.1:<port>` → 200.
  - `"maps failures to codes"`: a route that throws `new ApiFailure("PASSWORD_REQUIRED", "…")` → 401 with `{ error: { code: "PASSWORD_REQUIRED" } }`. A route that throws `new Error("syntax")` → 422 with QUERY_FAILED and `"syntax"`.
  - `"needs a JSON body"`: a POST with `text/plain` → 415.
- [ ] **Step 2: Run** the tests and see them FAIL.
- [ ] **Step 3: Implement `http.ts`.** Match paths by splitting on `/`, with `:name` segments as params. Do not add a router package.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): local HTTP server with Host, Origin and token checks`.

---

### Task 5: The API routes

**Files:**
- Create: `packages/studio/src/server/routes.ts`, `packages/studio/src/server/connections.ts`
- Test: `packages/studio/test/api.test.ts`

**Interfaces:**
- Consumes: `Store` (Task 2), `Secrets` (Task 3), `createHttpServer`, `Route`, `ApiFailure` (Task 4), `runCypher(…, { write })` (Task 1), and from `core`: `createRunner`, `createRelateRunner`, `adapterFor`, `dialects`, `neighborhood`, `applyLimits`, `readNames`, `LIMITS`.
- `connections.ts`: `createConnections(store, secrets, makeRunner = defaultMakeRunner): Connections`, where
  ```ts
  interface Connections {
    list(): Promise<Connection[]>;
    save(settings: ConnectionSettings, id?: string, password?: { value: string; remember: boolean }): Promise<Connection>;
    remove(id: string): Promise<void>;
    setPassword(id: string, password: string, remember: boolean): Promise<Connection>;
    /** The open runner, made on first use; throws ApiFailure NOT_FOUND or PASSWORD_REQUIRED. */
    use(id: string): Promise<{ runner: QueryRunner; adapter: DialectAdapter; settings: ConnectionSettings }>;
    closeAll(): Promise<void>;
  }
  type MakeRunner = (settings: ConnectionSettings, password: string) => QueryRunner;
  ```
  `defaultMakeRunner` turns `bolt` settings into `createRunner({ uri, user, password, database, dialect, accessMode })`, and `relate` settings into `createRelateRunner(store)`. Runners are cached per id. `save`, `remove` and `setPassword` close and drop the cached runner. `use` throws PASSWORD_REQUIRED for a bolt connection with a non-empty `user` and no known password (Memgraph without auth has `user: ""`). `save` rejects a `dialect` that is not in `dialects`, and forces Relate to read (there is no `accessMode` field).
- `routes.ts`: `studioRoutes(connections: Connections, store: Store): Route[]`, with zod schemas for every body:

  | Method and path | Body | Answer |
  |---|---|---|
  | `GET /api/connections` | | `Connection[]` |
  | `POST /api/connections` | `{ settings, password?, remember? }` | `Connection` |
  | `PUT /api/connections/:id` | `{ settings, password?, remember? }` (no `password` keeps the old one) | `Connection` |
  | `DELETE /api/connections/:id` | | 204, and the password is deleted too |
  | `POST /api/connections/:id/password` | `{ password, remember }` | `Connection` |
  | `GET /api/connections/:id/names` | | `SchemaNames` (`readNames`) |
  | `GET /api/connections/:id/schema` | | `SchemaData` (`runner.run("RETURN 1")`, then `adapter.readSchema(runner)`) |
  | `POST /api/connections/:id/query` | `{ query: ViewQuery }` | `GraphResult` (`runCypher(…, { write: settings.accessMode === "write" })`); adds a history entry, also on failure, with `error` |
  | `POST /api/connections/:id/expand` | `{ nodeId }` | `GraphResult` (`applyLimits(neighborhood(…, LIMITS.maxExpandEdges))`); NOT_FOUND if the node is gone |
  | `GET /api/history?connectionId=` | | `HistoryEntry[]` |
  | `DELETE /api/history` | | 204 |
  | `GET /api/saved` / `POST /api/saved` / `DELETE /api/saved/:id` | `{ name, query, connectionId? }` | `SavedQuery[]` / `SavedQuery` / 204 |

- [ ] **Step 1: Write the failing tests.** The whole server runs on port 0 with a temporary store, the fake keyring from Task 3, and a `makeRunner` that returns a fake `QueryRunner` wrapped in `core`'s `guardReads`, so that the real guard is in the path. The fake records each `run(cypher, …, write)` and each `close`:
  - `"never returns or stores a password"`: POST a bolt connection with `password: "s3cret-pw"` and `remember: false`. The bodies of the list, of the POST and of a failing query do not contain `"s3cret-pw"`, and neither does `studio.json`. The list shows `password: "session"`.
  - `"asks for a password it does not have"`: a bolt connection with `user: "neo4j"` and no password → query → 401 PASSWORD_REQUIRED. After `POST …/password` → 200.
  - `"rejects a write on a read connection before it reaches the database"`: `CREATE (n) RETURN n` → 422, and the message contains `"read-only"`. The fake's inner `run` was never called with that text.
  - `"commits a write on a write connection"`: `accessMode: "write"` → 200, and `meta.changes` is set. The fake saw `write === true`.
  - `"uses new settings after an edit"`: query (runner A made), PUT a changed URI, query → `makeRunner` was called twice, and A's `close` was called.
  - `"records history, failures too"`: a successful and a failing query → `GET /api/history` has two entries, newest first, and the failing one has an `error`.
  - `"saves and deletes queries"`.
  - `"rejects an unknown dialect"`: → 400 INVALID_ARGUMENT.
- [ ] **Step 2: Run** the tests and see them FAIL.
- [ ] **Step 3: Implement `connections.ts` and `routes.ts`.**
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): API for connections, queries, schema, history and saved queries`.

---

### Task 6: `mcp-graph-explorer studio` and packaging

**Files:**
- Create: `packages/studio/src/server/index.ts`, `packages/studio/index.html`, `packages/studio/vite.config.ts`, `packages/studio/src/app/main.tsx` (a placeholder that shows "Studio" until Task 8)
- Modify: `packages/server/src/index.ts`, `packages/server/build.mjs`, `packages/server/package.json`, `packages/server/test/smoke.mjs`
- Test: `packages/studio/test/cli.test.ts`

**Interfaces:**
- `parseStudioArgs(argv: string[]): { port: number; open: boolean }`: `--port <n>` (0–65535; default 7400), `--no-open`. Anything else throws with a usage line.
- `startStudio(options: { argv: string[]; html: () => string; exampleStore: string }): Promise<{ url: string; close(): Promise<void> }>`. It opens the store in `studioDir()`, seeded with `{ kind: "relate", name: "Example: trains", store: exampleStore }`, makes the token with `randomBytes(32).toString("base64url")`, and listens on `127.0.0.1`. It prints `graph-explorer studio: <url>` on stdout, and opens the browser unless `--no-open` (`open` on darwin, `cmd /c start ""` on win32, `xdg-open` elsewhere; a failure to open only logs). `EADDRINUSE` exits with `Port <n> is in use. Start with --port <other>.` SIGINT and SIGTERM close the runners.
- `server/src/index.ts`: wrap today's top level in `serveMcp()`, and add before it:
  ```ts
  if (process.argv[2] === "studio") await import("@mcp-graph-explorer/studio/server").then(({ startStudio }) =>
    startStudio({ argv: process.argv.slice(3), html: () => readFileSync(new URL("./studio.html", import.meta.url), "utf8"), exampleStore: fileURLToPath(new URL("./example.rl", import.meta.url)) }));
  else serveMcp();
  ```
  Keep the "not built" fallback page, as `viewHtml` has one.
- `index.html` carries `<meta name="studio-token" content="%STUDIO_TOKEN%">`. `vite.config.ts` is the view's config (singlefile, `dedupe`, `license`) without `__APP_VERSION__`.
- `build.mjs` copies `../studio/dist/index.html` → `dist/studio.html` and `../studio/dist/licenses.md` → `dist/studio-licenses.md`. Add `@mcp-graph-explorer/studio: workspace:*` to the server's devDependencies.

- [ ] **Step 1: Write the failing test** `cli.test.ts`, as one `it` with a table: `[]` → `{ port: 7400, open: true }`; `["--port", "0", "--no-open"]` → `{ port: 0, open: false }`; `["--port", "x"]` throws; `["--bogus"]` throws.
- [ ] **Step 2: Run it** and see it FAIL. Then implement `parseStudioArgs`, `startStudio`, the page skeleton and the server branch. Run it again: PASS.
- [ ] **Step 3: Extend `smoke.mjs`.** After the MCP check, start the installed bin with `studio --port 0 --no-open` and `GRAPH_EXPLORER_STUDIO_DIR` set to a temporary directory. Read the URL from stdout. Check that `GET /` → 200 and the page contains a 43-character token, that `GET /api/connections` without the token → 403, and that with the token it lists `Example: trains`. Then kill the process.
- [ ] **Step 4: Run** `pnpm build && pnpm test && pnpm smoke`. Expected: all pass. The MCP part of the smoke test is unchanged.
- [ ] **Step 5: Commit** `feat: mcp-graph-explorer studio starts the local studio`.

---

### Task 7: UX design for the studio

Before the UI is built, decide how it looks and behaves, so that Tasks 8–10 build from one design and do not invent it piecemeal. Use the `frontend-design` skill. The goal from the note sets the bar: clearly better to work in than Memgraph Lab and ArcadeDB Studio.

**Files:**
- Create: `docs/superpowers/specs/2026-12-27-studio-ux-design.md`
- Modify: this plan's Tasks 8–10, only where the design changes a decision in them (say so in the commit message)

**Interfaces:**
- Produces: the design note, which Tasks 8–10 and the review in Task 11 refer to. It contains:
  1. **Layout,** as an ASCII wireframe at about 1440×900 and at 1024×700. It covers the top bar, the sidebar, the query tabs, the editor and the results. It decides which parts can be resized (shadcn `resizable`) or collapsed (shadcn `sidebar`), their default and minimum sizes, and what is kept across reloads.
  2. **shadcn component map:** for each studio view, the shadcn components it is built from (e.g. `sidebar`, `resizable`, `command` for the connection switcher and Alt-K, `dialog`, `tooltip`, `kbd`, `scroll-area`, `dropdown-menu`, `checkbox`, `label`, `alert`, `sonner`, `empty`), and the list to add with the shadcn CLI.
  3. **The four main flows,** step by step with what the user sees:
     - first start: from the example connection to adding one's own database;
     - writing and running a query, including run selection;
     - comparing two results;
     - finding and reusing an earlier query.
  4. **States:**
     - first start;
     - no connections;
     - an unreachable database;
     - a password asked for;
     - an empty schema;
     - loading (a query, the schema);
     - a query error;
     - no rows;
     - a cut result;
     - write mode;
     - a committed write.
     Each state gets its wording, in English as the UI, and the component that shows it.
  5. **Write mode:** how it is shown everywhere it matters (switcher, tab, editor, result), so that it cannot be missed and does not look like an error in read mode.
  6. **Keyboard:** the shortcut table, how the user discovers it (`kbd` in tooltips and menus, and a shortcut list reached from the top bar), the focus order and how to move between the sidebar, the editor and the results with the keyboard.
  7. **Density and type:** sizes for the editor, table and sidebar, from the existing `ui-core` tokens. No new colours outside `--destructive` for write mode.

- [ ] **Step 1: Read the existing UI.** Read `ui-core` (`result-view.tsx`, `toolbar.tsx`, `query-panel.tsx`, `styles.css`) and open the fixtures page (`pnpm --filter @mcp-graph-explorer/ui-core dev`, `/?fixture=graph`), so that the studio extends what is there.
- [ ] **Step 2: Write the design note** with the seven parts above.
- [ ] **Step 3: Check it against the plan.** Each state and flow must map to a task (8, 9 or 10) that builds it. Update those tasks' interface blocks where the note decides differently. For example, if the connection switcher becomes a `command` popover instead of a `Select`, Task 8 must say so.
- [ ] **Step 4: Stop for the user's approval** of the design note before Task 8. Show the wireframes and the decisions that change the plan.
- [ ] **Step 5: Commit** `docs: studio UX design`.

---

### Task 8: App shell: API client, connections and schema browser

**Files:**
- Create: `packages/studio/src/app/api.ts`, `src/app/App.tsx`, `src/app/styles.css`, `src/app/components/connection-bar.tsx`, `src/app/components/connection-form.tsx`, `src/app/components/password-prompt.tsx`, `src/app/components/schema-browser.tsx`
- Modify: `packages/studio/src/app/main.tsx`

**Interfaces:**
- `api.ts`: `class ApiCallError extends Error { code: ErrorCode }`, and one typed function per route in Task 5 (`listConnections`, `saveConnection`, `deleteConnection`, `setPassword`, `names`, `schema`, `runQuery`, `expand`, `history`, `clearHistory`, `savedQueries`, `saveQuery`, `deleteSavedQuery`). All of them read the token once from `meta[name=studio-token]` and send it as `X-Studio-Token`.
- `styles.css`: `@import "@mcp-graph-explorer/ui-core/styles.css"; @source ".";`, as in the view. The theme follows `prefers-color-scheme` and toggles `.dark` on `<html>`.
- Layout, as in the design note (`docs/superpowers/specs/2026-12-27-studio-ux-design.md` §1): a top bar, a left shadcn `sidebar` (`collapsible="icon"`, 16rem, a rail of three icons when collapsed; panels *Schema* · *History* · *Saved* in `tabs`, the panel kept in `localStorage` `"studio.sidebarTab"`; history and saved come in Task 10) and the main area (Task 9). The top bar keeps an empty slot at its right end for phase 3. Mount one `Toaster` (`sonner`) and one `TooltipProvider`. Everything (switcher, schema, history, write-mode display) follows the **active tab's** connection.
- **Connection switcher:** a `popover` with a `command` palette (not a `Select`). Its trigger shows the active tab's connection name, dialect and access mode as a `Badge`: **"Read-only"** (outline) or **"Write mode"** (destructive). The palette has three groups: *Connections* (name, dialect, a destructive "Write" badge; choosing one sets the active tab's connection), *Open tabs* (filled in by Task 9; choosing one activates it) and *Actions* ("New connection…", "Edit <name>…", "Keyboard shortcuts"). Next to the trigger, an edit icon button. The trigger's DOM id is `connection-switcher`; Task 9's Alt-K opens the palette. A write connection also gets a 2px `--destructive` top border on the whole app. The line "Write mode: queries can change and delete data" is shown once, above the editor (Task 9), not under the bar.
- **Connection form** (dialog): kind (Bolt / Relate store), name, URI, user, password (type `password`, empty = keep), "Remember in keychain" checkbox, database, dialect (from a fixed list of `neo4j`, `memgraph`, `arcadedb`, `relatedb`; the server is the authority), access mode with "Write" behind an explicit checkbox labelled "Allow writes on this connection" (for Relate, no checkbox but the line "Relate stores are read-only."). Built from `dialog` and `field`. An empty database field is sent as absent, not `""`. Delete is in the form, and asks once with an `alert-dialog`. After saving, the active tab moves to the connection and a toast says "Added <name>".
- **Password prompt:** a dialog opened by any call that fails with `PASSWORD_REQUIRED`. It calls `setPassword`, then retries the call. A failed retry shows its message in an `alert` inside the dialog, which stays open. Wording in the design note §4.
- **Schema browser:** `schema(connectionId)` → labels sorted by count with their count, properties with types and the `unique`/`indexed` mark, and outgoing relationship types (`-[:TYPE]->(:Target) ×count`). Clicking a label opens a new query tab with `MATCH (n:<written label>) RETURN n LIMIT 25` **and runs it**, and a relationship type does the same with `MATCH p=()-[:<TYPE>]->() RETURN p LIMIT 25`, through the `openTab` callback from Task 9 (with a `run` flag). A "Refresh" button reloads; Task 9 also reloads it after a write. Loading shows a `skeleton`, no labels an `empty`, and a failure an `alert` "Can't reach <name>" with "Retry" and "Edit connection" (design note §4).
- **First start and no connections:** the welcome banner (`alert`, dismissed in `localStorage` `"studio.welcomeDismissed"`, or gone once a connection is added) and the `empty` state "No connections", worded as in the design note §4.

- [ ] **Step 1: Add the shadcn components** that the design note's component map lists (`sidebar resizable command popover dialog alert-dialog tooltip kbd scroll-area checkbox field alert sonner empty skeleton spinner toggle-group`), with the shadcn CLI in `packages/ui-core`, and export them. Replace `next-themes` in the generated `sonner.tsx` with a `theme` prop. Run `pnpm build`, and check that the MCP view's built HTML has not grown by more than the CSS the new components' classes add. The view does not import them, so they must not end up in its JavaScript.
- [ ] **Step 2: Implement** the files above, following the design note: its layout, states, wording and component map.
- [ ] **Step 3: Verify by hand.** Start Neo4j (`docker compose -f docker/compose.yaml up -d neo4j neo4j-seed`), then run `pnpm build && node packages/server/dist/index.js studio --port 7401` with `GRAPH_EXPLORER_STUDIO_DIR` set to a temporary directory. Check the following:
  - The example connection lists its labels.
  - Add `bolt://127.0.0.1:7687`, `neo4j` / `graphexplorer`, without "Remember". Its schema loads.
  - Restart the studio. Opening the schema asks for the password.
  - Switch the connection to write mode. The badge and the border appear.
  - Stop Neo4j: the schema shows "Can't reach …" with Retry.
- [ ] **Step 4: Run** `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): connections, access mode display and schema browser`.

---

### Task 9: Query tabs, results side by side or in tabs, shortcuts

**Files:**
- Create: `packages/studio/src/app/tabs.ts`, `src/app/shortcuts.ts`, `src/app/components/query-tabs.tsx`, `src/app/components/query-tab.tsx`, `src/app/components/results.tsx`
- Modify: `packages/ui-core/src/components/code-editor.tsx` (run selection), `packages/studio/src/app/App.tsx`
- Test: `packages/studio/test/tabs.test.ts`, `packages/studio/test/shortcuts.test.ts`

**Interfaces:**
- `ui-core` `CodeEditor`: a new optional prop `onRunSelection?(text: string): void`, bound to `Shift-Mod-Enter` in the same `Prec.highest` keymap. It gets the main selection's text, or the whole document if the selection is empty. The view does not pass it, so the MCP view is unchanged.
- `tabs.ts` (pure, tested):
  ```ts
  interface QueryTab { id: string; title: string; connectionId: string; draft: string }
  interface TabsState { tabs: QueryTab[]; activeId: string }
  type TabAction =
    | { type: "open"; connectionId: string; draft?: string; title?: string }
    | { type: "close"; id: string } | { type: "activate"; id: string } | { type: "activateIndex"; index: number }
    | { type: "edit"; id: string; draft: string } | { type: "setConnection"; id: string; connectionId: string };
  function tabsReducer(state: TabsState, action: TabAction): TabsState;
  /** From localStorage "studio.tabs"; drops what cannot be read, moves tabs of deleted connections to `fallback`. */
  function restoreTabs(saved: string | null, connectionIds: string[], fallback: string): TabsState;
  ```
  Closing the last tab opens an empty one, so there is always a tab. Closing the active tab activates its right neighbour, or the left one if there is none. `title` defaults to "Query <n>". The state is saved to `localStorage` on every change; drafts hold no secrets.
- Results live in React state per tab (`Map<tabId, ShownResult[]>`), not in `localStorage`. `ShownResult = { id: string; query: ViewQuery; connectionName: string; ranAt: string; result: GraphResult }`. A tab keeps the newest **4**. Each result has a close button.
- `results.tsx`: a layout switch, *Tabs* or *Side by side*, kept per app in `localStorage` `"studio.resultLayout"`. Tabs shows one `ResultView` and a strip of result titles (time and the first line of the query). Side by side shows all results in a CSS grid with `grid-auto-flow: column`, one column each, every column a `flex flex-col min-h-0` box with its own `ResultView`. Use `toggle-group` for the switch and `tabs` for the strip. The columns are `grid-auto-columns: minmax(360px, 1fr)` and scroll sideways; each has a title line (time, connection, first line of the query, the full query in a tooltip), and a new result is scrolled into view. Titles show the connection whenever a tab's results come from more than one. Each `ResultView` gets `expandNode={(id) => api.expand(connectionId, id)}`, `theme`, and in `actions` a close button. A write result shows `writeNote` through `ResultView`, as it does now. A tab without results shows the `empty` "Run a query".
- Layout: the editor and the results are a vertical `resizable` group (35 % / 65 %, minimum 15 % / 30 %, `autoSaveId="studio.split"`). The studio's editor is 13px (`.studio-editor .cm-editor`), the view's stays 12px. Query tabs are `tabs` with the close button as a sibling of each trigger; a tab on a write connection has a `PenLine` icon in `text-destructive`.
- `query-tab.tsx`: `CodeEditor` with `names` from `api.names(connectionId)`, reloaded after a run whose text matches the same write test as `QueryPanel` uses. A Run button shows `⌘↵` ("Running…" with a `spinner` while busy), and uses the `destructive` variant on a write connection; the tab's connection comes from the connection switcher. `onRun` runs the draft, `onRunSelection` runs the selection; both call `api.runQuery(connectionId, { answer_query })`. Errors show under the editor in a destructive `alert` (`role="alert"`), with the server's message verbatim. On a write connection, the line "Write mode: queries can change and delete data" (h-7, `text-destructive`, no background) sits above the editor; this is the only place it appears. After a run that matches the write test, the schema reloads too.
- `shortcuts.ts` (pure, tested): `shortcutFor(event: Pick<KeyboardEvent, "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">, mac: boolean): Shortcut | undefined`, with `type Shortcut = { type: "newTab" } | { type: "closeTab" } | { type: "tab"; index: number } | { type: "switchConnection" }`. Alt+N → newTab, Alt+W → closeTab, Alt+K → switchConnection (opens the palette), each with no Ctrl or Meta. Tab index 0…8 is **Ctrl+1…9 on macOS** (no Alt, Meta or Shift) and Alt+1…9 elsewhere (no Ctrl or Meta): on Swedish and German Mac layouts Option+digit types `@ $ | [ ] { }`, which Cypher needs. It matches on `event.code` (`KeyN`, `Digit1`) because Alt changes `event.key` on macOS. Browsers keep ⌘T/⌘W/Ctrl-Tab, so these do not use them. `App` listens on `window` in the capture phase and calls `preventDefault` on a match; going to a tab puts focus in its editor. Run and run-selection stay in CodeMirror. Show each shortcut in a `tooltip` with `kbd` on its button, and in the palette. The top bar's keyboard button and the palette's "Keyboard shortcuts" open the shortcut list (`dialog`, the table in the design note §6). The palette's *Open tabs* group lists the tabs.

- [ ] **Step 1: Write the failing tests:**
  - `tabs.test.ts`: `"always keeps one tab"`; `"activates the right neighbour when the active tab closes, else the left"`; `"activateIndex ignores an index past the end"`; `"restoreTabs moves tabs of deleted connections to the fallback"`; `"restoreTabs starts fresh from unreadable JSON"`.
  - `shortcuts.test.ts`: one `it` with a table: `{ code: "KeyN", altKey: true }` → newTab; `Digit3` + Alt, not mac → `{ type: "tab", index: 2 }`; `Digit3` + Ctrl, mac → `{ type: "tab", index: 2 }`; `Digit3` + Alt, mac → undefined; `KeyK` + Alt → switchConnection; `KeyN` + Alt + Meta → undefined; `KeyN` alone → undefined.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/studio/test` and see the new tests FAIL. Implement `tabs.ts` and `shortcuts.ts`, then run again: PASS.
- [ ] **Step 3: Implement** the `CodeEditor` prop and the components, and wire them into `App`.
- [ ] **Step 4: Verify by hand** against the example connection:
  - Two tabs on different connections keep their drafts across a reload.
  - Three runs give three results. Switch between Tabs and Side by side, and close one.
  - Shift-⌘↵ on a selected line runs only that line.
  - Alt+N, Alt+W, ⌃2 and Alt+K work while the editor has focus, and ⌥8 still types `[` with a Swedish layout.
  - Double-click expands a node.
  - Check the MCP view's editor still runs with ⌘↵ (`pnpm --filter @mcp-graph-explorer/view dev`).
- [ ] **Step 5: Run** `pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(studio): query tabs, results side by side or in tabs, shortcuts`.

---

### Task 10: History and saved queries in the sidebar

**Files:**
- Create: `packages/studio/src/app/components/history-panel.tsx`, `src/app/components/saved-panel.tsx`
- Modify: `packages/studio/src/app/App.tsx`, `src/app/components/query-tab.tsx` (a "Save" button)

**Interfaces:**
- Consumes: `api.history`, `api.clearHistory`, `api.savedQueries`, `api.saveQuery`, `api.deleteSavedQuery` (Task 8), and `openTab` / the `"edit"` action (Task 9).
- **History:** entries for the active connection, newest first: the time, the first line of the query, and a red mark with `error` as the title when it failed. Click → open it in a new tab, focus in its editor. Alt-click → put the query into the active tab's draft (a plain click never replaces a draft). A **"Filter history"** `input` narrows the list to queries containing the text. "Clear" asks once with an `alert-dialog`. The list reloads after every run.
- **Saved:** "Save" in a query tab opens a `popover` with a name `input` (default: the tab's title; Enter saves, toast "Saved “<name>”") and saves `{ name, query: { answer_query: draft }, connectionId }`. The list shows all saved queries, the active connection's first, then the others under "Other connections" marked by the connection's name, with a "Filter saved" `input`. Click → open in a new tab on the query's connection, or the active one if that connection is gone. Each entry has a delete button; deleting does not ask, but its toast "Deleted “<name>”" has "Undo", which saves it again. Empty states as in the design note §4.

- [ ] **Step 1: Implement** the two panels and the Save button.
- [ ] **Step 2: Verify by hand:**
  - Run two queries, one of them failing. Both are in History, and the failed one is marked.
  - Save a query, restart the studio, and it is still there. It opens in a new tab.
  - Clear the history.
- [ ] **Step 3: Run** `pnpm typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(studio): history and saved queries`.

---

### Task 11: The three databases, README, roadmap and UX review

**Files:**
- Create: `packages/studio/test/studio.int.test.ts`
- Modify: `README.md`, `docs/superpowers/specs/2026-12-20-studio-roadmap.md`

- [ ] **Step 1: Write `studio.int.test.ts`,** following `server/test/server.int.test.ts`'s table of the three docker databases (URI, user, password, database, dialect). For each one, through the real API on port 0:
  - Create the connection.
  - `GET /schema` has at least one label.
  - `POST /query` `MATCH (n) RETURN n LIMIT 5` returns nodes.
  - `POST /query` `CREATE (:StudioProbe)` on the read connection → 422.
  - A `MATCH (n:StudioProbe) RETURN count(n)` afterwards is `0`. This is the ArcadeDB case: the guard stops the write before the database can keep it.
- [ ] **Step 2: Run** `docker compose -f docker/compose.yaml up -d` and wait for the seeds, then `pnpm exec vitest run .int.test --no-file-parallelism`. Expected: PASS for all three databases, together with the earlier integration tests.
- [ ] **Step 3: Update the README:**
  - A short *Studio* section: what it is, `npx mcp-graph-explorer studio [--port 7400] [--no-open]`, where `studio.json` lives (and `GRAPH_EXPLORER_STUDIO_DIR`), and the shortcut table.
  - Under *Security*, a *Studio* subsection: 127.0.0.1 only, the Host/Origin/token checks, passwords in the keychain or the session only, the write guard and write mode per connection.
  - Under *Development*, the package list gains `studio`, plus how to work on it: `pnpm --filter @mcp-graph-explorer/studio dev` (watch build), then run the built server with `studio`.
- [ ] **Step 4: Replace the phase 2 paragraph** in the roadmap copy with the note's full phase 2 text (in English, as the note has it).
- [ ] **Step 6: UX review in the browser.** Use Claude in Chrome against the built studio, with Neo4j and the example connection. Record a GIF of each flow (`studio-<flow>.gif`).
  - Walk the design note's four flows, and trigger each of its states.
  - Check that each state looks and reads as the note says.
  - Check that write mode cannot be missed.
  - Check that every flow works with the keyboard alone.
  - Check both themes, at 1440×900 and at 1024×700.
  - Write down what grates, then fix it: small things directly, in one commit `fix(studio): UX review`. Things that need a new decision go into the summary as open questions.
- [ ] **Step 7: Run** `pnpm build && pnpm typecheck && pnpm test && pnpm smoke`. Expected: all pass.
- [ ] **Step 8: Commit** `docs: studio in README; studio API integration test`.
- [ ] **Step 9: Write the phase summary** for the user, as the note asks: what was done, what deviated from this plan, open questions, and how to test by hand. Update the `studio-roadmap-status` memory.

---

## Decisions in this plan to confirm

- **A subcommand, not a second bin:** `mcp-graph-explorer studio` keeps one package and one `npx` name, and the MCP mode is the default as before.
- **Port 7400** instead of 7474 (Neo4j Browser in `docker/compose.yaml`).
- **`@napi-rs/keyring`** as an optional dependency, because `keytar` is archived. Without it, passwords are kept for the session and asked for after a restart.
- **Writing from the editor** on a write connection (Task 1). In the MCP view, the editor still only reads.
- **shadcn/ui for all studio UI,** with the components in `ui-core`, so that phase 3's AI panel and phase 4's VS Code webview can reuse them.
- **A UX design note (Task 7) and a UX review in the browser (Task 11),** with a stop for approval after the design note.
- **Not in phase 2:** query parameters in the studio editor, cancelling a running query (phase 3 brings streaming and cancel), and captions remembered per connection.
