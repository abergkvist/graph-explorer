export type Command = { run: "mcp" } | { run: "studio"; argv: string[] } | { run: "usage"; message: string; exitCode: 0 | 1 };

const USAGE = `Usage:
  graph-explorer [--port <0-65535>] [--no-open]   Open the studio
  graph-explorer mcp                              Start the MCP server (stdio)`;

/** `interactive` is false when an MCP client starts the process: opening a browser there would only confuse. */
export function parseCommand(argv: string[], interactive: boolean): Command {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h") return { run: "usage", message: USAGE, exitCode: 0 };
  if (command === "mcp" && !rest.length) return { run: "mcp" };
  if (command === "studio") return { run: "studio", argv: rest };
  if (command?.startsWith("-") || (command === undefined && interactive)) return { run: "studio", argv };
  const hint = 'To run as an MCP server, add the argument "mcp". To open the studio, use "studio".';
  return { run: "usage", message: command === undefined ? `${hint}\n\n${USAGE}` : USAGE, exitCode: 1 };
}
