import { homedir } from "node:os";
import { posix, win32 } from "node:path";

const APP = "mcp-graph-explorer";

/** Where studio.json lives. The override exists for tests and for portable setups. */
export function studioDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home: string = homedir()): string {
  if (env.GRAPH_EXPLORER_STUDIO_DIR) return env.GRAPH_EXPLORER_STUDIO_DIR;
  if (platform === "darwin") return posix.join(home, "Library", "Application Support", APP);
  if (platform === "win32") return win32.join(env.APPDATA ?? win32.join(home, "AppData", "Roaming"), APP);
  return posix.join(env.XDG_CONFIG_HOME || posix.join(home, ".config"), APP);
}
