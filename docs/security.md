# Security

## Before you connect your database

- The server is **read-only by default**. It checks every query before sending it and relies on the
  database to enforce read mode as well.
- **ArcadeDB enforces it from 26.12.1.** Older versions keep schema changes even in read mode, see
  [ArcadeDB](#arcadedb).
- Query results are [sent to the language model](#what-is-sent-to-the-model).

## Read-only by default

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
database itself rejects writes. Older versions of ArcadeDB are an exception, see below. The rest of this section is
about databases over BOLT, except [What is sent to the model](#what-is-sent-to-the-model) and
[Studio](#studio).

Memgraph ignores read mode for auto-commit queries. The server uses them only for two fixed statements,
`SHOW INDEX INFO` and `SHOW CONSTRAINT INFO`, which Memgraph refuses inside a transaction.

## ArcadeDB

ArcadeDB 26.12.1 rejects writes and schema changes in read mode (tested: indexes and constraints).

Older versions (tested: 26.10.2) do not. Changes to data are rolled back, but without an error, so
the answer can look as if something was written. **Schema changes are kept**, such as indexes,
constraints and new empty types. There the check before sending is what stops schema changes, so
upgrade, or use it only with data you can restore.

## Write mode

Setting `GRAPH_ACCESS_MODE=write` is your decision. Know what it means:

- The model's `query_cypher` can **create, change and delete data**, and it is committed immediately.
  There is no undo.
- If you have chosen "Always allow" for `query_cypher` in Claude Desktop, **you are not asked** before a
  write.
- Only `query_cypher` writes. `show_result` and the Cypher editor reject queries that write;
  `get_view_query`, schema reading, expanding and selection stay read-only.
- The view does not say that something was written; only the model is told what changed.
- Use it against data you can restore.

## What read mode does not stop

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

## What is sent to the model

Schema example values (for properties with few values, up to 10 of them), the data returned by `query_cypher` (up to 100 nodes, 100 relationships and
20,000 characters per call), `show_result` summaries (including up to 50 table rows), the selected
node with its neighbors, and, when the model calls `get_view_query`, the query you ran with its
parameters and a summary of its result are sent to the model. The view also puts the selected node
or relationship with its properties, and your own query with its parameters, in the model context
(long values are cut). The complete graph of a shown result is part of the tool result, which the
client may keep with the conversation (Claude Desktop does).

## Studio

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

## Studio assistant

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
- **The ChatGPT sign-in** also stays in the studio server. The refresh token, the client id and your email address are
  kept in memory, or in the keychain if you tick "Remember in keychain"; the access token, which lasts an hour, only in
  memory. The browser learns your email address and where the sign-in is kept. `studio.json` holds the ids OpenAI knows
  the studio and your account by, which give no access. During a sign-in the studio listens on a second port on
  `127.0.0.1`, for at most 10 minutes, and accepts only the answer to that sign-in.
- **Limits.** The [limits](mcp.md#limits) of the MCP server apply to every query the assistant runs, and it
  has a cap on tool calls and a 3 minute timeout per question, see
  [AI configuration](studio.md#ai-configuration). Stop, or closing the page, ends the run.
- **What is sent to the provider:** the schema, with example values; the data of the queries the
  assistant runs (up to 100 nodes, 100 relationships and 20,000 characters per call), the query plans
  it asks for, and summaries of the queries it suggests (including up to 50 table rows); the chat so far,
  without the tool calls, outputs and thinking of earlier questions; and with each question its context, as data in the question: the active tab's
  query, the editor selection, the selected node (id, labels and caption) and the last query error.
  With Ollama this stays on your machine; with Claude and ChatGPT it goes to Anthropic or OpenAI. With your ChatGPT
  plan the requests ask OpenAI not to store the answers (`store: false`).
- Memgraph cannot PROFILE inside a transaction, so the assistant gets only EXPLAIN plans there.
