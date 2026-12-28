# Rename to `@abergkvist/graph-explorer` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The project is published as `@abergkvist/graph-explorer`, opens the studio by default and the MCP server with `mcp`, and existing `mcp-graph-explorer` configurations keep working.

**Architecture:** `packages/server` stays the published package and gets a new name, one bin and a small command parser. A second, tiny package keeps the old npm name and starts the new one in MCP mode. Tasks 1–5 are one branch and one PR; tasks 6–7 happen on Anders's machine and accounts.

**Tech Stack:** TypeScript, pnpm workspaces, esbuild, vitest, GitHub Actions, npm trusted publishing, mcp-publisher.

**Spec:** [Spote note, section "Namnbytet"](https://spote.cloud/app/note/094f8856-6915-480d-a1f2-fb8cab449fd0), plus Anders's decision 2026-12-28: the MCP server has no example graph and always needs a database. The studio has no example database either; it starts empty. `data/` stays in the repo as test data and is no longer packaged.

## Global Constraints

- npm package `@abergkvist/graph-explorer`, bin `graph-explorer`, GitHub repo `abergkvist/graph-explorer`, registry name `io.github.abergkvist/graph-explorer`, version `0.3.0`.
- No arguments opens the studio; `graph-explorer mcp` starts the MCP server; `graph-explorer studio` still works.
- In MCP mode, stdout belongs to the protocol. Everything else goes to stderr.
- Nothing is pushed, tagged, published or deprecated without Anders saying so at that step. Never unpublish the old package.
- English in the repo. Only necessary tests.
- Leave alone: `docs/superpowers/**`, `docs/plan.md`, `docs/relate-notes.md` (history), and `name:` in `docker/compose.yaml` (renaming it would orphan running containers).
- pnpm needs nvm: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"`.
- Branch: `feat/rename-graph-explorer`. The first commit holds this plan.

## Decisions

- **No migration code.** The studio has never been on npm (0.2.0 is from 15 December, the studio from 27 December), so only Anders has studio data. Task 6 copies it once. The MCP server's state files hold only the last selection and query, and are not moved.
- **Only one bin in the new package.** The old package provides `mcp-graph-explorer`; the same bin in both would collide in a global install.
- **Stays strict:** Bolt settings without `GRAPH_URI` are still an error. 0.2.0 fell back to `bolt://localhost:7687`, and to the example graph without any settings, so the README's upgrade note must say both.

## Review Focus

1. A client configured with the new package but without `mcp`: it must get an error naming `mcp`, not a browser window at every client start. (Task 2)
2. An old configuration with `mcp-graph-explorer` and no arguments: it still gets the MCP server, with its environment passed on. (Task 5)
3. `graph-explorer mcp` with no database: an error that names `GRAPH_URI` and `GRAPH_STORE`, not an example the user did not ask for. (Task 1; pinned by the existing "requires an explicit database connection" test)
4. `graph-explorer --port 7500` without the word `studio`: opens the studio on that port. (Task 2)
5. A mistyped command, `graph-explorer mpc`: usage and exit code 1, not the studio. (Task 2)

---

### Task 1: The MCP server needs a database, and the README says so

The code already requires one since `03831ea`; the README still promises an example graph.

**Files:**
- Modify: `README.md`, `packages/server/src/config.ts` (type and comment), `packages/server/src/index.ts` (the unused fallback to `example.rl`)

- [ ] **Step 1: Remove the dead fallback.** `Config.relate` becomes `{ store: string }`, and `serveMcp` uses `config.relate.store` directly. The existing tests cover the behavior.
- [ ] **Step 2: Correct the README.** The introduction and quick start no longer promise a server without a database or settings. The client configurations in the quick start get Bolt settings. "The default database" goes (see Task 5b).
- [ ] **Step 3: Run** `pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 4: Commit** `docs: the MCP server needs a database`.

### Task 2: Commands

**Files:**
- Create: `packages/server/src/cli.ts`
- Modify: `packages/server/src/index.ts` (the dispatch at the end), `packages/studio/src/server/index.ts:12` (usage text)
- Modify: `packages/server/test/smoke.mjs`, `.mcp-inspector.json` (add `"mcp"` to `args`)
- Test: `packages/server/test/unit.test.ts`

**Interfaces:**
- Produces: `parseCommand(argv: string[], interactive: boolean): Command`, where
  `type Command = { run: "mcp" } | { run: "studio"; argv: string[] } | { run: "usage"; message: string; exitCode: 0 | 1 }`.
  `argv` is `process.argv.slice(2)`, `interactive` is `process.stdin.isTTY === true`.

- [ ] **Step 1: Write the failing test.**

```ts
describe("parseCommand", () => {
  it("opens the studio by default and the MCP server on request", () => {
    expect(parseCommand([], true)).toEqual({ run: "studio", argv: [] });
    expect(parseCommand(["--port", "7500"], true)).toEqual({ run: "studio", argv: ["--port", "7500"] });
    expect(parseCommand(["studio", "--no-open"], false)).toEqual({ run: "studio", argv: ["--no-open"] });
    expect(parseCommand(["mcp"], false)).toEqual({ run: "mcp" });
  });
  it("tells an MCP client that forgot the argument what to add", () => {
    expect(parseCommand([], false)).toMatchObject({ run: "usage", exitCode: 1, message: expect.stringMatching(/add the argument "mcp"/) });
  });
  it("shows usage for --help and for anything unknown", () => {
    expect(parseCommand(["--help"], true)).toMatchObject({ run: "usage", exitCode: 0 });
    expect(parseCommand(["mpc"], true)).toMatchObject({ run: "usage", exitCode: 1 });
    expect(parseCommand(["mcp", "extra"], true)).toMatchObject({ run: "usage", exitCode: 1 });
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, no `cli.ts`.
- [ ] **Step 3: Implement `parseCommand`.** `-h` equals `--help`. Other arguments starting with `-` go to the studio, which rejects those it does not know. Usage text:

```
Usage:
  graph-explorer [--port <0-65535>] [--no-open]   Open the studio
  graph-explorer mcp                              Start the MCP server (stdio)
```

  The message for no arguments without a terminal is `To run as an MCP server, add the argument "mcp". To open the studio, use "studio".`, followed by the usage.

- [ ] **Step 4: Use it in `index.ts`.** Usage is printed to stderr, then exit with `exitCode`. Keep the dynamic import of the studio. The studio's own usage becomes `Usage: graph-explorer [studio] [--port <0-65535>] [--no-open]`.
- [ ] **Step 5: Extend the smoke test.** Start the MCP client with `args: ["mcp"]`. The rest stays as it is.
- [ ] **Step 6: Run** `pnpm typecheck && pnpm test && pnpm smoke`. Expected: all pass, ending in `smoke: ok`.
- [ ] **Step 7: Commit** `feat!: open the studio by default, start the MCP server with "mcp"`.

### Task 3: Workspace scope

**Files:** every tracked file with `@mcp-graph-explorer/`, except `docs/superpowers/**`; `pnpm-lock.yaml`.

- [ ] **Step 1: Replace** `@mcp-graph-explorer/` with `@graph-explorer/`, and the root package name `mcp-graph-explorer-workspace` with `graph-explorer-workspace`. Mechanical, nothing else in this commit. These packages are private and are never published.
- [ ] **Step 2: Run** `pnpm install`, then `git grep -n "@mcp-graph-explorer/" -- . ':!docs/superpowers'`. Expected: no hits.
- [ ] **Step 3: Run** `pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 4: Commit** `refactor: rename the workspace scope to @graph-explorer`.

### Task 4: The public name

**Files:**
- Modify: `packages/server/package.json`, `server.json`, `.github/workflows/release.yml:41`, `packages/server/test/smoke.mjs`
- Modify: `packages/server/src/state.ts:17`, `packages/studio/src/server/paths.ts:4`, `packages/studio/src/server/secrets.ts:1`
- Modify: `README.md`
- Test: `packages/studio/test/store.test.ts:93-96`, `packages/studio/test/secrets.test.ts:75`

**Interfaces:**
- Produces: data directory and keychain service `graph-explorer` (used in Task 6); package `@abergkvist/graph-explorer` 0.3.0 with `dist/index.js` and no `exports` field (used in Task 5).

- [ ] **Step 1: Change the expected names in the two tests** to `graph-explorer`. Run them. Expected: FAIL.
- [ ] **Step 2: Change the three constants** in `state.ts`, `paths.ts` and `secrets.ts` to `graph-explorer`. Run the tests. Expected: PASS.
- [ ] **Step 3: Package and registry.** Apply the names and version from Global Constraints, the new repo URLs, and `"bin": { "graph-explorer": "dist/index.js" }`. New description in both files: `Cypher studio and MCP server for Neo4j, Memgraph, ArcadeDB and Relate`. In `server.json`, add `"packageArguments": [{ "type": "positional", "value": "mcp" }]` to the package.
- [ ] **Step 4: Release workflow and smoke.** The pack filter becomes `@abergkvist/graph-explorer`, both bin paths in the smoke test `node_modules/.bin/graph-explorer`. Quote the filter in YAML if needed.
- [ ] **Step 5: README.** Title `# Graph Explorer`. Every client configuration gets the new package name **and** the argument `mcp`; the studio command becomes `npx @abergkvist/graph-explorer`. Update repo URLs and data directories. Replace the "Upgrading from 0.1" note with:

```markdown
**Upgrading from `mcp-graph-explorer`:** the package is now `@abergkvist/graph-explorer`, and the MCP
server needs the argument `mcp`. The old name still starts the MCP server, but gets no new features.
It no longer opens an example graph or `bolt://localhost:7687` by itself: set `GRAPH_URI` or
`GRAPH_STORE`.
```

  Moving the studio to the top of the README is a later PR.

- [ ] **Step 6: Check** `git grep -n "mcp-graph-explorer" -- . ':!docs' ':!pnpm-lock.yaml'`. Expected: only the README's upgrade note and `docker/compose.yaml`.
- [ ] **Step 7: Run** `pnpm install && pnpm typecheck && pnpm test && pnpm smoke`. Expected: all pass.
- [ ] **Step 8: Commit** `feat!: rename the package to @abergkvist/graph-explorer`.

### Task 5: The old name starts the new package

**Files:**
- Create: `packages/legacy/package.json`, `packages/legacy/index.js`, `packages/legacy/README.md`
- Modify: `packages/server/test/smoke.mjs`, `pnpm-lock.yaml`

- [ ] **Step 1: Extend the smoke test first.** Pack both packages, install both tarballs in the same `npm install` command, and connect a second MCP client to `node_modules/.bin/mcp-graph-explorer` with no arguments and the same env as the first client, `GRAPH_STORE` included. Assert that `getServerVersion().version` equals the new package's version and that the trip count is 2949. Select each tarball by name, not with the current `find` for `.tgz`.
- [ ] **Step 2: Run** `pnpm smoke`. Expected: FAIL, no legacy package.
- [ ] **Step 3: Create the package.** Name `mcp-graph-explorer`, version `0.3.0`, Apache-2.0, `"type": "module"`, `"files": ["index.js"]`, `engines.node` `>=22`, new repo URL with `"directory": "packages/legacy"`, bin `mcp-graph-explorer` → `index.js`, dependency `"@abergkvist/graph-explorer": "workspace:^"` (pnpm writes `^0.3.0` when packing). The README is one paragraph: moved, and the new configuration. `index.js`, executable:

```js
#!/usr/bin/env node
// The old name of @abergkvist/graph-explorer. It ignored unknown arguments, so this does too.
if (process.argv[2] !== "studio") process.argv.splice(2, Infinity, "mcp");
console.error("mcp-graph-explorer has moved to @abergkvist/graph-explorer");
await import("@abergkvist/graph-explorer/dist/index.js");
```

- [ ] **Step 4: Run** `pnpm install && pnpm smoke`. Expected: `smoke: ok`.
- [ ] **Step 5: Commit** `feat: keep mcp-graph-explorer as a pointer to the new package`.
- [ ] **Step 6: Run the integration tests** with the databases up: `docker compose -f docker/compose.yaml up -d`, then `pnpm test:integration`. Expected: PASS. Then ask Anders before pushing the branch and opening the PR.

### Task 5b: No example database in the studio

- [ ] **Step 1: Tests first.** A new store has no connections; the smoke test expects an empty connection list and reads `data/trains.rl` from the repo.
- [ ] **Step 2: Remove** the seed argument of `openStore`, `exampleStore` in `startStudio`, the copy in `build.mjs`, and the welcome banner. The existing "No connections" page is the first screen.
- [ ] **Step 3: README and LICENSE** no longer mention an example graph in the package.
- [ ] **Step 4: Check in the browser** with an empty `GRAPH_EXPLORER_STUDIO_DIR`: the first screen, and adding a first connection.

### Task 6: Move Anders's studio data (once, not committed)

Run with every studio stopped and **before** the renamed studio is started the first time, since the first start creates a new `studio.json`. Nothing old is deleted.

- [ ] **Step 1: Ask Anders**, since this reads and writes the macOS keychain, which may show a prompt.
- [ ] **Step 2: Save as `move-studio.mjs` in the scratchpad and run** `node <scratchpad>/move-studio.mjs` from the repo root:

```js
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
const { Entry } = createRequire(resolve("packages/studio/package.json"))("@napi-rs/keyring");
const dir = (name) => join(homedir(), "Library/Application Support", name);
const from = join(dir("mcp-graph-explorer"), "studio.json");
const to = join(dir("graph-explorer"), "studio.json");
if (existsSync(to)) throw new Error(`${to} exists already`);
const { connections } = JSON.parse(readFileSync(from, "utf8"));
let moved = 0;
for (const id of [...connections.map((c) => c.id), "ai:anthropic", "ai:openai"]) {
  let secret;
  try { secret = new Entry("mcp-graph-explorer", id).getPassword(); } catch { /* nothing stored */ }
  if (secret) { new Entry("graph-explorer", id).setPassword(secret); moved++; }
}
// Last, so that the script can be run again if the keychain refuses.
mkdirSync(dir("graph-explorer"), { recursive: true, mode: 0o700 });
copyFileSync(from, to);
console.log(`${connections.length} connections, ${moved} secrets copied`);
```

- [ ] **Step 3: Check.** Start `node packages/server/dist/index.js studio`. Anders confirms that connections, saved queries and history are there, and that a connection with a password and the assistant work without entering anything again.

### Task 7: Release (Anders, one step at a time)

The repo is renamed right after the merge, because the README's new links and npm's provenance check need the new address.

- [ ] **Step 0: Confirm the npm scope, before the merge.** `mcp-graph-explorer` is published by the npm account `tullamore`, and an account can only publish under its own name or an organization it belongs to. Create the free npm organization `abergkvist`, or confirm that you own it. If the name is taken, choose another package name before merging.
- [ ] **Step 1: Merge the PR**, then rename the GitHub repo to `graph-explorer`. Locally: `git remote set-url origin https://github.com/abergkvist/graph-explorer.git`. The local folder can keep its name.
- [ ] **Step 2: Create the npm package.** Trusted publishing is set on an existing package, so publish a placeholder `0.0.0-stage` of `@abergkvist/graph-explorer` with `npm publish --access public --tag stage`, as for the old name on 29 November. Then add the trusted publisher: repository `abergkvist/graph-explorer`, workflow `release.yml`, stage publish only.
- [ ] **Step 3: Tag `v0.3.0`** and push the tag. Approve the staged version on npm with 2FA. Check: `npm view @abergkvist/graph-explorer version` prints `0.3.0`.
- [ ] **Step 4: Test it from npm**, outside the repo: `npx -y @abergkvist/graph-explorer` opens the studio, and Claude Desktop with the README's quick start and a running database answers a question and shows the graph.
- [ ] **Step 5: Publish the pointer:** `pnpm --filter mcp-graph-explorer publish --access public`. Check that an unchanged old Claude Desktop configuration, pinned to `mcp-graph-explorer@0.3.0` to get past the npx cache, with a database configured, still starts.
- [ ] **Step 6: Deprecate:** `npm deprecate mcp-graph-explorer "Moved to @abergkvist/graph-explorer"`.
- [ ] **Step 7: MCP Registry.** Run `publish-registry.yml`. Mark the old entry `io.github.abergkvist/mcp-graph-explorer` as deprecated with `mcp-publisher` (see `mcp-publisher --help` for the status command). Update other MCP directories that list the server.
- [ ] **Step 8: Check the links** in the README on npmjs.com for both packages, including the GIF on the old page, which still uses the old repo address.
