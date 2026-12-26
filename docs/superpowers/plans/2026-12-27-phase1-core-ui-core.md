# Phase 1: core, write guard and ui-core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the server logic into `packages/core` and the visual components into `packages/ui-core`, so that a later studio can reuse both. Add a write guard in `core` that rejects writes in read mode before they reach the database.

**Architecture:** `core` is a plain TypeScript package built with `tsc`, like `normalizer`. The server bundles it with esbuild, as it already does with `normalizer`. `ui-core` is a source-only React package: Vite compiles it into the view's single HTML file, so it has no build step. The view keeps the MCP Apps bridge (`host.ts`, `modelContext`, `parseResult`). The server keeps the MCP tools, the env config and the state files that pass information between processes. Most files are moved with `git mv`, so their history survives.

**Tech Stack:** TypeScript 7 (strict), pnpm workspaces, vitest 5, esbuild, Vite 8 + `vite-plugin-singlefile`, React 19, Tailwind 4, Sigma 4, CodeMirror 6.

**Spec:** `docs/superpowers/specs/2026-12-20-studio-roadmap.md` (Phase 1 and the safety requirements)

## Global Constraints

- Node and pnpm come from nvm: start each shell with `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"`.
- Baseline on `main` (112af51): `pnpm build`, `pnpm typecheck` and `pnpm test` pass, with **116 tests in 10 files**. Every task except Task 2 must end with exactly 116 tests: they move, they do not change. Task 2 adds the write guard's tests.
- Branches: Tasks 1–2 on `feat/core-write-guard` from `main`; Tasks 3–5 on `refactor/ui-core`, branched from `feat/core-write-guard`. Do not push, open a PR, publish to npm or merge without the user's approval.
- `@mcp-graph-explorer/core` and `@mcp-graph-explorer/ui-core` are `"private": true` and go in **devDependencies** of the packages that use them (`workspace:*`). The published `mcp-graph-explorer` package bundles them, so a runtime dependency on them would break `npm install`.
- `neo4j-driver` and the optional `@relate/relate` stay in the server's `dependencies` and `optionalDependencies`. `build.mjs` marks exactly those as external.
- No behaviour change in the MCP tools or the view, apart from what Task 2 adds: writes are rejected in read mode.
- No new runtime dependencies. The write guard has its own tokenizer, not a Cypher parser package (see Task 2 for why).
- Code, comments, docs and commit messages are in English. Only necessary tests. Follow the repo's comment style: short comments that say why.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Unstyled view after the move.** Tailwind 4 skips `node_modules`, and `ui-core` is linked in there. Without an `@source` for `ui-core`, the built HTML has no classes for the moved components. Task 3 Step 6 and Task 4 Step 5 check the built HTML for classes that only `ui-core` uses.
2. **The guard rejects ordinary reads.** The train graph has variables and properties such as `start`, `stop`, `set` and `n.delete`, and `STARTS WITH` is a read operator. Task 2's "allows" table pins these.
3. **Write mode stops writing.** `query_cypher` in write mode must still commit, while `show_result` in write mode must now be rejected rather than run and rolled back. Task 2's `guardReads` test pins both.
4. **The server keeps a node selected that the user can no longer see.** When a new result replaces one with a selection, the view must still call `select_node(null)`. Task 4 pins this with the `ResultView` `onSelect` contract, and checks it by hand in Step 6.
5. **Two copies of React.** If `ui-core` resolves its own React, hooks fail at runtime ("Invalid hook call") although the build passes. Task 3 makes React a peer dependency of `ui-core` and sets `resolve.dedupe` in the view's Vite config. Task 4 Step 6 opens the built view in a host.

---

### Task 1: `packages/core` with the server's host-agnostic logic

