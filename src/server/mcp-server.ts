import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ContextSnapshot } from "../shared/types.js";
import { APP_VERSION, SessionManager, type SessionManagerOptions } from "./session-manager.js";

const APP_RESOURCE_URI = "ui://agy-context-pane/app.html";

function loadUiHtml(): string {
  const configuredPath = process.env.AGY_CONTEXT_PANE_HTML;
  if (configuredPath && existsSync(configuredPath)) {
    return readFileSync(configuredPath, "utf8");
  }
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(currentDir, "ui", "index.html"),
    resolve(currentDir, "..", "dist", "ui", "index.html"),
    resolve(currentDir, "..", "..", "dist", "ui", "index.html"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate, "utf8");
    }
  }
  throw new Error(`Unable to locate bundled UI HTML. Checked: ${candidates.join(", ")}`);
}

function summarize(snapshot: ContextSnapshot): string {
  const { activeSession, latestTurn, modelLimit, selectionMode, warnings } = snapshot;
  if (!activeSession || !latestTurn) {
    return (
      (selectionMode === "locked" ? warnings[0] : undefined) ??
      "No sessions with recorded model turns."
    );
  }
  const metrics = [
    latestTurn.model.replace(/\s+/g, " ").trim() || "unknown",
    `${latestTurn.totalInputTokens.toLocaleString("en-US")} input tokens`,
  ];
  if (modelLimit?.usagePct != null) {
    metrics.push(`${modelLimit.usagePct}% of context window`);
  }
  metrics.push(`${latestTurn.cacheRatioPct}% cache hit`);
  return `${activeSession.title} · ${metrics.join(" · ")}`;
}

export function createContextPaneServer(
  options: SessionManagerOptions & { htmlLoader?: () => string },
): McpServer {
  const sessions = new SessionManager(options);
  const htmlLoader = options.htmlLoader ?? loadUiHtml;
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
          text: htmlLoader(),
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
          entrypoints: [
            { type: "aux_pane", title: "Context" },
            { type: "global", title: "Context Monitor" },
          ],
        },
      },
    },
    async (args) => {
      const snapshot = await sessions.getSnapshot(args);
      return {
        content: [{ type: "text", text: summarize(snapshot) }],
        structuredContent: { ...snapshot },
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
    async (args) => ({
      content: [{ type: "text", text: "Snapshot refreshed." }],
      structuredContent: { ...(await sessions.getSnapshot(args)) },
    }),
  );

  registerAppTool(
    server,
    "set_pane_preferences",
    {
      title: "Set Pane Preferences",
      description:
        "App-only tool that persists appearance, conversation lock, alert and polling settings, custom model limits, and prompt templates.",
      inputSchema: {
        themeMode: z.enum(["auto", "dark", "light"]).optional(),
        localeMode: z.enum(["auto", "zh-CN", "en"]).optional(),
        lockedConversationId: z.string().nullable().optional(),
        warnThresholdPct: z.number().int().min(10).max(98).optional(),
        dangerThresholdPct: z.number().int().min(11).max(99).optional(),
        pollIntervalMs: z
          .union([z.literal(0), z.literal(3000), z.literal(5000), z.literal(10000)])
          .optional(),
        customModelLimits: z.record(z.string(), z.number()).optional(),
        promptTemplates: z
          .object({
            handoffSummary: z.string().nullable().optional(),
            leanContext: z.string().nullable().optional(),
            customActions: z
              .array(
                z.object({
                  id: z.string().min(1).max(32),
                  label: z.string().max(40),
                  prompt: z.string().max(2400),
                  trigger: z.enum(["sendMessage", "updateModelContext"]),
                }),
              )
              .max(2)
              .optional(),
          })
          .optional(),
      },
      _meta: {
        ui: {
          visibility: ["app"],
        },
      },
    },
    async (args) => ({
      content: [{ type: "text", text: "Preferences updated." }],
      structuredContent: { ...(await sessions.setPreferences(args)) },
    }),
  );

  registerAppTool(
    server,
    "rename_conversation",
    {
      title: "Rename Conversation",
      description:
        "Rename an Antigravity conversation or save a local alias. An empty title clears the local alias.",
      inputSchema: {
        conversationId: z.string().min(1),
        title: z.string().max(120),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ conversationId, title }) => {
      const { snapshot, renamedVia } = await sessions.renameConversation(conversationId, title);
      const message =
        renamedVia === "api"
          ? "Conversation renamed."
          : title.trim()
            ? "Local alias saved."
            : "Local alias cleared.";
      return {
        content: [{ type: "text", text: message }],
        structuredContent: { ...snapshot, renamedVia },
      };
    },
  );

  registerAppTool(
    server,
    "update_conversation_annotations",
    {
      title: "Update Conversation Annotations",
      description: "Pin, star, or archive an Antigravity conversation.",
      inputSchema: {
        conversationId: z.string().min(1),
        pinned: z.boolean().optional(),
        starred: z.boolean().optional(),
        archived: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ conversationId, pinned, starred, archived }) => {
      const { snapshot, updated } = await sessions.updateConversationAnnotations(conversationId, {
        pinned,
        starred,
        archived,
      });
      return {
        content: [
          {
            type: "text",
            text: updated
              ? "Conversation annotations updated."
              : "No conversation annotations updated.",
          },
        ],
        structuredContent: { ...snapshot, updated },
      };
    },
  );

  return server;
}
