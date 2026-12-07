import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { ContextSnapshot, ThemeMode } from "../shared/types.js";

const APP_VERSION = "0.1.0";
const APP_RESOURCE_URI = "ui://agy-context-pane/app.html";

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

function resolveUiHtmlPath(): string {
  if (process.env.AGY_CONTEXT_PANE_HTML && existsSync(process.env.AGY_CONTEXT_PANE_HTML)) {
    return process.env.AGY_CONTEXT_PANE_HTML;
  }
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(currentDir, "ui", "index.html"),
    resolve(currentDir, "..", "dist", "ui", "index.html"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Unable to locate bundled UI HTML. Checked: ${candidates.join(", ")}`);
}

function loadUiHtml(): string {
  const htmlPath = resolveUiHtmlPath();
  return readFileSync(htmlPath, "utf8");
}

function createPlaceholderSnapshot(brainDir: string, themeMode: ThemeMode): ContextSnapshot {
  return {
    version: APP_VERSION,
    generatedAt: new Date().toISOString(),
    selectionMode: "latest",
    lockedConversationId: null,
    themeMode,
    activeSession: null,
    latestTurn: null,
    modelLimit: null,
    recentTurns: [],
    sessions: [],
    brainDir,
    warnings: ["Milestone 0 minimal shell: transcript parser arrives in Milestone 1."],
  };
}

async function main(): Promise<void> {
  const { brainDir } = parseArgs(process.argv.slice(2));
  let themeMode: ThemeMode = "auto";

  const server = new McpServer({
    name: "agy-context-pane",
    version: APP_VERSION,
  });

  registerAppResource(
    server,
    "Context Monitor View",
    APP_RESOURCE_URI,
    {
      description: "Antigravity native sidebar UI for context window and cache monitoring.",
      mimeType: RESOURCE_MIME_TYPE,
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: APP_RESOURCE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: loadUiHtml(),
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    }),
  );

  registerAppTool(
    server,
    "open_context_pane",
    {
      title: "Context Monitor",
      description:
        "Open the Context Monitor sidebar view to inspect live context window tokens and cache efficiency.",
      inputSchema: {
        conversationId: z.string().optional().describe("Optional conversation ID to focus"),
      },
      _meta: {
        ui: {
          resourceUri: APP_RESOURCE_URI,
        },
        "com.google.antigravity/ui": {
          entrypoints: [{ type: "aux_pane", title: "Context" }],
        },
      },
    },
    async () => {
      const snapshot = createPlaceholderSnapshot(brainDir, themeMode);
      return {
        content: [
          {
            type: "text" as const,
            text: `Context Monitor v${APP_VERSION} ready (Milestone 0 shell).`,
          },
        ],
        structuredContent: snapshot as unknown as Record<string, unknown>,
      };
    },
  );

  registerAppTool(
    server,
    "get_context_snapshot",
    {
      title: "Get Context Snapshot",
      description: "App-only tool that fetches the current context window snapshot.",
      inputSchema: {
        conversationId: z.string().optional(),
        forceRefresh: z.boolean().optional(),
      },
      _meta: {
        ui: {
          visibility: ["app"],
        },
      },
    },
    async () => {
      const snapshot = createPlaceholderSnapshot(brainDir, themeMode);
      return {
        content: [{ type: "text" as const, text: "Snapshot refreshed." }],
        structuredContent: snapshot as unknown as Record<string, unknown>,
      };
    },
  );

  registerAppTool(
    server,
    "set_pane_preferences",
    {
      title: "Set Pane Preferences",
      description: "App-only tool that persists theme mode and conversation lock state.",
      inputSchema: {
        themeMode: z.enum(["auto", "dark", "light"]).optional(),
        lockedConversationId: z.string().nullable().optional(),
      },
      _meta: {
        ui: {
          visibility: ["app"],
        },
      },
    },
    async (args) => {
      if (args.themeMode) {
        themeMode = args.themeMode;
      }
      const snapshot = createPlaceholderSnapshot(brainDir, themeMode);
      return {
        content: [{ type: "text" as const, text: "Preferences updated." }],
        structuredContent: snapshot as unknown as Record<string, unknown>,
      };
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[agy-context-pane] Fatal server error:", err);
  process.exit(1);
});
