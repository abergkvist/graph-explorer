#!/usr/bin/env node
// The old name of @abergkvist/graph-explorer. It ignored unknown arguments, so this does too.
if (process.argv[2] !== "studio") process.argv.splice(2, Infinity, "mcp");
console.error("mcp-graph-explorer has moved to @abergkvist/graph-explorer");
await import("@abergkvist/graph-explorer/dist/index.js");