**Files:**
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/src/index.ts`, `packages/core/src/config.ts`
- Move (`git mv packages/server/src/X packages/core/src/X`): `dialects/` (all files), `runner.ts`, `relate-runner.ts`, `relate-values.ts`, `limits.ts`, `neighbors.ts`, `query.ts`, `schema.ts`, `summary.ts`, `ontology.ts`
- Modify: `packages/server/src/config.ts`, `packages/server/src/server.ts`, `packages/server/src/index.ts`, `packages/server/package.json`
- Move tests: `packages/server/test/relate.test.ts` → `packages/core/test/relate.test.ts`, `packages/server/test/read-mode.int.test.ts` → `packages/core/test/read-mode.int.test.ts`
- Split: `packages/server/test/unit.test.ts` → new `packages/core/test/core.test.ts` (see Step 4)
- Modify: `packages/server/test/server.int.test.ts` (imports only)

**Interfaces:**
- Produces, all exported from `@mcp-graph-explorer/core`:
  - `config.ts`: `LIMITS` (moved unchanged from the server's `config.ts`), and
    `interface ConnectionConfig { uri: string; user: string; password: string; database?: string; dialect: Dialect; accessMode: "read" | "write" }`
  - `createRunner(config: ConnectionConfig): QueryRunner`. Only the parameter type changes, from `Config` to `ConnectionConfig`.
  - Everything that the moved files already export, unchanged: `QueryRunner`, `RunResult`, `toDriverParams`, `createRelateRunner`, `adapterFor`, `dialects`, `relatedb`, `DialectAdapter` and the other dialect types, `applyLimits`, `neighborhood`, `describeSelection`, `queryData`, `runCypher`, `CypherInput`, `readSchema`, `readNames`, `Schema`, `summarize`, `readOntology`, `OntologyFile`.
- The server's `config.ts` keeps `loadConfig(env): Config` with `interface Config extends ConnectionConfig { ontologyPath?: string; relate?: { store?: string } }`.

- [ ] **Step 1: Create the package.** Branch `feat/core-write-guard` from `main`. Base `packages/core/package.json` on `packages/normalizer/package.json`:
  - `name: "@mcp-graph-explorer/core"`, `private: true`, `type: "module"`
  - `exports` `"."` → `./dist/index.d.ts` / `./dist/index.js`
  - `build: tsc -p tsconfig.json`, `typecheck: tsc -p tsconfig.json --noEmit`
  - `dependencies`: `@mcp-graph-explorer/normalizer: workspace:*`, `neo4j-driver: ^6.3.2`
  - `optionalDependencies`: `@relate/relate: 1.4.0`

  `tsconfig.json` is a copy of normalizer's. Then `git mv` the files listed above.

- [ ] **Step 2: Write `core/src/config.ts` and `core/src/index.ts`, and fix the imports.** `config.ts` holds `LIMITS` and `ConnectionConfig`. `index.ts` re-exports every moved module except `relate-values.ts`, which is internal. In the moved files, the only import to change is `type Config` in `runner.ts`, which becomes `ConnectionConfig`. In the server, import everything moved from `@mcp-graph-explorer/core`. Add `@mcp-graph-explorer/core: workspace:*` to the server's `devDependencies`, then run `pnpm install`.

- [ ] **Step 3: Build and typecheck**

  Run: `pnpm build && pnpm typecheck`
  Expected: `core` builds before `server`, because `pnpm -r` follows the dependency order. There are no errors.

- [ ] **Step 4: Split the tests.**
  - Move to `core/test/core.test.ts`, together with the helpers they use (`graph`, `node`, `rel`, `fakeRunner`, `schemaRunner`, `reading`, `label`):
    - from `config, dialects and parameters`: the three `it`s "sends safe integers…", "leaves driver values…" and "maps ids per dialect", in a `describe("dialects and parameters")`
    - all of `limits and summary`, `runCypher`, `queryData`, `telling the model about a cut`, `schema`, `indexes` and `neo4j schema`
  - Keep in the server's `unit.test.ts`: the four `loadConfig` cases and the three store blocks.
  - `relate.test.ts` and `read-mode.int.test.ts` move as they are. Their `../../../data` path still resolves from `packages/core/test`.
  - In `server.int.test.ts`, import `createRunner`, `QueryRunner` and `adapterFor` from `@mcp-graph-explorer/core`.

- [ ] **Step 5: Run the tests and the smoke test**

  Run: `pnpm test && pnpm smoke`
  Expected: `Tests 116 passed`. The smoke test installs the packed tarball and talks to it over stdio, which shows that the bundle contains `core` and still finds `@relate/relate`.

- [ ] **Step 6: Commit**

```bash
git add -A packages/core packages/server pnpm-lock.yaml
git commit -m "refactor: move host-agnostic server logic into packages/core"
```

---

### Task 2: Write guard in `core`

The spec asks for "a parser or the Cypher language support rather than a naive regex if possible". Neo4j's `@neo4j-cypher/language-support` parses only Neo4j's dialect, and Memgraph statements such as `CREATE INDEX ON :A(x)` and `STORAGE MODE …` do not parse there. It is also a large ANTLR runtime. So `core` gets a small **tokenizer**: it knows strings, comments, backtick names and parameters, and checks keywords by their position, never by searching the raw text. It errs towards rejecting. The read-mode transaction stays behind it as a second layer.

**Files:**
- Create: `packages/core/src/write-guard.ts`, `packages/core/test/write-guard.test.ts`
- Modify: `packages/core/src/runner.ts` (wrap `createRunner`'s return), `packages/core/src/relate-runner.ts` (wrap its return), `packages/core/src/index.ts` (export), `packages/core/test/read-mode.int.test.ts` (one case)
- Modify: `README.md`, sections "Read-only by default", "ArcadeDB", "Write mode" and "What read mode does not stop" (lines 346–390 on `main`)

**Interfaces:**
- Consumes: `QueryRunner` from Task 1.
- Produces:
  - `checkReadOnly(cypher: string): string | undefined`: the rejection message, or `undefined` if the query only reads
  - `guardReads(runner: QueryRunner): QueryRunner`: the same runner, but its `run` throws `new Error(message)` without calling the inner `run`, unless `write === true && runner.accessMode === "write"`. `runShow` and `close` pass through.

Messages (exact):
- Found a write: ``This connection is read-only and the query writes (${what}). It was not sent to the database.`` Here `what` is the keyword in upper case (`CREATE`), or `CALL ` + the procedure name as written (`CALL apoc.create.node`).
- Cannot check: `This connection is read-only and the query could not be checked: it has an unterminated string, comment or quoted name. It was not sent to the database.`

Rules (`write-guard.ts`):
- **Tokens:** whitespace; `//…` to the end of the line; `/*…*/`; `'…'` and `"…"` with backslash escapes; `` `…` `` with ``` `` ``` as an escaped backtick (a name, never a keyword); words `[\p{L}_][\p{L}\p{N}_]*`; numbers; and single punctuation characters. An unterminated string, comment or backtick name gives the "cannot check" message.
- **Data writes**, anywhere in the query: `CREATE MERGE SET DELETE DETACH REMOVE DROP FOREACH`. A word matches case-insensitively, except when:
  - the token before it is `.` `:` `$` `(` `,` or the word `AS`, or
  - the token after it is `:` `.` `=` `)` `,` `]` `;`, or there is no token after it.
