# MCP server

The model writes Cypher, and the server runs it. The answer is shown as a graph, a table or a single value in
an [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) view. Read
[Before you connect your database](security.md#before-you-connect-your-database) first.

## Clients

Over BOLT, the server is tested with Claude Desktop, Codex desktop and GitHub Copilot in VS Code; with Relate, in
Claude Desktop. It runs locally (stdio). Other
[clients with MCP Apps support](https://modelcontextprotocol.io/extensions/client-matrix) that can run a local
server should work. A client without it still gets the data as text, but shows no graph.

If a client cannot find `npx` (common with nvm), use its absolute path as `command` (`which npx`).
Without a database configured, the server stops with an error.

### Claude Desktop

Open Settings → Developer → Edit Config (`claude_desktop_config.json`) and add the server. If you already
have `mcpServers`, add only `graph-explorer` to it. Then restart Claude Desktop.

```json
{
  "mcpServers": {
    "graph-explorer": {
      "command": "npx",
      "args": ["-y", "@abergkvist/graph-explorer", "mcp"],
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

### Claude Code

```bash
claude mcp add graph-explorer -e GRAPH_URI=bolt://localhost:7687 -e GRAPH_USER=neo4j \
  -e GRAPH_PASSWORD=your-password -e GRAPH_DIALECT=neo4j \
  -- npx -y @abergkvist/graph-explorer mcp
```

### Codex desktop

Add the server to `~/.codex/config.toml`:

```toml
[mcp_servers.graph_explorer]
command = "npx"
args = ["-y", "@abergkvist/graph-explorer", "mcp"]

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
args = ["GRAPH_URI=bolt://localhost:7687", "GRAPH_USER=neo4j", "GRAPH_PASSWORD=your-password", "GRAPH_DIALECT=neo4j", "npx", "-y", "@abergkvist/graph-explorer", "mcp"]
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
      "args": ["-y", "@abergkvist/graph-explorer", "mcp"],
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

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `GRAPH_URI` | none | Bolt address |
| `GRAPH_USER`, `GRAPH_PASSWORD` | empty | Login |
| `GRAPH_DATABASE` | server default | Database name |
| `GRAPH_DIALECT` | `neo4j` | `neo4j`, `memgraph`, `arcadedb` or `relatedb` |
| `GRAPH_ACCESS_MODE` | `read` | `read` or `write`, see [Security](security.md). Relate is `read` only |
| `GRAPH_STORE` | none | Path to an embedded Relate store. Not with Bolt settings |
| `GRAPH_ONTOLOGY` | none | Path to a file that says what the graph means, see [ontology.md](ontology.md) |
| `GRAPH_STATE_DIR` | platform data directory | Where the selected node id and your last-run query, with its parameters, are kept |

Either `GRAPH_URI` or `GRAPH_STORE` is required. The server does not choose a default database.

The dialect says how nodes are identified and how the schema is read. If you use ArcadeDB with
`neo4j`, switch to `arcadedb`.

With Neo4j, installing [APOC](https://neo4j.com/docs/apoc/current/) is recommended: `get_schema` then
reads counts, types and connections in one call. Without it the server uses plain Cypher.

## Relate stores

Set `GRAPH_STORE` to the **absolute path** of your Relate store:

```json
{
  "mcpServers": {
    "graph-explorer": {
      "command": "npx",
      "args": ["-y", "@abergkvist/graph-explorer", "mcp"],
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

Relate is used as a **single file, opened read-only**; reading does not change it.

Relate runs on macOS and Linux (x64 and arm64) and Windows (x64). **Linux x64 needs glibc 2.39 or
later**, so for example Ubuntu 22.04 and Debian 12 are too old. Tested on macOS arm64 and, for the
library and the store, on Linux (Debian 12 arm64, Debian 13 x64).

## What you can do

- **Graph, table or value**, depending on what the query returns.
- **Cypher** shows the query behind the result. Edit it and press Run (⌘↵ / Ctrl↵) to update the
  view; Reset brings back the model's query and result. The editor suggests keywords, labels,
  relationship types and properties as you type; Enter or Tab accepts. The editor only reads, also in write mode.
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
| `get_ontology` | the model | What the graph means, only with [`GRAPH_ONTOLOGY`](ontology.md) |
| `select_node`, `expand_node`, `run_view_query`, `reset_view_query`, `get_names`, `set_captions` | the view | Not visible to the model |

## What the model knows about the view

The view shares your selection and your own queries through MCP Apps' `updateModelContext`, and the
model can also look them up with `get_selection` and `get_view_query`. Some hosts accept the update
without passing it on (seen in Claude Desktop,
[ext-apps#852](https://github.com/modelcontextprotocol/ext-apps/issues/852)). If so, say "the
selected node" or "my query".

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
