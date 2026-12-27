# Roadmap: shared UI core and a standalone graph studio with built-in AI

Copied from the Spote note "Kodagent-prompt: Graph Explorer – ui-core + fristående studio med AI (BYO-nyckel)"
(2026-12-20). Phase 1 is planned in `docs/superpowers/plans/2026-12-27-phase1-core-ui-core.md`.

## Context
- `packages/normalizer` – converts Bolt driver results into a JSON-safe graph and table (no MCP dependencies)
- `packages/server` – MCP server (stdio), database dialects (`GRAPH_DIALECT`), limits, read-only enforcement
- `packages/view` – React + shadcn/ui + Sigma + CodeMirror Cypher editor, built into a single HTML file and shown as an MCP Apps view

Goal: one graph client for all Cypher databases that is usable **without** an agent host, is clearly better than
Memgraph Lab and ArcadeDB Studio, and has built-in AI using the user's own API key. The MCP Apps mode must keep working.

**Architecture decision: same components, two apps.** Do not grow the MCP view into the studio, and do not limit
the studio to what fits in the panel. Share components, not apps.

## Target package layout
- `packages/normalizer` – unchanged
- `packages/core` (new) – host-agnostic server logic extracted from `packages/server`: Bolt connections, dialects,
  normalizer usage, limits, read-only enforcement, write guard, tool implementations. Used by both the MCP server and the studio server.
- `packages/ui-core` (new) – presentational, host-agnostic React components: graph canvas (Sigma, all layouts incl.
  geographic), Cypher editor (CodeMirror), result table, single-value view, property panel, search/label filter.
  Data in via props, user actions out via callbacks/events. **No** MCP, HTTP, or VS Code imports. Theming via CSS
  variables so both shells can style it.
- `packages/view` – the compact MCP Apps shell on top of `ui-core`. Owns the MCP Apps bridge (`updateModelContext`,
  view-only actions). Still builds to a single HTML file.
- `packages/server` – the MCP server, now thin on top of `core`.
- `packages/studio` (new) – the standalone app: a full shell on top of `ui-core`, plus its own local server on top of `core`.

## Phase 1 – Extract `core` and `ui-core`, no behaviour change
- Move shared server logic into `packages/core`; `packages/server` becomes a thin MCP layer over it.
- Move the visual components into `packages/ui-core` with clean props/event APIs. Remove any dependence on the MCP
  bridge from those components; push that up into `packages/view`.
- Keep a small, explicit bridge inside `packages/view` for MCP Apps. Don't build a big generic `HostAdapter`
  abstraction; each shell owns its own integration.
- Acceptance: the MCP Apps mode looks and behaves exactly as before; the single-HTML build still works; existing tests
  pass. Add component tests or Storybook-style fixtures for `ui-core` so it can be developed in isolation.

## Phase 2 – Studio: local app without AI
- `npx mcp-graph-explorer studio [--port 7474]` (or a separate bin, so propose the cleanest option) starts a local HTTP server on 127.0.0.1 only, serves the studio and opens the browser.
- The studio server uses `packages/core`. No duplicated dialect, limit or read-only logic.
- Studio features beyond the MCP view:
  - Connection manager: several named connections (URI, user, dialect), quick switching, clear display of the active connection and its access mode
  - Query tabs, query history, saved queries (stored locally, e.g. in a file under the user's config dir)
  - Several results side by side or in tabs
  - Keyboard shortcuts (run, run selection, new tab, switch connection)
  - Schema browser (labels, relationship types, properties) per connection
- Passwords are never stored in plain text in the browser. Keep them in the server process and use the OS keychain (e.g. `keytar` or an equivalent maintained package) if available, otherwise ask per session.
- Small, typed HTTP API (e.g. `/api/connections`, `/api/schema`, `/api/query`). Bind to localhost only, and protect against CSRF and DNS rebinding with a random per-session token in the served page plus a Host header check.
- Acceptance: I can work against Neo4j, Memgraph and ArcadeDB (the repo's docker-compose) without any MCP host, and switch between them in one UI.

Chosen: the `studio` subcommand, port 7400 (7474 is Neo4j Browser in the compose file) and `@napi-rs/keyring`; the plan is `docs/superpowers/plans/2026-12-27-phase2-studio.md`.

## Phase 3 – Built-in AI in the studio (BYO key)
Multi-provider agent loop on the studio server reusing `core`'s tool implementations; dialect-aware system prompt;
retry on query errors; selection-based help; EXPLAIN/PROFILE help; streaming and cancel. Keys never reach the browser.

Chosen: AI SDK 7 on the server and AI Elements (shadcn) in the app; Claude, ChatGPT (OpenAI API) and Ollama, with model lists fetched from the provider; the agent only reads, also on a write connection, and hands write queries to the user; one chat per connection, in the browser's memory only. The plan is `docs/superpowers/plans/2026-12-27-phase3-studio-ai.md`.

## Phase 4 – Not part of this task
VS Code extension (studio UI in a webview plus the MCP server); investigate `vscode.lm`. Desktop packaging (Tauri).

## Safety requirements (non-negotiable)
- Read-only by default. ArcadeDB does not reject writes in read mode, and schema changes are kept. Add a write guard
  in `packages/core` that applies to all queries in read-only mode (MCP, studio and agent): reject write clauses
  (CREATE, MERGE, SET, DELETE, REMOVE, DROP, write procedure calls, etc.) before execution, using a parser or the
  Cypher language support rather than a naive regex if possible. Write tests, including tricky cases (keywords in
  strings or comments, CALL … YIELD, subqueries).
- Write mode must remain an explicit opt-in per connection and be clearly shown in the UI.
- Existing limits (rows, nodes, relationships, timeout) apply to the agent too, and so does a maximum number of tool
  calls per question.

## Quality requirements
- TypeScript strict; follow the repo's existing conventions and tools.
- Tests for `core` (dialects, limits, write guard), `ui-core` components, the studio HTTP API, and the agent loop with a mocked LLM provider.
- Update README: package layout, studio mode, AI configuration, security model.
- Small, reviewable commits per phase. Don't publish to npm and don't push to main without approval.

## Deliver after each phase
A short summary: what was done, what deviated from the plan, open questions, and how to test it manually.