- **Administration**, only as the first word of a statement (at the start, after `;`, or after a leading `EXPLAIN`/`PROFILE`): `ALTER RENAME GRANT DENY REVOKE TERMINATE START STOP ANALYZE FREE STORAGE REGISTER UNREGISTER LOCK UNLOCK RECOVER ENABLE DISABLE`.
- **Procedures:** after a `CALL` that is a keyword by the data-write rule, a word (not `{` or `(`) starts a dotted name. Backtick segments count as segments. The call is a write if any segment, in lower case:
  - is one of `create merge refactor periodic do atomic lock trigger export import export_util import_util uuid ttl cypher write mutate drop delete set remove`, or
  - starts with `create`, `drop`, `delete`, `set`, `remove`, `merge`, `write`, `mutate`, `kill` or `terminate`.

- [ ] **Step 1: Write the failing test** in `packages/core/test/write-guard.test.ts`

```ts
import { describe, expect, it, vi } from "vitest";
import { checkReadOnly, guardReads } from "../src/write-guard.ts";
import type { QueryRunner } from "../src/runner.ts";

const rejects: [string, string][] = [
  ["CREATE (n)", "(CREATE)"],
  ["match (n) detach delete n", "(DETACH)"],
  ["MATCH (n) SET n.x = 1", "(SET)"],
  ["MATCH (n) REMOVE n:Label", "(REMOVE)"],
  ["MERGE (n:A {id: 1}) ON CREATE SET n.x = 1", "(MERGE)"],
  ["CREATE INDEX FOR (n:A) ON (n.x)", "(CREATE)"],
  ["CREATE INDEX ON :A(x)", "(CREATE)"],
  ["DROP INDEX idx", "(DROP)"],
  ["UNWIND [1] AS x FOREACH (y IN [x] | CREATE (:A))", "(FOREACH)"],
  ["MATCH (n) CALL { WITH n SET n.x = 1 }", "(SET)"],
  ["MATCH (n) CALL (n) { DELETE n } IN TRANSACTIONS", "(DELETE)"],
  ["EXPLAIN CREATE (n)", "(CREATE)"],
  ["RETURN 1; CREATE (n)", "(CREATE)"],
  ["MATCH (n) RETURN n // fine\nCREATE (m)", "(CREATE)"],
  ["CALL apoc.create.node(['A'], {})", "(CALL apoc.create.node)"],
  ["CALL apoc.periodic.iterate('MATCH (n) RETURN n', 'DELETE n', {})", "(CALL apoc.periodic.iterate)"],
  ["MATCH (n) CALL db.create.setNodeVectorProperty(n, 'v', [1.0])", "(CALL db.create.setNodeVectorProperty)"],
  ["CALL gds.pageRank.write('g', {}) YIELD nodePropertiesWritten", "(CALL gds.pageRank.write)"],
  ["STORAGE MODE IN_MEMORY_ANALYTICAL", "(STORAGE)"],
  ["TERMINATE TRANSACTIONS 'neo4j-transaction-1'", "(TERMINATE)"],
];
const unreadable = ["RETURN 'open", "MATCH (n) /* open", "MATCH (n:`open) RETURN n"];
const allows = [
  "MATCH (n) RETURN n",
  "RETURN 'CREATE (n)' AS s",
  'RETURN "it\\"s SET" AS s',
  "MATCH (n) // DELETE n\nRETURN n",
  "MATCH (n) /* SET n.x = 1 */ RETURN n",
  "MATCH (n:`CREATE`) RETURN n",
  "MATCH (n) RETURN n.set, n.delete",
  "RETURN {create: 1, merge: 2} AS m",
  "MATCH (start:Station)-[:NEXT]->(stop:Station) RETURN start, stop",
  "MATCH (n) WHERE n.name STARTS WITH 'S' RETURN n",
  "MATCH (n) WITH n AS set RETURN set",
  "MATCH (n) WHERE $set > 1 RETURN n",
  "CALL db.labels() YIELD label RETURN label",
  "CALL apoc.meta.schema($config) YIELD value RETURN value",
  "CALL { MATCH (n) RETURN count(n) AS c } RETURN c",
  "PROFILE MATCH (n) RETURN n",
  "SHOW INDEXES",
];

