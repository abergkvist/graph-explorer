#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { adapterFor, createRelateRunner, createRunner, readOntology, type OntologyFile } from "@mcp-graph-explorer/core";
import { parseCommand } from "./cli.ts";
import { loadConfig } from "./config.ts";
import { createSelectionStore } from "./selection.ts";
import { createServer } from "./server.ts";
import { createCaptionStore } from "./captions.ts";
import { createViewQueryStore } from "./view-query.ts";

// stdout belongs to MCP; log to stderr only.
function configOrExit() {
  try {
    return loadConfig(process.env);
  } catch (error) {
    console.error("graph-explorer:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

function serveMcp(): void {
  const config = configOrExit();
  const runner = config.relate
    ? createRelateRunner(config.relate.store)
    : createRunner(config);
  const adapter = adapterFor(config.dialect);
  const selection = createSelectionStore(config);
  const viewQuery = createViewQueryStore(config);
  const captions = createCaptionStore(config);

  const viewHtml = () => {
    try {
      return readFileSync(new URL("./view.html", import.meta.url), "utf8");
    } catch {
      return "<!doctype html><p>The view is not built. Run <code>pnpm build</code>.</p>";
    }
  };

  // Read once at startup and fail loudly: a server that silently serves no
  // ontology is worse than one that refuses to start, because the gap only shows
  // up as a wrong answer much later.
  let ontology: OntologyFile | undefined;
  if (config.ontologyPath) {
    try {
      ontology = readOntology(config.ontologyPath);
      console.error(`graph-explorer: ontology ${ontology.path} (${ontology.bytes} bytes, ${ontology.format})`);
    } catch (error) {
      console.error("graph-explorer:", error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  } else {
    console.error("graph-explorer: no GRAPH_ONTOLOGY set; get_ontology is not offered.");
  }

  if (config.accessMode === "write") {
    console.error("graph-explorer: WARNING: GRAPH_ACCESS_MODE=write. Queries can change and delete data.");
  }

  serveStdio(() => createServer({ runner, adapter, viewHtml, selection, viewQuery, captions, ontology }), {
    onerror: (error) => console.error("graph-explorer:", error.message),
  });
  process.stdin.on("end", () => void runner.close());
}

const studioHtml = () => {
  try {
    return readFileSync(new URL("./studio.html", import.meta.url), "utf8");
  } catch {
    return "<!doctype html><p>The studio is not built. Run <code>pnpm build</code>.</p>";
  }
};

const command = parseCommand(process.argv.slice(2), process.stdin.isTTY === true);
if (command.run === "usage") {
  console.error(command.message);
  process.exit(command.exitCode);
}
// The studio needs no GRAPH_* settings, so it runs before anything MCP-specific.
if (command.run === "studio") {
  const { startStudio } = await import("@mcp-graph-explorer/studio/server");
  await startStudio({ argv: command.argv, html: studioHtml, exampleStore: fileURLToPath(new URL("./example.rl", import.meta.url)) });
} else serveMcp();
