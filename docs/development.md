# Development

Building from source needs pnpm:

```bash
git clone https://github.com/abergkvist/graph-explorer.git
cd graph-explorer
pnpm install
pnpm build
```

The packages:

- `normalizer`: turns database results into one graph or table shape, with no MCP dependencies; used by `server`, `core`, `ui-core` and `view`.
- `core`: dialects, runner, limits, schema, summary and the write guard, with no MCP code; private and not published; used by `server`.
- `server`: the published `@abergkvist/graph-explorer` package, the MCP tools and the Bolt and Relate runners; bundles `normalizer`, `core` and the built `view` (which contains `ui-core`).
- `ui-core`: the graph and table components, source only; private and not published, like `core`; used by `view`.
- `view`: the MCP Apps shell around `ui-core` (React, shadcn/ui, Sigma, CodeMirror), built into one HTML file for `server`.
- `studio`: the studio's local HTTP server on top of `core`, and its app around `ui-core`, built into one HTML file; private, bundled into `server`, which opens it by default.

To work on `ui-core` without a host or a database, start the fixtures page with
`pnpm --filter @graph-explorer/ui-core dev` and open `/?fixture=graph`
(also `table`, `value`, `empty`, `cut`; add `&theme=dark`).

To work on the studio, `pnpm --filter @graph-explorer/studio dev` rebuilds the app on every
change. Start the built server with `node packages/server/dist/index.js studio`. It serves its own
copy of the app, so after a change run `pnpm --filter @abergkvist/graph-explorer build` and reload the
page; restart the server only after changing the studio's server code.

To run your build, use these in the [configuration](mcp.md#claude-desktop), with absolute paths:

```json
"command": "/absolute/path/to/node",
"args": ["/absolute/path/to/graph-explorer/packages/server/dist/index.js", "mcp"]
```

```bash
pnpm test               # builds and runs the unit tests, no database server needed
pnpm smoke              # packs, installs and starts the package
node packages/server/scripts/make-store.mjs   # rebuilds data/trains.rl from data/source/
node packages/server/scripts/fetch-source.mjs <GTFS directory>   # refreshes data/source/
pnpm test:integration   # needs the databases from docker compose
pnpm --filter @graph-explorer/view dev   # the view with example data
```

## Adding a dialect

Each database has a file in [`packages/core/src/dialects/`](../packages/core/src/dialects/) with its
Cypher in plain text. To add or adapt one:

1. Copy the file closest to your database.
2. Set `name`, `idExpr`, `toIdParam` and `readSchema`. `readGeneric` in `generic.ts` is a starting
   point that uses portable Cypher. If the database can list its procedures and functions, set
   `callables` too, so that the editor completes them.
3. Register it in `dialects/index.ts`.
4. Add the value to `choices` for `GRAPH_DIALECT` in `server.json`.
5. Run `pnpm build`.

## Releasing

1. Set the new version in `packages/server/package.json` and twice in `server.json`, and merge.
2. Tag it and push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`. The `release.yml` workflow
   checks the versions, builds, tests, stages the package on npm and creates the GitHub release.
3. Approve the staged version with 2FA, on npmjs.com or with `npm stage approve`.
4. When it is live on npm, start the `publish-registry.yml` workflow.

Design notes are in this directory (the first version's design and plan are in Swedish).

## Data

`data/trains.rl` is test data and is not in the npm package. It holds the train traffic in Sweden on
8 December 2026, joined to the track network, and is built from the files in
[data/source/](https://github.com/abergkvist/graph-explorer/tree/main/data/source):

- **Timetables:** GTFS Sverige 2 from [Trafiklab](https://www.trafiklab.se/api/gtfs-datasets/gtfs-sverige-2/),
  [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), cut to the trains of one day.
- **Station signatures:** `trafikverket_stops.txt` from Trafiklab, CC0 1.0.
- **Track:** sections of line from the [Register of Infrastructure (RINF)](https://data.europa.eu/949)
  of the European Union Agency for Railways. It is used only to connect stops; the direction follows
  RINF and does not restrict traffic.

`fetch-source.mjs` takes a directory with the GTFS files, already cut to trains, and downloads the
other two; `make-store.mjs` builds the store from `data/source/` without network.

The example network for the BOLT databases (`docker/seed.cypher`) is a subset of RINF, regenerated
with `node docker/make-seed.mjs <directory with the RINF CSV exports>`.

This project is not affiliated with or endorsed by Trafiklab, Samtrafiken, any operator or the
European Union Agency for Railways. The data is example content: it may be outdated or wrong and must
not be used for travel or operations.