describe("checkReadOnly", () => {
  it.each(rejects)("rejects %s", (query, what) => {
    expect(checkReadOnly(query)).toContain(`the query writes ${what}`);
  });
  it.each(unreadable)("rejects what it cannot read: %s", (query) => {
    expect(checkReadOnly(query)).toContain("could not be checked");
  });
  it.each(allows)("allows %s", (query) => {
    expect(checkReadOnly(query)).toBeUndefined();
  });
});

describe("guardReads", () => {
  const runner = (accessMode: "read" | "write") => {
    const run = vi.fn(async () => ({ keys: [], rows: [], truncated: false }));
    return { run, guarded: guardReads({ accessMode, run, runShow: vi.fn(), close: vi.fn() } as QueryRunner) };
  };
  it("never sends a write in read mode", async () => {
    const { run, guarded } = runner("read");
    await expect(guarded.run("CREATE (n)", {}, 10, true)).rejects.toThrow("read-only");
    expect(run).not.toHaveBeenCalled();
  });
  it("lets an explicit write through only in write mode", async () => {
    const { run, guarded } = runner("write");
    await guarded.run("CREATE (n)", {}, 10, true);
    expect(run).toHaveBeenCalledOnce();
    await expect(guarded.run("CREATE (n)", {}, 10)).rejects.toThrow("read-only"); // show_result, editor
  });
});
```

- [ ] **Step 2: Run the test to verify that it fails**

  Run: `pnpm exec vitest run packages/core/test/write-guard.test.ts`
  Expected: FAIL, because `../src/write-guard.ts` cannot be resolved.

- [ ] **Step 3: Implement `checkReadOnly` and `guardReads`** in `packages/core/src/write-guard.ts` by the rules above. Return `guardReads({...})` from `createRunner` and from `createRelateRunner`. Relate's engine already rejects writes; wrapping it too keeps the error message the same for every database. Export both functions from `index.ts`. Put a short comment at the top of the file that says why the guard tokenizes instead of parsing, as the paragraph at the start of this task explains.

- [ ] **Step 4: Run the tests**

  Run: `pnpm test`
  Expected: PASS. The test count is above 116, by the guard tests.

- [ ] **Step 5: Add the database case** to `core/test/read-mode.int.test.ts`. Give each target `user` and `password` fields next to `auth`, then add:

```ts
it("rejects a schema change before it reaches the database", async () => {
  const runner = createRunner({ uri, user, password, database, dialect: name, accessMode: "read" });
  try {
    await expect(runner.run("CREATE INDEX probe_idx FOR (n:ReadModeProbe) ON (n.x)")).rejects.toThrow("not sent to the database");
  } finally {
    await runner.close();
  }
});
```

  Run: `docker compose -f docker/compose.yaml up -d && pnpm test:integration`
  Expected: PASS for neo4j, memgraph and arcadedb. If Docker is not available, say so in the task report rather than skipping silently.

- [ ] **Step 6: Update `README.md` Security**
  - "Read-only by default": in read mode the server checks every query before sending it. A query is rejected if it has a write clause (CREATE, MERGE, SET, DELETE, REMOVE, DROP, FOREACH), an administration command, or a call to a procedure whose name says it writes. The check reads the text, so a variable named like a clause (`set`) can be rejected; write it in backticks. The transaction rules below still apply behind the check.
  - "ArcadeDB": this check is what stops schema changes there.
  - "Write mode": only `query_cypher` writes. `show_result` and the editor reject writing queries.
  - "What read mode does not stop": `TERMINATE` is now rejected, and `SHOW TRANSACTIONS` still shows other users' queries. Procedures with side effects that their names do not reveal still run.

- [ ] **Step 7: Commit**

```bash
git add packages/core README.md
git commit -m "feat: reject writes in read mode before they reach the database"
```

---

### Task 3: `packages/ui-core` with the presentational modules

**Files:**
- Create: `packages/ui-core/package.json`, `packages/ui-core/tsconfig.json`, `packages/ui-core/src/index.ts`
- Move (`git mv packages/view/X packages/ui-core/X`): `src/components/` (all, including `ui/`), `src/completion.ts`, `src/layouts.ts`, `src/palette.ts`, `src/renderer.ts`, `src/sigma-renderer.ts`, `src/second-click.ts`, `src/sizing.ts`, `src/styles.css`, `components.json`, `test/completion.test.ts`, `test/layouts.test.ts`, `test/second-click.test.ts`, `test/sizing.test.ts`
- Move: `packages/view/src/model.ts` → `packages/ui-core/src/model.ts`, then put `parseResult`, `isQuery`, `modelContext` and their helpers `clip` and `count` back in a new `packages/view/src/model.ts`
- Split: `packages/view/test/model.test.ts`. Its `parseResult` and `modelContext` cases ("tells the model the whole state…", "rejects payloads that would crash…", "keeps a usable query…", "rejects unexpected payloads") stay. The rest goes to `packages/ui-core/test/model.test.ts`.
- Create: `packages/view/src/styles.css` (one import, see Step 3)
- Modify: `packages/view/src/App.tsx`, `packages/view/src/host.ts` (imports only), `packages/view/package.json`, `packages/view/vite.config.ts`, `packages/view/tsconfig.json`

**Interfaces:**
- Produces, from `@mcp-graph-explorer/ui-core`: `CodeEditor`, `DataTable`, `cellText`, `DetailsPanel`, `EdgeDetails`, `GraphCanvas`, `LabelMark`, `NodeDetails`, `QueryPanel`, `Toolbar`, `Badge`, `Button`, `Input`, `Select`, `SelectContent`, `SelectItem`, `SelectTrigger`, `SelectValue`, `Tabs`, `TabsList`, `TabsTrigger`, `cutNote`, `writeNote`, `pickView`, `labelStyles`, `nodeName`, `searchNodes`, `selectionFocus`, `editedQuery`, `hasCoordinates`, `LAYOUTS`, `PALETTE`, and the types `Captions`, `Selection`, `LabelStyle`, `LayoutName`, `Theme`. Their signatures do not change.
- Produces: the CSS entry `@mcp-graph-explorer/ui-core/styles.css`.

- [ ] **Step 1: Create the package.** Branch `refactor/ui-core` from `feat/core-write-guard`. `packages/ui-core/package.json`:
  - `name: "@mcp-graph-explorer/ui-core"`, `private: true`, `type: "module"`
  - `exports`: `{ ".": "./src/index.ts", "./styles.css": "./src/styles.css" }`. There is no build script; Vite compiles the source.
  - `scripts`: `typecheck: tsc -p tsconfig.json --noEmit`
  - `dependencies`: from the view, every `@codemirror/*`, `@lezer/highlight`, `graphology`, `graphology-layout-forceatlas2`, `sigma`, `radix-ui`, `lucide-react`, `class-variance-authority` and `cn`, at the same versions; plus `@mcp-graph-explorer/normalizer: workspace:*`
  - `peerDependencies`: `react` and `react-dom` `^19.3.1`
  - `devDependencies`: `react`, `react-dom`, `@types/react`, `@types/react-dom`, `typescript`, `vite`

  `tsconfig.json` is the view's, without `paths`. Then `git mv` the files listed above.

- [ ] **Step 2: Fix the imports.**
  - In `ui-core`, every `@/…` import becomes a relative path, because consumers do not share an alias. In `components.json`, set the aliases to the relative layout.
  - Write `src/index.ts` with the exports listed above.
  - In the view, import all of it from `@mcp-graph-explorer/ui-core`.
  - Remove the moved dependencies from the view's `package.json`, and the `paths` entry from its `tsconfig.json`.
  - Add `@mcp-graph-explorer/ui-core: workspace:*` to the view's `devDependencies`, then run `pnpm install`.

- [ ] **Step 3: Styles.** Keep everything in `ui-core/src/styles.css`, and add `@source ".";` after `@import "tailwindcss";`. Without it, Tailwind skips the package, because it is linked under `node_modules`. The new `packages/view/src/styles.css` is `@import "@mcp-graph-explorer/ui-core/styles.css";` followed by `@source ".";`. `main.tsx` keeps `import "./styles.css"`.

- [ ] **Step 4: One React.** In the view's `vite.config.ts`, add `resolve.dedupe: ["react", "react-dom"]` and remove the `@` alias.

- [ ] **Step 5: Build, typecheck and test**

  Run: `pnpm build && pnpm typecheck && pnpm test`
  Expected: no errors, and `Tests 116 passed`.

- [ ] **Step 6: Check the styles in the single HTML file**

  Run: `for c in border-collapse whitespace-nowrap sticky; do grep -c "\.$c" packages/view/dist/index.html; done`
  Expected: each prints `1` or more. At this point only the moved components use these classes; `App.tsx` does not.

- [ ] **Step 7: Commit**

```bash
git add -A packages/ui-core packages/view pnpm-lock.yaml
git commit -m "refactor: move presentational view modules into packages/ui-core"
```

---

### Task 4: `ResultView` in `ui-core`; the view becomes a thin MCP Apps shell

`Result` in `App.tsx` mixes the drawing with calls to the host. It moves to `ui-core` as `ResultView`, and its host calls become callbacks. `QueryableResult`, `App`, `host.ts`, `modelContext` and the "Cypher" and "Open in panel" buttons stay in the view.

**Files:**
- Create: `packages/ui-core/src/result-view.tsx`, `packages/ui-core/src/message.tsx`
- Modify: `packages/view/src/App.tsx`, `packages/ui-core/src/index.ts`

**Interfaces:**
- Produces, from `@mcp-graph-explorer/ui-core`:

```ts
export interface ViewState { result: GraphResult; selected: Selection | null; captions: Captions }
export interface ResultViewProps {
  result: GraphResult;
  theme: Theme;
  /** Neighbours for a double-clicked node; without it, double-click does nothing. */
  expandNode?(id: string): Promise<GraphResult>;
  /** A click selected something, or a new result cleared a selection. Not called on mount. */
  onSelect?(selection: Selection | null): void;
  onCaptionsChange?(captions: Captions): void;
  /** After any change to what is shown, and once on mount. Always calls the latest handler. */
  onViewChange?(state: ViewState): void;
  /** Buttons at the right end of the header. */
  actions?: ReactNode;
  /** Between the header and the result, e.g. a query editor. */
  panel?: ReactNode;
  initialSelection?: Selection;
}
export function ResultView(props: ResultViewProps): JSX.Element;
export function Message(props: { text: string; error?: boolean }): JSX.Element;
/** Shows a message instead of an empty panel when rendering throws. */
export class Fallback extends Component<{ children: ReactNode }, { failed: boolean }>;
```

- [ ] **Step 1: Move `Result`, `Message` and `Fallback`** out of `App.tsx` into `result-view.tsx` and `message.tsx`. Inside `ResultView`:
  - Each `host.selectNode(…)` becomes `onSelect?.(selection)`, with the whole `Selection`.
  - The effect that clears the server's selection on a new result becomes `onSelect?.(null)`, called only if something was selected.
  - `host.setCaptions` becomes `onCaptionsChange`, and `host.expandNode` becomes `expandNode`.
  - The `modelContext` and `shareContext` block becomes an effect on `[result, selected, captions]` that calls the latest `onViewChange`.
  - The `editing` state, the Cypher button and `QueryPanel` leave `ResultView` and come back in through `actions` and `panel`.
  - The DEV `?select=` lookup leaves `ResultView` and comes back in through `initialSelection`.

- [ ] **Step 2: Rewrite `QueryableResult` in `App.tsx`** on top of `ResultView`:
  - It owns `editing` and passes the Cypher button and "Open in panel" as `actions`, and `QueryPanel` as `panel`.
  - `onSelect={(s) => host.selectNode(s?.kind === "node" ? s.id : null)}`
  - `onCaptionsChange={host.setCaptions}`
  - `onViewChange` computes `modelContext(state.result, state.selected, userRan, state.captions)`. It calls `host.shareContext` only when the text differs from the last one sent, as `sharedContext` does today. The first value, `undefined`, is therefore never sent, so reopening an old view stays silent.
  - `initialSelection` comes from `?select=` in DEV only.

- [ ] **Step 3: Check that no MCP import is left in `ui-core`**

  Run: `grep -rnE "modelcontextprotocol|ext-apps|fetch\(" packages/ui-core/src`
  Expected: no output.

- [ ] **Step 4: Build, typecheck and test**

  Run: `pnpm build && pnpm typecheck && pnpm test && pnpm smoke`
  Expected: no errors, and `Tests 116 passed`.

- [ ] **Step 5: Check the styles in the single HTML file**

  Run: `for c in max-w-prose text-5xl; do grep -c "\.$c" packages/view/dist/index.html; done`
  Expected: each prints `1` or more. `Message` and the single value now live in `ui-core`.

- [ ] **Step 6: Check the view by hand** in Claude Desktop, configured as in README "Claude Desktop", with the bundled train graph:
  - Ask for a graph answer, then a table answer, then a single value. Each looks as it did before the change.
  - Click a node, then ask "what is this?". The model calls `get_selection` and names the node.
  - Edit the query in the Cypher panel and run it, then ask about "my query". The model sees it.
  - Run a new query while a node is selected, then ask "what is selected?". The answer is that nothing is selected.
  - Double-click a node to expand it. Change a caption, then open a new answer; the caption is kept.
  - Switch to dark mode, and use "Open in panel".

  Write down anything that looks or behaves differently from `main`, and fix it before committing.

- [ ] **Step 7: Commit**

```bash
git add packages/ui-core packages/view
git commit -m "refactor: ResultView in ui-core, the view keeps only the MCP Apps bridge"
```

---

### Task 5: Fixtures for developing `ui-core` alone, and the README

**Files:**
- Move: `packages/view/src/demo.ts` → `packages/ui-core/src/fixtures.ts`
- Create: `packages/ui-core/index.html`, `packages/ui-core/dev/main.tsx`, `packages/ui-core/vite.config.ts`
- Modify: `packages/ui-core/package.json` (add the `"./fixtures": "./src/fixtures.ts"` export, the `dev: "vite"` script, and the devDependencies `@vitejs/plugin-react`, `@tailwindcss/vite` and `tailwindcss` at the view's versions), `packages/view/src/host.ts` (the DEV demo imports `demo` from `@mcp-graph-explorer/ui-core/fixtures`)
- Modify: `README.md` "Development" (around line 418): a short package layout of `normalizer`, `core`, `server`, `ui-core` and `view`, one line each, saying what each holds and which packages use it. Also how to start the fixtures page.

**Interfaces:**
- Consumes: `ResultView`, `Fallback` and `demo(kind: string): GraphResult`, which keeps its name and kinds `graph | table | value | empty | cut`.

- [ ] **Step 1: Move `demo.ts` and write the fixtures page.**
  - The page is `dev/main.tsx`. It renders `<Fallback><ResultView result={demo(kind)} theme={theme} /></Fallback>` at full height, with `kind` and `theme` read from `?fixture=` and `?theme=dark`.
  - `onSelect`, `onCaptionsChange` and `onViewChange` log to the console.
  - `expandNode` resolves to `demo("empty")`.
  - It imports `../src/styles.css`, and toggles the `dark` class on `<html>` as `App` does.
  - `vite.config.ts` has the `react()` and `tailwindcss()` plugins and no single-file plugin.

- [ ] **Step 2: Check the fixtures page**

  Run: `pnpm --filter @mcp-graph-explorer/ui-core dev`, then open `/?fixture=graph`, `/?fixture=table`, `/?fixture=cut&theme=dark`.
  Expected: the graph, table and cut note look the same as in the view's own dev demo (`pnpm --filter @mcp-graph-explorer/view dev`). Clicking a node logs `onSelect` in the console.

- [ ] **Step 3: Build, typecheck and test**

  Run: `pnpm build && pnpm typecheck && pnpm test && pnpm smoke`
  Expected: no errors, and `Tests 116 passed` plus Task 2's tests. The production HTML has no fixtures in it: `grep -c "Avesta Krylbo" packages/view/dist/index.html` prints `0`.

- [ ] **Step 4: Commit**

```bash
git add -A packages/ui-core packages/view README.md
git commit -m "feat: fixtures page for developing ui-core on its own"
```

- [ ] **Step 5: Phase 1 summary for the user**, as the spec asks: what was done, what deviated from the plan, open questions, and how to test by hand. Base the manual test on Task 4 Step 6. Deviations to report:
  - There is a fixtures page instead of component tests.
  - The guard uses a tokenizer, not a parser.
  - `show_result` now rejects writing queries in write mode instead of running and rolling them back.
