import { cpSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");

const targetDir =
  process.env.AGY_PLUGIN_TARGET_DIR ||
  join(homedir(), ".gemini", "config", "plugins", "agy-context-pane");

const requiredFiles = [
  { src: join(rootDir, "plugin", "plugin.json"), dest: join(targetDir, "plugin.json") },
  { src: join(rootDir, "plugin", "mcp_config.json"), dest: join(targetDir, "mcp_config.json") },
  {
    src: join(rootDir, "plugin", "assets", "logo.svg"),
    dest: join(targetDir, "assets", "logo.svg"),
  },
  { src: join(rootDir, "dist", "server.mjs"), dest: join(targetDir, "dist", "server.mjs") },
  {
    src: join(rootDir, "dist", "ui", "index.html"),
    dest: join(targetDir, "dist", "ui", "index.html"),
  },
];

for (const item of requiredFiles) {
  if (!existsSync(item.src)) {
    throw new Error(`Missing build artifact: ${item.src}. Run "pnpm run build" first.`);
  }
}

mkdirSync(targetDir, { recursive: true });
for (const item of requiredFiles) {
  mkdirSync(dirname(item.dest), { recursive: true });
  cpSync(item.src, item.dest, { force: true });
}

console.log(`[sync-plugin] Installed agy-context-pane to ${targetDir}`);
