# mcp-graph-explorer

Ask questions about a graph in a chat and see the answer as an interactive graph. It runs on
[Relate](https://github.com/relatedb/relate), a graph database embedded in this MCP server: no
database to install, no Docker, no settings.

The model writes Cypher, and the server runs it. The answer is shown as a graph, a table or a single
value in an [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) view.

It also [works with other graph databases](#other-databases-over-bolt) over BOLT, and has a local
[studio](#studio) for querying them without an MCP client.

![A question about an earlier, smaller example network answered as a graph, then explored with node properties, Cypher, a geographic layout and search](https://raw.githubusercontent.com/abergkvist/mcp-graph-explorer/main/docs/demo.gif)

## Quick start

Requirements: Node 22 or later and an MCP client. There is nothing to install: the client downloads
and starts the server with `npx`.

**Claude Desktop:** open Settings → Developer → Edit Config (`claude_desktop_config.json`) and add
the server. If you already have `mcpServers`, add only `graph-explorer` to it.

```json
{
  "mcpServers": {
    "graph-explorer": {
      "command": "npx",
      "args": ["-y", "mcp-graph-explorer"]
    }
  }
}
```

**Codex desktop:** add to `~/.codex/config.toml`:

```toml
[mcp_servers.graph_explorer]
command = "npx"
args = ["-y", "mcp-graph-explorer"]
```

**GitHub Copilot in VS Code:** add to `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "graph-explorer": {
      "type": "local",
      "command": "npx",
      "args": ["-y", "mcp-graph-explorer"],
      "tools": ["get_schema", "query_cypher", "show_result", "get_selection", "get_view_query"]
    }
  }
}
```

Restart the client and ask for example "Which operators call at Göteborg Centralstation?".

With Relate, the view is tested in Claude Desktop. The server runs locally (stdio); other
[clients with MCP Apps support](https://modelcontextprotocol.io/extensions/client-matrix) that can
run a local server should work. If a client cannot find `npx` (common with nvm), use its absolute
path as `command` (`which npx`).

Query results are [sent to the language model](#what-is-sent-to-the-model).

## The default database

With no settings, the server opens an example graph that comes with the package: the train traffic in
Sweden on **Tuesday 8 December 2026**, joined to the track network ([data sources](#data)). It has
19 operators, 2,949 trips with 28,734 stop times, 1,183 sections of track, with 1,329 stops: 619 from the timetables and 710 that only the track network
knows.

```
(:Agency)-[:HAS_ROUTE]->(:Route)-[:HAS_TRIP]->(:Trip)-[:HAS_STOP_TIME]->(:StopTime)-[:AT]->(:Stop)
(:StopTime)-[:NEXT_STOP]->(:StopTime)
(:Stop)-[:SECTION {km}]->(:Stop)
```

Try for example:

- Which operators call at Göteborg Centralstation, and how many trips does each have?
- Show the track within six sections of Falun (signature FLN).
- What is the way by track from Falun to Avesta Krylbo (AVKY), and how many kilometres is it?
- Which trains leave Falun after 08:00, and where do they go?

`Stop.signature` is the Swedish station signature. Times are text such as `08:28:00`, and may pass
`24:00:00`; `departure_minutes` and `arrival_minutes` count from midnight. A trip has no departure at
its last stop. `pickup_type` 1 means that one cannot board there, `drop_off_type` 1 that one cannot
get off. `Trip.number` is the train number; 84 trips whose number is shared by a whole line have none.
The shortest path counts sections, not kilometres.

**Known gaps.** The timetables and the track network come from different sources and do not match
fully:

- 710 stops are places on the track that match no stop in the timetables. They have a signature and a name
  but no `stop_id`: `MATCH (s:Stop) WHERE s.stop_id IS NULL RETURN s`
- 217 stops from the timetables have no track (147 of them have trains that day), such as many small
  halts and the Danish stations: `MATCH (s:Stop) WHERE NOT (s)-[:SECTION]-() RETURN s`
- Stockholm's local traffic (SL) is not included.
- Double-clicking a busy station adds 50 of its neighbors, which are mostly stop times. Ask for the
  track around it instead.

## Your own Relate database

Set `GRAPH_STORE` to the **absolute path** of your Relate store:

```json
{
  "mcpServers": {
    "graph-explorer": {
      "command": "npx",
      "args": ["-y", "mcp-graph-explorer"],
      "env": {
        "GRAPH_STORE": "/absolute/path/to/my-graph.rl"
      }
    }
  }
}
```

Write the whole path: `~` is not expanded, and a relative path is read from the directory the client
starts the server in. The server never writes to the store, but **while it runs, no other program can
open the store for writing**, because Relate cannot close it. If another program writes to your
store, point `GRAPH_STORE` to a copy.

## Relate mode

The server uses Relate as a **single file, opened read-only**. The example,
[data/trains.rl](https://github.com/abergkvist/mcp-graph-explorer/blob/main/data/trains.rl), is one
artifact that can be reviewed, committed and shipped in the package, and reading does not change it.
In memory would load the data at every start and leave nothing to review. A directory store holds
several files, and nothing here needs to write.

Relate runs on macOS and Linux (x64 and arm64) and Windows (x64). **Linux x64 needs glibc 2.39 or
later**, so for example Ubuntu 22.04 and Debian 12 are too old. Tested on macOS arm64 and, for the
library and the store, on Linux (Debian 12 arm64, Debian 13 x64).

## What you can do

- **Graph, table or value**, depending on what the query returns.
- **Cypher** shows the query behind the result. Edit it and press Run (⌘↵ / Ctrl↵) to update the
  view; Reset brings back the model's query and result. The editor suggests keywords as you type; Enter
  or Tab accepts. The editor only reads, also in write mode.
  Ask about your result and the model looks the query up with `get_view_query`.
- **Click a node** to see its properties, and **double-click** it to add its neighbors.
- **Click a relationship** to see its type, ends and properties. No tool looks up a selected
  relationship; the model learns of it only through the [model context](#what-the-model-knows-about-the-view).
- **Refer to the selection in the chat** ("what connects to this one?"). The model looks it up with
  `get_selection`.
- **Drag** nodes to rearrange them.
- **Choose a layout:** force-directed (default), circular, or geographic when nodes have `lat`/`lon`,
  `latitude`/`longitude` or a WGS 84 point property. Geographic draws no background map, and places
  nodes without coordinates between their neighbors.
- **Search** nodes and **filter** by label.
- Earlier results stay in the chat and can be opened in the panel again.

| Tool | For | Does |
|---|---|---|
| `get_schema` | the model | Labels with counts, property types and examples, indexes, and what each relationship connects |
| `query_cypher` | the model | Runs a query and returns the data; shows nothing |
| `show_result` | the model | Runs `answer_query`, optionally `context_query`, and shows the result |
| `get_selection` | the model | The node you last clicked, with its neighbors |
| `get_view_query` | the model | The query you last ran in the view, with a summary of its result |
| `select_node`, `expand_node`, `run_view_query`, `reset_view_query` | the view | Not visible to the model |

## What the model knows about the view

The view shares your selection and your own queries through MCP Apps' `updateModelContext`, and the
model can also look them up with `get_selection` and `get_view_query`. Some hosts accept the update
without passing it on (seen in Claude Desktop,
[ext-apps#852](https://github.com/modelcontextprotocol/ext-apps/issues/852)). If so, say "the
selected node" or "my query".

## Other databases over BOLT

The server also works with databases that speak Cypher over
[BOLT](https://neo4j.com/docs/bolt/current/bolt/). It is tested with [Neo4j](https://neo4j.com/),
[Memgraph](https://memgraph.com/) and [ArcadeDB](https://arcadedb.com/); others may work. Setting
`GRAPH_URI`, `GRAPH_USER`, `GRAPH_PASSWORD`, `GRAPH_DATABASE` or `GRAPH_DIALECT` connects over BOLT
instead of using Relate.

**Upgrading from 0.1:** if you relied on the default address `bolt://localhost:7687` and set none of
these, set `GRAPH_URI`. Otherwise you now get the example graph.

### Telling the model what the graph means

`get_schema` is introspected from the data. It reports labels, counts, property types and the
endpoints each relationship was observed to connect — the *shape* of the graph. It cannot report what
the shape means, because meaning is not in the data. Two relationship types that connect the same
labels are identical to it, and a model choosing between them by shape picks the wrong one.

Set `GRAPH_ONTOLOGY` to a file describing what the graph means, and the server offers `get_ontology`
alongside `get_schema`:

```json
"GRAPH_ONTOLOGY": "/path/to/ontology-brief.json"
```

The file is served as-is. JSON is parsed and returned as structure; anything else is returned as
text, so a hand-written note works as well as a generated brief. The server has no opinion about the
format and takes no dependency on one. It is re-read on every call, so republishing the file takes
effect without a restart, and it is capped at 256 KB — point it at a brief rather than a whole
specification, since what a query writer needs is what the labels and relationship types mean, not
every decision behind them.

Without `GRAPH_ONTOLOGY` the tool is not offered at all, rather than answering that nothing is
documented.

A worked example, including a generator that produces such a brief from a published
[Neo4j Ontology Graph Specification](https://neo4j.com/docs/ontology-graph-spec/) document:
[abergkvist/aro-ontology-graph](https://github.com/abergkvist/aro-ontology-graph).

### Before you connect your database

- The server is **read-only by default**. It checks every query before sending it and relies on the
  database to enforce read mode as well.
- **ArcadeDB does not enforce it:** schema changes are kept even in read mode (tested: 26.10.2), so
  there the check before sending is what stops them. Use it only with data you can restore.
- Query results are [sent to the language model](#what-is-sent-to-the-model).

### Claude Desktop

In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "graph-explorer": {
      "command": "npx",
      "args": ["-y", "mcp-graph-explorer"],
      "env": {
        "GRAPH_URI": "bolt://localhost:7687",
        "GRAPH_USER": "neo4j",
        "GRAPH_PASSWORD": "your-password",
        "GRAPH_DIALECT": "neo4j"
      }
    }
  }
}
```

Restart Claude Desktop and ask about your data. Over BOLT, the server is tested with Claude Desktop,
Codex desktop and GitHub Copilot in VS Code.

### Codex desktop

Add the server to `~/.codex/config.toml`:

```toml
[mcp_servers.graph_explorer]
command = "npx"
args = ["-y", "mcp-graph-explorer"]

[mcp_servers.graph_explorer.env]
GRAPH_URI = "bolt://localhost:7687"
GRAPH_USER = "neo4j"
GRAPH_PASSWORD = "your-password"
GRAPH_DIALECT = "neo4j"
```

The graph view and the model context work there.

ChatGPT desktop in Work mode does not pass `env` to the server (tested 29 November 2026, macOS).
Pass the variables as arguments instead:

```toml
[mcp_servers.graph_explorer]
command = "/usr/bin/env"
args = ["GRAPH_URI=bolt://localhost:7687", "GRAPH_USER=neo4j", "GRAPH_PASSWORD=your-password", "GRAPH_DIALECT=neo4j", "npx", "-y", "mcp-graph-explorer"]
```

The password is then visible in the process list.

### GitHub Copilot in VS Code

Add the server to `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "graph-explorer": {
      "type": "local",
      "command": "npx",
      "args": ["-y", "mcp-graph-explorer"],
      "env": {
        "GRAPH_URI": "bolt://localhost:7687",
        "GRAPH_USER": "neo4j",
        "GRAPH_PASSWORD": "your-password",
        "GRAPH_DIALECT": "neo4j"
      },
      "tools": ["get_schema", "query_cypher", "show_result", "get_selection", "get_view_query"]
    }
  }
}
```

The graph view, expanding a node and your own Cypher queries worked in a short test. Asking about the selected
node and the [model context](#what-the-model-knows-about-the-view) are not verified there.

### Settings

| Variable | Default | Meaning |
|---|---|---|
| `GRAPH_URI` | none | Required Bolt address |
| `GRAPH_USER`, `GRAPH_PASSWORD` | empty | Login |
| `GRAPH_DATABASE` | server default | Database name |
| `GRAPH_DIALECT` | `neo4j` | `neo4j`, `memgraph`, `arcadedb` or `relatedb` |
| `GRAPH_ACCESS_MODE` | `read` | `read` or `write`, see [Security](#security). Relate is `read` only |
| `GRAPH_STORE` | none | Optional explicit path to an embedded Relate store. Not with Bolt settings |
| `GRAPH_STATE_DIR` | platform data directory | Where the selected node id and your last-run query, with its parameters, are kept |

An explicit Bolt connection (`GRAPH_URI`) or embedded Relate store (`GRAPH_STORE`) is required. The server does not choose a default database.

The dialect says how nodes are identified and how the schema is read. If you use ArcadeDB with
`neo4j`, switch to `arcadedb`.

With Neo4j, installing [APOC](https://neo4j.com/docs/apoc/current/) is recommended: `get_schema` then
reads counts, types and connections in one call. Without it the server uses plain Cypher.

### Try them with example data

Needs Docker. The data is a smaller railway network, not the default database: 82 operational points
and 84 sections of line in Dalarna and Gävle.

```
(:Station | :Junction)-[:CONNECTS]->(:TrackSection)-[:CONNECTS]->(:Station | :Junction)
```

```bash
mkdir graph-explorer-demo && cd graph-explorer-demo
curl -fsSLO https://raw.githubusercontent.com/abergkvist/mcp-graph-explorer/main/docker/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/abergkvist/mcp-graph-explorer/main/docker/seed.cypher
docker compose up -d neo4j-seed
```

Use the Neo4j configuration above with `"GRAPH_PASSWORD": "graphexplorer"`. Stop the database with
`docker compose down`.

`docker compose up -d` also starts the other two databases with the same data:

| Database | Settings |
|---|---|
| Memgraph | `"GRAPH_URI": "bolt://localhost:7688"`, `"GRAPH_DIALECT": "memgraph"`, no user or password |
| ArcadeDB | `"GRAPH_URI": "bolt://localhost:7692"`, `"GRAPH_USER": "root"`, `"GRAPH_PASSWORD": "graphexplorer"`, `"GRAPH_DATABASE": "graph"`, `"GRAPH_DIALECT": "arcadedb"` |

## Studio

The studio is a local web app for working with your databases without an MCP client: several
named connections, query tabs, history, saved queries, results side by side and a schema browser.
It uses the same view, limits and read-only check as the MCP server.

```bash
npx mcp-graph-explorer studio [--port 7400] [--no-open]
```

It listens on `http://127.0.0.1:7400/` and opens the browser (not with `--no-open`). The first start
adds the example graph as the connection "Example: trains". Connections, history and saved queries
are kept in `studio.json`, in `~/Library/Application Support/mcp-graph-explorer/` on macOS,
`%APPDATA%\mcp-graph-explorer\` on Windows and `$XDG_CONFIG_HOME/mcp-graph-explorer/` (default
`~/.config/`) on Linux. Set `GRAPH_EXPLORER_STUDIO_DIR` to use another directory. Passwords are not
in that file, see [Security](#studio-1).

| macOS | Windows, Linux | Does |
|---|---|---|
| ⌘↵ | Ctrl+Enter | Run the draft (in the editor) |
| ⇧⌘↵ | Shift+Ctrl+Enter | Run the selection, or the draft if nothing is selected |
| ⌥N | Alt+N | New tab on the active connection, focus in its editor |
| ⌥W | Alt+W | Close the active tab |
| ⌃1 … ⌃9 | Alt+1 … Alt+9 | Go to tab 1–9, focus in its editor |
| ⌥K | Alt+K | Open the palette: connections, open tabs, actions |
| ⌥I | Alt+I | Open the assistant with focus in its prompt, or close it when focus is there |
| ⌘B | Ctrl+B | Show or hide the sidebar |
| Esc | Esc | Close a popover, dialog or the palette |

On macOS the tabs are ⌃1–9, not ⌥1–9, because Option+digit types `@ $ | [ ] { }` on Swedish and
German layouts, which Cypher needs. The ⌨ button in the studio shows the list for your platform.

### Assistant

The assistant (✦ Assistant, ⌥I / Alt+I) answers questions about the active connection's graph. It
reads the schema, runs read-only queries to explore, and hands you the query it used: **Open in new
tab** runs it in a tab, **Replace draft** puts it in your editor. A failed query has an **Explain**
button, and the editor a **Plan** button (not for Relate, which shows no plans). There is one chat per
connection, kept in the page's memory only: a reload starts empty.

If the connection has an **Ontology file** (set in the connection form: an absolute path you type, since the
browser cannot give one), the assistant also reads it, and again whenever it changes, before it writes
Cypher. See [Telling the model what the graph means](#telling-the-model-what-the-graph-means).

### AI configuration

Open the AI settings from the panel's ⚙ or from the palette, choose a provider and a model, and save.
The model list comes from the provider; you can also type a model name.

| Provider | Needs | Environment variable |
|---|---|---|
| Claude (Anthropic API) | an API key from [console.anthropic.com](https://console.anthropic.com/settings/keys) | `ANTHROPIC_API_KEY` |
| ChatGPT (OpenAI API) | an API key from [platform.openai.com](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` |
| Ollama (local) | Ollama running, by default at `http://localhost:11434`; no key | |

A Claude or ChatGPT subscription is not an API key: the API is billed on its own. A key you paste is
kept in the OS keychain if you tick "Remember in keychain", otherwise until the studio stops. Without
a stored key the studio uses the environment variable, read when it starts.

With Ollama, the model must be able to call tools. `ollama show <model>` lists `tools` under
Capabilities, and the settings warn about a model that cannot. Llama 3.1 and later, Qwen 3, Mistral
Small 3 and Gemma 4 can, for example. Small local models often answer in text without handing you a
query. The panel then shows the last query the assistant ran.

The assistant stops after the number of tool calls set in the settings (default 20, 1 to 50) and says
so. When the model asks for several tools at once in its last step, they all run, so a question can
pass the limit by those few calls. A question is aborted after 3 minutes.

## Security

### Read-only by default

The queries are written by a language model. It can misunderstand you, and text stored in your
data can influence what it does. Therefore the server is read-only unless you say otherwise.

With Relate the store is opened read-only and the engine rejects every write. Write mode is not
supported: the server refuses to start. `LOAD CSV` is not available, so a query cannot read files
or network addresses.

In read mode the server checks every query before sending it. A query is rejected if it has a write
clause (`CREATE`, `INSERT`, `MERGE`, `SET`, `DELETE`, `REMOVE`, `DROP`, `FOREACH`), an administration
command such as `ALTER`, `GRANT` or `TERMINATE` (also after a `USE` or `CYPHER` prefix), or a call to a
procedure whose name says it writes. The check reads the text, so a variable named like a
clause (`set`) can be rejected; write it in backticks. The transaction rules below still apply behind
the check.

Over BOLT, the server runs every query in a read-mode transaction that is always rolled back, so the
database itself rejects writes. ArcadeDB is an exception, see below. The rest of this section is
about databases over BOLT, except [What is sent to the model](#what-is-sent-to-the-model) and
[Studio](#studio-1).

Memgraph ignores read mode for auto-commit queries. The server uses them only for two fixed statements,
`SHOW INDEX INFO` and `SHOW CONSTRAINT INFO`, which Memgraph refuses inside a transaction.

### ArcadeDB

ArcadeDB (tested: 26.10.2) does not reject writes in read mode. Changes to data are rolled back,
but without an error, so the answer can look as if something was written. **Schema changes are
kept**, such as indexes, constraints and new empty types. The check before sending is what stops
schema changes there.

### Write mode

Setting `GRAPH_ACCESS_MODE=write` is your decision. Know what it means:

- The model's `query_cypher` can **create, change and delete data**, and it is committed immediately.
  There is no undo.
- If you have chosen "Always allow" for `query_cypher` in Claude Desktop, **you are not asked** before a
  write.
- Only `query_cypher` writes. `show_result` and the Cypher editor reject queries that write;
  `get_view_query`, schema reading, expanding and selection stay read-only.
- The view does not say that something was written; only the model is told what changed.
- Use it against data you can restore.

### What read mode does not stop

- The check before sending looks at procedure names after `CALL`, not at functions. A function that
  runs Cypher, such as `apoc.cypher.runFirstColumnSingle`, is stopped only by the database's
  read-mode transaction.
- `LOAD CSV` only reads, but it reads from the **database server**: files in Memgraph, network
  addresses in Neo4j.
- Procedures installed in your database may have side effects outside the transaction. Those whose
  names do not reveal it still run.
- Neo4j administration commands that are not writes: `TERMINATE TRANSACTIONS` is rejected, also after a `USE`
  or `CYPHER` prefix, but with an administrator login `SHOW TRANSACTIONS` still shows other users' query text and parameters.
  Neo4j Community Edition has no restricted users, so do not point the server at a shared instance there.

If your database edition supports users with limited rights, connect with one that can only read.

### What is sent to the model

Schema example values (for properties with few values, up to 10 of them), the data returned by `query_cypher` (up to 100 nodes, 100 relationships and
20,000 characters per call), `show_result` summaries (including up to 50 table rows), the selected
node with its neighbors, and, when the model calls `get_view_query`, the query you ran with its
parameters and a summary of its result are sent to the model. The view also puts the selected node
or relationship with its properties, and your own query with its parameters, in the model context
(long values are cut). The complete graph of a shown result is part of the tool result, which the
client may keep with the conversation (Claude Desktop does).

### Studio

- The studio listens on **127.0.0.1 only**. Every request must have the `Host` `127.0.0.1:<port>`
  or `localhost:<port>`, and every API call the random token of this session, which is in the served
  page, and no `Origin` but the studio's own. A web page that you open elsewhere, or one whose name
  resolves to 127.0.0.1, gets 403.
- **Passwords never reach the browser** and are never written to `studio.json`. They stay in the
  studio process, and in the OS keychain only if you tick "Remember in keychain" (through the
  optional `@napi-rs/keyring`). Otherwise the studio asks for them again after a restart.
- Every connection is **read-only** unless you turn on "Allow writes on this connection". Then
  queries from the editor are committed, and the studio shows it with a red frame, a red Run button
  and a "Write mode" badge. Relate connections are always read-only. Read connections use the same
  check before sending as the MCP server.

### Studio assistant

- **The assistant only reads**, also on a write connection. Its queries use the check before sending,
  and a query that changes data is refused before the database sees it. A change it suggests is not
  run: it opens in a tab without running, and you press Run.
- **The assistant does not reach outside the database.** It refuses `LOAD CSV` and calls under
  `apoc.load`, `apoc.import`, `apoc.export`, `apoc.cypher`, `apoc.periodic`, `apoc.do`, `apoc.when`, `apoc.case` and `apoc.spatial.geocode` (and
  Memgraph's `json_util` and `migrate`), which read files or URLs, or run Cypher from a string. It
  passes such a query to you instead, and it opens in a tab without running. This applies only to the
  assistant: the editor and the MCP server still run `LOAD CSV` and `apoc.load`, so imports work.
- **Prompt injection.** Database values, schema examples and the ontology file reach the model.
  Injected text can make it run read queries without asking, so the assistant refuses queries that
  reach outside the database (see above). For untrusted data, also use a database user without
  outbound network or file access.
- **Keys stay in the studio server.** They are never sent to the browser, written to `studio.json` or
  logged, and an error from the provider is shown without the key. The browser only learns where a
  key is kept.
- **Limits.** The [limits](#limits) of the MCP server apply to every query the assistant runs, and it
  has a cap on tool calls and a 3 minute timeout per question, see
  [AI configuration](#ai-configuration). Stop, or closing the page, ends the run.
- **What is sent to the provider:** the schema, with example values; the data of the queries the
  assistant runs (up to 100 nodes, 100 relationships and 20,000 characters per call), the query plans
  it asks for, and summaries of the queries it suggests (including up to 50 table rows); the chat so far,
  without the tool calls, outputs and thinking of earlier questions; and with each question its context, as data in the question: the active tab's
  query, the editor selection, the selected node (id, labels and caption) and the last query error.
  With Ollama this stays on your machine; with Claude and ChatGPT it goes to Anthropic or OpenAI.
- Memgraph cannot PROFILE inside a transaction, so the assistant gets only EXPLAIN plans there.

## Limits

At most 1,000 rows, 500 nodes and 2,000 relationships per result, a 30 second query timeout, and a
size limit on what the view receives. The model and the view are told how many of
how many were loaded; above 1,000 rows the total is a lower bound.

- A query that starts with `PROFILE` runs to the end, past the first 1,000 rows, so that its profile
  is complete. Only the first 1,000 rows are returned, but on a large graph it takes as long as the
  whole query.

- Relate holds the whole result of a query in memory before it is cut, so a query that produces
  millions of rows can use gigabytes. The 30 second timeout is the only bound.
- With Relate the graph view is tested in Claude Desktop only; over BOLT also in Codex desktop and
  GitHub Copilot in VS Code. Other clients are untested.
- In Claude Desktop, the side panel is not available to every organization; the view also works inside the chat.
- The selected node and your last-run query are shared between chats: the last click or run wins.
- Expanded nodes, dragged positions, the chosen layout and your edited query are gone if the view is
  reloaded. The model can still read the query you ran until it shows a new result.
- Results shown by earlier versions have no Cypher button.

## Development

Building from source needs pnpm:

```bash
git clone https://github.com/abergkvist/mcp-graph-explorer.git
cd mcp-graph-explorer
pnpm install
pnpm build
```

The packages:

- `normalizer`: turns database results into one graph or table shape, with no MCP dependencies; used by `server`, `core`, `ui-core` and `view`.
- `core`: dialects, runner, limits, schema, summary and the write guard, with no MCP code; private and not published; used by `server`.
- `server`: the published `mcp-graph-explorer` package, the MCP tools and the Bolt and Relate runners; bundles `normalizer`, `core` and the built `view` (which contains `ui-core`).
- `ui-core`: the graph and table components, source only; private and not published, like `core`; used by `view`.
- `view`: the MCP Apps shell around `ui-core` (React, shadcn/ui, Sigma, CodeMirror), built into one HTML file for `server`.
- `studio`: the studio's local HTTP server on top of `core`, and its app around `ui-core`, built into one HTML file; private, bundled into `server`, which starts it with `studio`.

To work on `ui-core` without a host or a database, start the fixtures page with
`pnpm --filter @mcp-graph-explorer/ui-core dev` and open `/?fixture=graph`
(also `table`, `value`, `empty`, `cut`; add `&theme=dark`).

To work on the studio, `pnpm --filter @mcp-graph-explorer/studio dev` rebuilds the app on every
change. Start the built server with `node packages/server/dist/index.js studio`. It serves its own
copy of the app, so after a change run `pnpm --filter mcp-graph-explorer build` and reload the
page; restart the server only after changing the studio's server code.

To run your build, use these in the [configuration](#quick-start), with absolute paths:

```json
"command": "/absolute/path/to/node",
"args": ["/absolute/path/to/mcp-graph-explorer/packages/server/dist/index.js"]
```

```bash
pnpm test               # builds and runs the unit tests, no database server needed
pnpm smoke              # packs, installs and starts the package
node packages/server/scripts/make-store.mjs   # rebuilds data/trains.rl from data/source/
node packages/server/scripts/fetch-source.mjs <GTFS directory>   # refreshes data/source/
pnpm test:integration   # needs the databases from docker compose
pnpm --filter @mcp-graph-explorer/view dev   # the view with example data
```

### Adding a dialect

Each database has a file in [`packages/core/src/dialects/`](packages/core/src/dialects/) with its
Cypher in plain text. To add or adapt one:

1. Copy the file closest to your database.
2. Set `name`, `idExpr`, `toIdParam` and `readSchema`. `readGeneric` in `generic.ts` is a starting
   point that uses portable Cypher.
3. Register it in `dialects/index.ts`.
4. Add the value to `choices` for `GRAPH_DIALECT` in `server.json`.
5. Run `pnpm build`.

### Releasing

1. Set the new version in `packages/server/package.json` and twice in `server.json`, and merge.
2. Tag it and push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`. The `release.yml` workflow
   checks the versions, builds, tests, stages the package on npm and creates the GitHub release.
3. Approve the staged version with 2FA, on npmjs.com or with `npm stage approve`.
4. When it is live on npm, start the `publish-registry.yml` workflow.

Design notes are in [docs/](https://github.com/abergkvist/mcp-graph-explorer/tree/main/docs) (the first version's design and plan are in Swedish).

## Data

The default database is built from the files in
[data/source/](https://github.com/abergkvist/mcp-graph-explorer/tree/main/data/source):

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

## License

[Apache-2.0](https://github.com/abergkvist/mcp-graph-explorer/blob/main/LICENSE) for the code. The
data is not covered by it: the publisher's terms apply to the RINF data (in `docker/seed.cypher`,
`data/source/rinf_sections.csv`, `data/trains.rl` and the npm package's `dist/example.rl`), and the
Trafiklab data is CC0 1.0.
