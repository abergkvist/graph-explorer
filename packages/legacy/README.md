# mcp-graph-explorer has moved

The package is now [`@abergkvist/graph-explorer`](https://www.npmjs.com/package/@abergkvist/graph-explorer).
This one only starts the new package's MCP server. In your client's configuration, change the arguments to
`["-y", "@abergkvist/graph-explorer", "mcp"]`. A database is now required: set `GRAPH_URI` or `GRAPH_STORE`.
