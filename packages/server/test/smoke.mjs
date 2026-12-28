// Packs the server, installs the tarball in an empty directory and talks to it over stdio. No database server.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const server = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(readFileSync(join(server, "package.json"), "utf8"));
const temp = mkdtempSync(join(tmpdir(), "gx-smoke-"));
const client = new Client({ name: "smoke", version: "0" });
const oldClient = new Client({ name: "smoke-old-name", version: "0" });
const countTrips = { name: "query_cypher", arguments: { query: "MATCH (t:Trip) RETURN count(t) AS n" } };
try {
  const legacy = fileURLToPath(new URL("../../legacy", import.meta.url));
  for (const cwd of [server, legacy]) execFileSync("pnpm", ["pack", "--pack-destination", temp], { cwd, stdio: "inherit" });
  const tarballs = readdirSync(temp).filter((file) => file.endsWith(".tgz")).map((file) => join(temp, file));
  assert.equal(tarballs.length, 2);
  const project = mkdtempSync(join(temp, "project-"));
  execFileSync("npm", ["install", ...tarballs], { cwd: project, stdio: "inherit" });
  const installed = join(project, "node_modules", pkg.name);

  const env = {
    PATH: process.env.PATH,
    GRAPH_STORE: join(installed, "dist/example.rl"),
    GRAPH_STATE_DIR: join(temp, "state"),
  };
  await client.connect(new StdioClientTransport({ command: join(project, "node_modules/.bin/graph-explorer"), args: ["mcp"], env }));
  assert.equal(client.getServerVersion().version, pkg.version);
  const { tools } = await client.listTools();
  assert.equal(tools.filter((t) => ["get_schema", "query_cypher", "show_result"].includes(t.name)).length, 3);
  const uri = tools.find((t) => t.name === "show_result")._meta.ui.resourceUri;
  const html = (await client.readResource({ uri })).contents[0].text;
  assert.ok(!html.includes("The view is not built"));
  assert.ok(html.length > 500_000);
  assert.ok(existsSync(join(installed, "dist/view-licenses.md")));
  assert.ok(existsSync(join(installed, "LICENSE")) && existsSync(join(installed, "README.md")));
  assert.ok(existsSync(join(installed, "dist/example.rl")));
  const answer = await client.callTool(countTrips);
  assert.ok(!answer.isError, answer.content[0].text);
  assert.deepEqual(JSON.parse(answer.content[0].text).table.rows, [[2949]]);

  // An old configuration: the old name, no arguments.
  await oldClient.connect(new StdioClientTransport({ command: join(project, "node_modules/.bin/mcp-graph-explorer"), env }));
  assert.equal(oldClient.getServerVersion().version, pkg.version);
  const oldAnswer = await oldClient.callTool(countTrips);
  assert.deepEqual(JSON.parse(oldAnswer.content[0].text).table.rows, [[2949]]);

  // The studio: a page with a token, and an API that wants it.
  assert.ok(existsSync(join(installed, "dist/studio-licenses.md")));
  const studio = spawn(join(project, "node_modules/.bin/graph-explorer"), ["studio", "--port", "0", "--no-open"], {
    env: { PATH: process.env.PATH, GRAPH_EXPLORER_STUDIO_DIR: join(temp, "studio") },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    let out = "";
    const url = await new Promise((resolve, reject) => {
      studio.on("exit", (code) => reject(new Error(`studio exited with ${code}`)));
      studio.stdout.on("data", (chunk) => {
        out += chunk;
        const found = out.match(/graph-explorer studio: (http:\/\/\S+)/);
        if (found) resolve(found[1]);
      });
    });
    const page = await fetch(url);
    assert.equal(page.status, 200);
    const text = await page.text();
    assert.ok(!text.includes("The studio is not built"));
    const token = text.match(/<meta name="studio-token" content="([^"]*)"/)?.[1];
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal((await fetch(new URL("api/connections", url))).status, 403);
    const listed = await fetch(new URL("api/connections", url), { headers: { "x-studio-token": token } });
    assert.equal(listed.status, 200);
    assert.ok((await listed.json()).some((c) => c.name === "Example: trains"));
  } finally {
    studio.kill();
  }
  console.log("smoke: ok");
} finally {
  await client.close();
  await oldClient.close();
  rmSync(temp, { recursive: true, force: true });
}
