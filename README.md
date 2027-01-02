# Graph Explorer

A Cypher editor with graph visualization for your graph databases. Keep several connections side by side:
[Neo4j](https://neo4j.com/), [Memgraph](https://memgraph.com/) and [ArcadeDB](https://arcadedb.com/) over BOLT, and
[Relate](https://relatedb.ai/) from a file. Free and open source.

Graph Explorer contains:

- **Studio**: a standalone Cypher editor with graph visualization. Connect ChatGPT, Claude or Ollama and ask
  questions about your graph.
- **MCP server**: for Claude Desktop, Claude Code, Codex and GitHub Copilot. With MCP Apps, the graph is shown
  right in the conversation, in clients that support it.
- **VS Code extension** (coming soon): the Cypher editor and the graph, inside VS Code.

It also supports the [Neo4j Ontology Graph Specification](https://neo4j.com/docs/ontology-graph-spec/) (OGS), which
makes it much easier for an agent to understand [what your graph means](#tell-the-agent-what-your-graph-means).

## Studio

![A Cypher query for the shortest path between two stations written with completion in the studio, shown as a graph in a geographic layout, then explored node by node](https://raw.githubusercontent.com/abergkvist/graph-explorer/main/docs/studio.gif)

```bash
npx @abergkvist/graph-explorer
```

This needs Node 22 or later, and opens the studio in your browser. Add a connection and start querying:

- **Write Cypher** with completion of keywords, labels, relationship types and properties from your own graph.
- **See the result** as a graph or a table. Expand nodes, search, filter by label and choose between force,
  hierarchy, radial, circular and geographic layouts.
- **Work with several databases**, in tabs, with a schema browser, history and saved queries.
- **Ask the assistant** in plain language. It reads the schema, explores with read-only queries and gives you the Cypher
  it used. It can also explain errors and query plans.

The studio runs on your own computer. The assistant uses your ChatGPT plan (Plus or Pro),
an API key for Claude or OpenAI, or a local Ollama model.

[More about the studio](https://github.com/abergkvist/graph-explorer/blob/main/docs/studio.md)

## MCP server

Ask about your graph in a chat and see the answer as an interactive graph.

![A question about a railway network answered as a graph in Claude Desktop, then explored with node properties, Cypher, a geographic layout and search](https://raw.githubusercontent.com/abergkvist/graph-explorer/main/docs/demo.gif)

In Claude Desktop, open Settings → Developer → Edit Config, add the server and restart:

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

[Claude Code, Codex, GitHub Copilot and all settings](https://github.com/abergkvist/graph-explorer/blob/main/docs/mcp.md)

## Databases

| Database | Connection | Dialect |
|---|---|---|
| [Neo4j](https://neo4j.com/) | BOLT | `neo4j` |
| [Memgraph](https://memgraph.com/) | BOLT | `memgraph` |
| [ArcadeDB](https://arcadedb.com/) | BOLT | `arcadedb` |
| [Relate](https://relatedb.ai/) | a local file, read-only | |

Other databases that speak Cypher over BOLT may work.

### Try it with example data

If you have no database, start Neo4j with a small railway network. This needs Docker:

```bash
mkdir graph-explorer-demo && cd graph-explorer-demo
curl -fsSLO https://raw.githubusercontent.com/abergkvist/graph-explorer/main/docker/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/abergkvist/graph-explorer/main/docker/seed.cypher
docker compose up -d neo4j-seed
```

Connect to `bolt://localhost:7687` with the user `neo4j` and the password `graphexplorer`. Stop it with
`docker compose down`.

`docker compose up -d` also starts the other two databases with the same data:

| Database | Connection |
|---|---|
| Memgraph | `bolt://localhost:7688`, dialect `memgraph`, no user or password |
| ArcadeDB | `bolt://localhost:7692`, user `root`, password `graphexplorer`, database `graph`, dialect `arcadedb` |

## Tell the agent what your graph means

A schema tells an agent what your graph contains, but not what it means. Point Graph Explorer to an
[OGS](https://neo4j.com/docs/ontology-graph-spec/) document, or a note of your own, and both the studio's assistant and the
MCP server let the model read it before it writes Cypher. [How to set it up](https://github.com/abergkvist/graph-explorer/blob/main/docs/ontology.md)

## Security

- **Read-only by default.** Queries that write are refused before they reach the database, unless you allow writes.
- **ArcadeDB older than 26.12.1 does not enforce read mode itself,** so there this check is what stops schema
  changes. Upgrade, or use it only with data you can restore.
- **Data goes to your AI provider.** The model gets the schema with example values and the results of the queries it runs. With
  Ollama, it stays on your computer.
- **Passwords, API keys and the ChatGPT sign-in** in the studio are kept in memory, or in the system keychain if you choose.

[All the details, and what the checks do not stop](https://github.com/abergkvist/graph-explorer/blob/main/docs/security.md)

## Upgrading from `mcp-graph-explorer`

The package is now `@abergkvist/graph-explorer`, and the MCP server needs the argument `mcp`. The old name still starts the
MCP server, but gets no new features. The server no longer opens an example graph or `bolt://localhost:7687` by itself: set
`GRAPH_URI` or `GRAPH_STORE`.

## Development

See [docs/development.md](https://github.com/abergkvist/graph-explorer/blob/main/docs/development.md) for building, testing and adding a database dialect.

## License

[Apache-2.0](https://github.com/abergkvist/graph-explorer/blob/main/LICENSE) for the code. The
data is not covered by it: the publisher's terms apply to the RINF data (in `docker/seed.cypher`,
`data/source/rinf_sections.csv` and `data/trains.rl`), and the
Trafiklab data is CC0 1.0.
