import { homedir } from "node:os";
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createContextPaneServer } from "./mcp-server.js";

function parseArgs(argv: string[]): { dataDir: string; brainDir: string } {
  let dataDir = join(homedir(), ".gemini", "config", "plugins", "agy-context-pane", "data");
  let brainDir = process.env.AGY_BRAIN_DIR || join(homedir(), ".gemini", "antigravity", "brain");

  for (const arg of argv) {
    if (arg.startsWith("--data-dir=")) {
      dataDir = arg.slice("--data-dir=".length);
    } else if (arg.startsWith("--brain-dir=")) {
      brainDir = arg.slice("--brain-dir=".length);
    }
  }

  return { dataDir, brainDir };
}

const server = createContextPaneServer(parseArgs(process.argv.slice(2)));
server.connect(new StdioServerTransport()).catch((err) => {
  console.error("[agy-context-pane] Fatal server error:", err);
  process.exitCode = 1;
});
