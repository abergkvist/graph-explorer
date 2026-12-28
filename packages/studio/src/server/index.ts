import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import { createModelFactory, type ModelFactory } from "./agent/providers.ts";
import { createChatGpt } from "./chatgpt.ts";
import { createConnections } from "./connections.ts";
import { createHttpServer } from "./http.ts";
import { studioDir } from "./paths.ts";
import { studioRoutes } from "./routes.ts";
import { createSecrets } from "./secrets.ts";
import { openStore } from "./store.ts";

const USAGE = "Usage: graph-explorer [studio] [--port <0-65535>] [--no-open]";

export function parseStudioArgs(argv: string[]): { port: number; open: boolean } {
  let port = 7400;
  let open = true;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--no-open") open = false;
    else if (argv[i] === "--port") {
      const value = argv[++i];
      if (value === undefined || !/^\d+$/.test(value) || Number(value) > 65535) throw new Error(USAGE);
      port = Number(value);
    } else throw new Error(USAGE);
  }
  return { port, open };
}

function openBrowser(url: string): void {
  const [cmd, args]: [string, string[]] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", '""', url]] : ["xdg-open", [url]];
  const child = spawn(cmd, args, {
    stdio: "ignore",
    detached: true,
    ...(process.platform === "win32" ? { windowsVerbatimArguments: true, windowsHide: true } : {}),
  });
  child.on("error", (error) => console.error(`graph-explorer studio: could not open the browser: ${error.message}`));
  child.unref();
}

export async function startStudio(options: {
  argv: string[];
  html: () => string;
  /** Tests inject a mock model here. */
  makeModel?: ModelFactory;
}): Promise<{ url: string; close(): Promise<void> }> {
  let args;
  try {
    args = parseStudioArgs(options.argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  const store = openStore(studioDir());
  const secrets = createSecrets();
  const connections = createConnections(store, secrets);
  const chatgpt = createChatGpt({ store, secrets });
  const token = randomBytes(32).toString("base64url");
  const server = createHttpServer({ token, html: options.html, routes: studioRoutes(connections, store, { secrets, chatgpt, makeModel: options.makeModel ?? createModelFactory(secrets, chatgpt) }) });

  await new Promise<void>((resolve) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") console.error(`Port ${args.port} is in use. Start with --port <other>.`);
      else console.error(`graph-explorer studio: ${error.message}`);
      process.exit(1);
    });
    server.listen(args.port, "127.0.0.1", resolve);
  });

  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  console.log(`graph-explorer studio: ${url}`);
  if (args.open) openBrowser(url);

  const close = async () => {
    chatgpt.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    await connections.closeAll();
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void close().finally(() => process.exit(0)));
  return { url, close };
}
