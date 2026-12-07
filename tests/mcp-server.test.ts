import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { ConversationApiClient } from "../src/server/conversation-api.js";
import { createContextPaneServer } from "../src/server/mcp-server.js";
import { StateStore } from "../src/server/state-store.js";
import { jsonLine, planner, tempDirectory, writeTranscript } from "./fixtures.js";

const UI_URI = "ui://agy-context-pane/app.html";
const HTML = "<!doctype html><title>Context Monitor</title>";
const CONVERSATION = "12345678-user-a";
const ALTERNATE = "abcdefgh-user-b";

async function connect(
  conversationApi = new ConversationApiClient({ lsAddress: "", csrfToken: "" }),
) {
  const root = tempDirectory();
  const brainDir = join(root, "brain");
  const dataDir = join(root, "data");
  const modelLimitsPath = join(root, "limits.json");
  writeFileSync(modelLimitsPath, '{"gemini-4-neon-high":100000}');
  const path = writeTranscript(brainDir, CONVERSATION, [
    { type: "USER_INPUT", content: "<USER_REQUEST>Inspect tokens</USER_REQUEST>" },
    planner({ input_tokens: 5000, cache_read_tokens: 55_000 }),
  ]);
  writeTranscript(brainDir, ALTERNATE, [planner({ created_at: "2026-12-07T09:00:00.000Z" })]);
  const server = createContextPaneServer({
    brainDir,
    dataDir,
    htmlLoader: () => HTML,
    modelLimitsPath,
    conversationApi,
  });
  const client = new Client({ name: "context-pane-tests", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  onTestFinished(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, path, dataDir, modelLimitsPath };
}

describe("context pane MCP server", () => {
  it("advertises both Antigravity entrypoints, app-only tools and the HTML resource", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      "get_context_snapshot",
      "open_context_pane",
      "rename_conversation",
      "set_pane_preferences",
    ]);
    expect(tools.find(({ name }) => name === "open_context_pane")).toMatchObject({
      _meta: {
        ui: { resourceUri: UI_URI },
        "com.google.antigravity/ui": {
          entrypoints: [
            { type: "aux_pane", title: "Context" },
            { type: "global", title: "Context Monitor" },
          ],
        },
      },
    });
    for (const name of ["get_context_snapshot", "set_pane_preferences", "rename_conversation"]) {
      expect(tools.find((tool) => tool.name === name)?._meta?.ui).toEqual({ visibility: ["app"] });
    }
    expect(tools.find(({ name }) => name === "rename_conversation")?.inputSchema).toMatchObject({
      properties: { conversationId: { minLength: 1 }, title: { maxLength: 120 } },
      required: ["conversationId", "title"],
    });
    expect(await client.listResources()).toMatchObject({
      resources: [
        {
          uri: UI_URI,
          mimeType: "text/html;profile=mcp-app",
          _meta: { ui: { prefersBorder: false } },
        },
      ],
    });
    expect(await client.readResource({ uri: UI_URI })).toMatchObject({
      contents: [
        {
          uri: UI_URI,
          mimeType: "text/html;profile=mcp-app",
          _meta: { ui: { prefersBorder: false } },
          text: HTML,
        },
      ],
    });
  });

  it("opens with a parsed snapshot and reports a newly appended turn", async () => {
    const { client, path } = await connect();
    const opened = await client.callTool(
      { name: "open_context_pane", arguments: {} },
      CallToolResultSchema,
    );
    expect(opened.isError).not.toBe(true);
    expect(opened.content).toEqual([
      {
        type: "text",
        text: "Inspect tokens · gemini-4-neon-high · 60,000 input tokens · 60% of context window · 91.7% cache hit",
      },
    ]);
    expect(opened.structuredContent).toMatchObject({
      selectionMode: "latest",
      activeSession: { conversationId: CONVERSATION, title: "Inspect tokens", turnCount: 1 },
      latestTurn: { totalInputTokens: 60_000, cacheRatioPct: 91.7 },
      modelLimit: { limitTokens: 100_000, usagePct: 60, alertLevel: "warn", source: "override" },
    });

    appendFileSync(
      path,
      jsonLine(planner({ step_index: 2, input_tokens: 30_000, cache_read_tokens: 60_000 })),
    );
    const refreshed = await client.callTool(
      { name: "get_context_snapshot", arguments: {} },
      CallToolResultSchema,
    );
    expect(refreshed.isError).not.toBe(true);
    expect(refreshed.structuredContent).toMatchObject({
      activeSession: { turnCount: 2 },
      latestTurn: { stepIndex: 2, totalInputTokens: 90_000, deltaTokens: 30_000 },
      modelLimit: { usagePct: 90, alertLevel: "danger" },
    });
  });

  it("persists partial preference updates and honors the lock over explicit focus", async () => {
    const { client, dataDir } = await connect();
    const focused = await client.callTool(
      { name: "open_context_pane", arguments: { conversationId: ALTERNATE } },
      CallToolResultSchema,
    );
    expect(focused.structuredContent).toMatchObject({
      selectionMode: "latest",
      lockedConversationId: null,
      activeSession: { conversationId: ALTERNATE },
    });
    const locked = await client.callTool(
      {
        name: "set_pane_preferences",
        arguments: { lockedConversationId: ALTERNATE, themeMode: "dark", localeMode: "zh-CN" },
      },
      CallToolResultSchema,
    );
    expect(locked.isError).not.toBe(true);
    expect(locked.structuredContent).toMatchObject({
      selectionMode: "locked",
      lockedConversationId: ALTERNATE,
      themeMode: "dark",
      localeMode: "zh-CN",
      warnThresholdPct: 60,
      dangerThresholdPct: 80,
      pollIntervalMs: 3000,
      sessionAliases: {},
    });
    expect(JSON.parse(readFileSync(join(dataDir, "state.json"), "utf8"))).toEqual({
      lockedConversationId: ALTERNATE,
      themeMode: "dark",
      localeMode: "zh-CN",
      warnThresholdPct: 60,
      dangerThresholdPct: 80,
      pollIntervalMs: 3000,
      sessionAliases: {},
    });

    const refreshed = await client.callTool(
      {
        name: "get_context_snapshot",
        arguments: { conversationId: CONVERSATION, forceRefresh: true },
      },
      CallToolResultSchema,
    );
    expect(refreshed.structuredContent).toMatchObject({
      lockedConversationId: ALTERNATE,
      localeMode: "zh-CN",
      activeSession: { conversationId: ALTERNATE },
    });
    const unlocked = await client.callTool(
      { name: "set_pane_preferences", arguments: { lockedConversationId: null } },
      CallToolResultSchema,
    );
    expect(unlocked.structuredContent).toMatchObject({
      selectionMode: "latest",
      lockedConversationId: null,
      themeMode: "dark",
      localeMode: "zh-CN",
      activeSession: { conversationId: CONVERSATION },
    });
  });

  it("persists cockpit settings and returns recalculated alerts and active transcript metadata", async () => {
    const { client, path, dataDir, modelLimitsPath } = await connect();
    appendFileSync(
      path,
      jsonLine(
        planner({
          step_index: 2,
          input_tokens: 5000,
          cache_read_tokens: 55_000,
          content: "Inspected the file",
          tool_calls: [{ name: "read_file", args: { Path: JSON.stringify("D:\\src\\app.ts") } }],
        }),
      ),
    );
    const preferences = { warnThresholdPct: 40, dangerThresholdPct: 70, pollIntervalMs: 10_000 };
    const updated = await client.callTool(
      {
        name: "set_pane_preferences",
        arguments: { ...preferences, customModelLimits: { " gemini-4- ": 80_000, invalid: -1 } },
      },
      CallToolResultSchema,
    );
    expect(updated.isError).not.toBe(true);
    const expected = {
      ...preferences,
      customModelLimits: { "gemini-4-": 80_000 },
      ledger: { turnCount: 2, totalInputAdded: 10_000, totalCacheRead: 110_000, totalToolCalls: 1 },
      activeTranscriptPath: path,
      handoffContext: {
        latestAssistantText: "Inspected the file",
        recentFiles: ["D:\\src\\app.ts"],
      },
      modelLimit: { usagePct: 75, alertLevel: "danger", source: "override" },
      activeSession: { usagePct: 75, alertLevel: "danger" },
      sessions: [
        { conversationId: CONVERSATION, limitTokens: 80_000, usagePct: 75, alertLevel: "danger" },
        { conversationId: ALTERNATE, limitTokens: 80_000, alertLevel: "ok" },
      ],
    };
    expect(updated.structuredContent).toMatchObject(expected);
    expect(JSON.parse(readFileSync(join(dataDir, "state.json"), "utf8"))).toMatchObject(
      preferences,
    );
    expect(JSON.parse(readFileSync(modelLimitsPath, "utf8"))).toEqual(expected.customModelLimits);
    const refreshed = await client.callTool({ name: "get_context_snapshot" }, CallToolResultSchema);
    expect(refreshed.structuredContent).toMatchObject(expected);
  });

  it("accepts omitted arguments and reports an unknown model without a usage estimate", async () => {
    const { client, path } = await connect();
    appendFileSync(path, jsonLine(planner({ model: "local-model" })));
    const opened = await client.callTool({ name: "open_context_pane" }, CallToolResultSchema);
    expect(opened.isError).not.toBe(true);
    expect(opened.content).toEqual([
      { type: "text", text: "Inspect tokens · local-model · 1,000 input tokens · 90% cache hit" },
    ]);
    expect(opened.structuredContent).toHaveProperty("modelLimit", {
      model: "local-model",
      limitTokens: null,
      usagePct: null,
      source: "unknown",
      alertLevel: "unknown",
    });
  });

  it("renames via ConversationService, refreshes the API title, and clears a stale alias", async () => {
    const title = "x".repeat(80);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ conversations: [{ id: CONVERSATION, annotations: { title: "Before" } }] }),
      )
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(
        Response.json({ conversations: [{ id: CONVERSATION, annotations: { title } }] }),
      );
    const { client, dataDir } = await connect(
      new ConversationApiClient({ lsAddress: "mock.invalid:9", csrfToken: "fake", fetchImpl }),
    );
    const state = new StateStore(dataDir);
    state.setAlias(CONVERSATION, "Stale alias");
    const before = await client.callTool({ name: "open_context_pane" }, CallToolResultSchema);
    expect(before.structuredContent).toMatchObject({ activeSession: { title: "Before" } });
    const renamed = await client.callTool(
      {
        name: "rename_conversation",
        arguments: { conversationId: CONVERSATION, title: `  ${"x".repeat(90)}  ` },
      },
      CallToolResultSchema,
    );
    expect(renamed.isError).not.toBe(true);
    expect(renamed.structuredContent).toMatchObject({
      renamedVia: "api",
      conversationApiAvailable: true,
      activeSession: { title, titleSource: "api" },
    });
    expect(renamed.structuredContent).toHaveProperty("sessionAliases", {});
    expect(state.load().sessionAliases).toEqual({});
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/\/UpdateConversation$/),
      expect.objectContaining({
        body: JSON.stringify({ conversationId: CONVERSATION, annotations: { title } }),
      }),
    );
  });

  it("persists a fallback alias when ConversationService fails and clears it without updating the API", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error("Offline"));
    const { client, dataDir } = await connect(
      new ConversationApiClient({ lsAddress: "mock.invalid:9", csrfToken: "fake", fetchImpl }),
    );
    const renamed = await client.callTool(
      {
        name: "rename_conversation",
        arguments: { conversationId: CONVERSATION, title: "  Local title  " },
      },
      CallToolResultSchema,
    );
    expect(renamed.isError).not.toBe(true);
    expect(renamed.structuredContent).toMatchObject({
      renamedVia: "alias",
      conversationApiAvailable: false,
      sessionAliases: { [CONVERSATION]: "Local title" },
      activeSession: { title: "Local title", titleSource: "alias" },
    });
    expect(new StateStore(dataDir).load().sessionAliases).toEqual({
      [CONVERSATION]: "Local title",
    });
    const snapshot = await client.callTool({ name: "get_context_snapshot" }, CallToolResultSchema);
    expect(snapshot.structuredContent).toMatchObject({
      activeSession: { title: "Local title", titleSource: "alias" },
    });
    const cleared = await client.callTool(
      { name: "rename_conversation", arguments: { conversationId: CONVERSATION, title: "  " } },
      CallToolResultSchema,
    );
    expect(cleared.structuredContent).toMatchObject({
      renamedVia: "alias",
      activeSession: { title: "Inspect tokens", titleSource: "transcript" },
    });
    expect(new StateStore(dataDir).load().sessionAliases).toEqual({});
    expect(
      fetchImpl.mock.calls.filter(([url]) => String(url).endsWith("/UpdateConversation")),
    ).toHaveLength(1);
  });
});
