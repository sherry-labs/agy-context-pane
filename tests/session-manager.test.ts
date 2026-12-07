import {
  appendFileSync,
  readdirSync,
  readFileSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ConversationApiClient } from "../src/server/conversation-api.js";
import { DEFAULT_MODEL_LIMITS } from "../src/server/model-limits.js";
import { SessionManager } from "../src/server/session-manager.js";
import { DEFAULT_PROMPT_TEMPLATES, StateStore } from "../src/server/state-store.js";
import { extractProjectName } from "../src/server/transcript-reader.js";
import type { PromptTemplates } from "../src/shared/types.js";
import { jsonLine, planner, tempDirectory, writeTranscript } from "./fixtures.js";

const USER_A = "11111111-user-a";
const USER_B = "22222222-user-b";
const SUBAGENT = "33333333-subagent";
const OLDER = "2026-12-07T09:00:00.000Z";
const NEWER = "2026-12-07T11:00:00.000Z";
const NEWEST = "2026-12-07T12:00:00.000Z";
const USER_INPUT = { type: "USER_INPUT", content: "<USER_REQUEST>Run the tests</USER_REQUEST>" };
const SYSTEM_MESSAGE = { type: "SYSTEM_MESSAGE" };
const DEFAULT_SETTINGS = {
  warnThresholdPct: 60,
  dangerThresholdPct: 80,
  pollIntervalMs: 3000,
  sessionAliases: {},
  promptTemplates: DEFAULT_PROMPT_TEMPLATES,
};

function setup(conversationApi = new ConversationApiClient({ lsAddress: "", csrfToken: "" })) {
  const root = tempDirectory();
  const brainDir = join(root, "brain");
  const dataDir = join(root, "data");
  const options = {
    brainDir,
    dataDir,
    modelLimitsPath: join(dataDir, "model-limits.json"),
    conversationApi,
  };
  return { root, ...options, options, manager: new SessionManager(options) };
}

describe("session manager", () => {
  it("prefers API titles and summaries, then aliases, then project-prefixed transcript titles", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        conversations: [
          {
            id: USER_A,
            annotations: { title: " Real title ", pinned: true, starred: true, archived: true },
            state: { summary: "Summary A" },
          },
          { id: USER_B, annotations: { title: " " }, state: { summary: " Summary B " } },
          { id: SUBAGENT, metadata: { parentConversationId: USER_A } },
          { id: "system-agent", annotations: { title: "System agent" } },
        ],
      }),
    );
    const conversationApi = new ConversationApiClient({
      lsAddress: "ls.invalid:42",
      csrfToken: "fake-csrf",
      fetchImpl,
    });
    const { brainDir, dataDir, manager } = setup(conversationApi);
    const fileTurn = planner({
      tool_calls: [
        {
          name: "read_file",
          args: { Path: "d:\\AI\\projects\\agy-context-pane\\src\\ui\\main.ts" },
        },
      ],
    });
    for (const id of [USER_A, USER_B, "transcript-only"]) {
      writeTranscript(brainDir, id, [USER_INPUT, fileTurn]);
    }
    writeTranscript(brainDir, SUBAGENT, [USER_INPUT, { ...fileTurn, created_at: NEWEST }]);
    writeTranscript(brainDir, "system-agent", [SYSTEM_MESSAGE, planner({ created_at: NEWEST })]);
    const store = new StateStore(dataDir);
    store.setAlias(USER_A, "Alias A");
    store.setAlias(USER_B, "Alias B");
    store.setAlias(SUBAGENT, "Worker alias");

    const snapshot = await manager.getSnapshot();
    expect(snapshot.conversationApiAvailable).toBe(true);
    expect(snapshot.activeSession?.isSubagent).toBe(false);
    expect(snapshot.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          conversationId: USER_A,
          title: "Real title",
          titleSource: "api",
          pinned: true,
          starred: true,
          archived: true,
        }),
        expect.objectContaining({ conversationId: USER_B, title: "Summary B", titleSource: "api" }),
        expect.objectContaining({
          conversationId: SUBAGENT,
          title: "Worker alias",
          titleSource: "alias",
          isSubagent: true,
        }),
        expect.objectContaining({ conversationId: "system-agent", isSubagent: true }),
        expect.objectContaining({
          conversationId: "transcript-only",
          title: "[agy-context-pane] Run the tests",
          titleSource: "transcript",
          projectName: "agy-context-pane",
          pinned: false,
          starred: false,
          archived: false,
        }),
      ]),
    );
    expect(JSON.stringify(snapshot)).not.toMatch(/ls\.invalid|fake-csrf/);
    fetchImpl.mockRejectedValueOnce(new Error("offline"));
    const offline = await manager.getSnapshot({ forceRefresh: true });
    expect(offline.conversationApiAvailable).toBe(false);
    expect(offline.sessions.find(({ conversationId }) => conversationId === USER_A)).toMatchObject({
      title: "Alias A",
      titleSource: "alias",
      pinned: false,
      starred: false,
      archived: false,
    });
  });

  it("looks up a locked conversation outside the first API page", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ conversations: [] }))
      .mockResolvedValueOnce(
        Response.json({
          conversation: { id: USER_A, annotations: { title: "Archived title", archived: true } },
        }),
      );
    const conversationApi = new ConversationApiClient({
      lsAddress: "ls.invalid:42",
      csrfToken: "fake",
      fetchImpl,
    });
    const { brainDir, manager } = setup(conversationApi);
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner()]);
    expect(await manager.setPreferences({ lockedConversationId: USER_A })).toMatchObject({
      conversationApiAvailable: true,
      activeSession: { title: "Archived title", titleSource: "api", archived: true },
    });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      expect.stringMatching(/\/ListConversations$/),
      expect.stringMatching(/\/GetConversation$/),
    ]);
  });

  it("skips annotation mutations when ConversationService is unconfigured", async () => {
    const api = new ConversationApiClient({ lsAddress: "", csrfToken: "" });
    const update = vi.spyOn(api, "updateAnnotations");
    const { brainDir, manager } = setup(api);
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner()]);
    expect(await manager.updateConversationAnnotations(USER_A, { pinned: true })).toMatchObject({
      updated: false,
      snapshot: {
        conversationApiAvailable: false,
        sessions: [{ conversationId: USER_A, pinned: false, starred: false, archived: false }],
      },
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("uses cached metadata when a configured annotation update is rejected", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          conversations: [{ id: USER_A, annotations: { starred: true } }],
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const api = new ConversationApiClient({
      lsAddress: "ls.invalid:42",
      csrfToken: "fake",
      fetchImpl,
    });
    const { brainDir, manager } = setup(api);
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner()]);
    await manager.getSnapshot();
    expect(await manager.updateConversationAnnotations(USER_A, { starred: false })).toMatchObject({
      updated: false,
      snapshot: { conversationApiAvailable: true, activeSession: { starred: true } },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("saves and clears an alias across manager restarts with the API unconfigured", async () => {
    const { brainDir, options, manager } = setup();
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner()]);
    expect(await manager.renameConversation(USER_A, "  Offline title  ")).toMatchObject({
      renamedVia: "alias",
      snapshot: {
        conversationApiAvailable: false,
        sessionAliases: { [USER_A]: "Offline title" },
        activeSession: { title: "Offline title", titleSource: "alias" },
      },
    });
    const restarted = new SessionManager(options);
    expect((await restarted.getSnapshot()).activeSession?.title).toBe("Offline title");
    expect(await restarted.renameConversation(USER_A, "")).toMatchObject({
      renamedVia: "alias",
      snapshot: { activeSession: { title: "Run the tests", titleSource: "transcript" } },
    });
    expect((await new SessionManager(options).getSnapshot()).sessionAliases).toEqual({});
  });

  it("follows the newest user session and honors an explicit focus without locking", async () => {
    const { brainDir, manager } = setup();
    writeTranscript(brainDir, USER_A, [
      USER_INPUT,
      planner({
        created_at: OLDER,
        tool_calls: [{ name: "edit_file", args: { Path: "/src/first.ts" } }],
      }),
    ]);
    writeTranscript(brainDir, USER_B, [SYSTEM_MESSAGE, USER_INPUT, planner({ created_at: NEWER })]);
    writeTranscript(brainDir, SUBAGENT, [SYSTEM_MESSAGE, planner({ created_at: NEWEST })]);
    writeTranscript(brainDir, "no-turns", [USER_INPUT]);

    const snapshot = await manager.getSnapshot();
    expect(snapshot).toMatchObject({
      selectionMode: "latest",
      lockedConversationId: null,
      activeSession: { conversationId: USER_B, title: "Run the tests", isSubagent: false },
      touchedFiles: [],
      sessions: [
        {
          conversationId: SUBAGENT,
          shortId: "33333333",
          title: "Subagent 33333333",
          isSubagent: true,
        },
        { conversationId: USER_B },
        { conversationId: USER_A },
      ],
    });
    expect(await manager.getSnapshot({ conversationId: SUBAGENT })).toMatchObject({
      selectionMode: "latest",
      lockedConversationId: null,
      activeSession: { conversationId: SUBAGENT },
    });
    expect((await manager.getSnapshot({ conversationId: USER_A })).touchedFiles).toEqual([
      {
        path: "/src/first.ts",
        basename: "first.ts",
        kind: "modified",
        reads: 0,
        writes: 1,
        totalOps: 1,
      },
    ]);
    expect(
      (await manager.getSnapshot({ conversationId: "missing" })).activeSession?.conversationId,
    ).toBe(USER_B);
    expect((await manager.getSnapshot()).activeSession?.conversationId).toBe(USER_B);
  });

  it("falls back to subagents when needed and uses mtime to break tied turn timestamps", async () => {
    const { brainDir, manager } = setup();
    const first = writeTranscript(brainDir, USER_A, [SYSTEM_MESSAGE, planner()]);
    const second = writeTranscript(brainDir, USER_B, [SYSTEM_MESSAGE, planner()]);
    utimesSync(first, new Date(OLDER), new Date(OLDER));
    utimesSync(second, new Date(NEWEST), new Date(NEWEST));
    expect((await manager.getSnapshot()).activeSession?.conversationId).toBe(USER_B);
    writeTranscript(brainDir, "anonymous-user", [planner({ created_at: OLDER })]);
    expect((await manager.getSnapshot()).activeSession).toMatchObject({
      conversationId: "anonymous-user",
      title: "Session anonymou",
      isSubagent: false,
    });
  });

  it("keeps a lock across newer user and subagent writes and across manager restarts", async () => {
    const { options, brainDir, manager, dataDir } = setup();
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner()]);
    const background = writeTranscript(brainDir, USER_B, [
      USER_INPUT,
      planner({ created_at: OLDER }),
    ]);
    const subagent = writeTranscript(brainDir, SUBAGENT, [
      SYSTEM_MESSAGE,
      planner({ created_at: OLDER }),
    ]);
    const locked = {
      selectionMode: "locked",
      lockedConversationId: USER_A,
      activeSession: { conversationId: USER_A },
    };
    expect(
      await manager.setPreferences({ lockedConversationId: USER_A, themeMode: "dark" }),
    ).toMatchObject(locked);
    appendFileSync(background, jsonLine(planner({ created_at: NEWER })));
    expect(await manager.getSnapshot({ conversationId: USER_B })).toMatchObject(locked);
    appendFileSync(subagent, jsonLine(planner({ created_at: NEWEST })));
    expect(await manager.getSnapshot({ conversationId: SUBAGENT })).toMatchObject(locked);

    const restarted = new SessionManager(options);
    expect(await restarted.getSnapshot()).toMatchObject({ ...locked, themeMode: "dark" });
    expect(await restarted.setPreferences({ lockedConversationId: null })).toMatchObject({
      selectionMode: "latest",
      lockedConversationId: null,
      themeMode: "dark",
      activeSession: { conversationId: USER_B },
    });
    expect(JSON.parse(readFileSync(join(dataDir, "state.json"), "utf8"))).toEqual({
      lockedConversationId: null,
      themeMode: "dark",
      localeMode: "auto",
      ...DEFAULT_SETTINGS,
    });
    expect(readdirSync(dataDir)).toEqual(["state.json"]);
  });

  it("retains a missing lock and clears the active fields until the session reappears", async () => {
    const { root, brainDir, manager } = setup();
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner()]);
    writeTranscript(brainDir, USER_B, [USER_INPUT, planner({ created_at: NEWER })]);
    await manager.setPreferences({ lockedConversationId: USER_A });
    const archived = join(root, "archived");
    renameSync(join(brainDir, USER_A), archived);
    expect(await manager.getSnapshot({ conversationId: USER_B })).toMatchObject({
      selectionMode: "locked",
      lockedConversationId: USER_A,
      activeSession: null,
      latestTurn: null,
      modelLimit: null,
      ledger: null,
      activeTranscriptPath: null,
      handoffContext: null,
      recentTurns: [],
      sessions: [{ conversationId: USER_B }],
      warnings: [expect.stringMatching(/Locked session 11111111.*Unlock/)],
    });
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner({ step_index: 99 })]);
    expect(await manager.getSnapshot()).toMatchObject({
      activeSession: { conversationId: USER_A, turnCount: 1 },
      latestTurn: { stepIndex: 99, deltaKind: "initial" },
      warnings: [],
    });
  });

  it("caps recent turns at 15 and includes an older locked session in the 30 summaries", async () => {
    const { brainDir, manager } = setup();
    writeTranscript(brainDir, USER_A, [
      USER_INPUT,
      ...Array.from({ length: 19 }, (_, step) => planner({ step_index: step, created_at: OLDER })),
    ]);
    for (let index = 0; index < 32; index += 1) {
      writeTranscript(brainDir, `newer-${index}`, [USER_INPUT, planner({ created_at: NEWER })]);
    }
    const unlocked = await manager.getSnapshot();
    expect(unlocked.sessions).toHaveLength(30);
    expect(unlocked.sessions.some((session) => session.conversationId === USER_A)).toBe(false);

    const locked = await manager.setPreferences({ lockedConversationId: USER_A });
    expect(locked.sessions).toEqual([...unlocked.sessions.slice(0, 29), locked.activeSession]);
    expect(locked.recentTurns.map(({ stepIndex }) => stepIndex)).toEqual(
      Array.from({ length: 15 }, (_, step) => step + 4),
    );
    expect(locked.activeSession?.turnCount).toBe(19);
    expect(locked.ledger).toMatchObject({ turnCount: 19, totalInputAdded: 1900 });
  });

  it("uses preference defaults for missing or malformed state and can replace it", () => {
    const dataDir = tempDirectory();
    const store = new StateStore(dataDir);
    const expected = {
      lockedConversationId: null,
      themeMode: "auto",
      localeMode: "auto",
      ...DEFAULT_SETTINGS,
    };
    expect(store.load()).toEqual(expected);
    store.update({ themeMode: "auto" });
    expect(JSON.parse(readFileSync(join(dataDir, "state.json"), "utf8"))).toEqual(expected);
    for (const text of [
      "{broken",
      '{"lockedConversationId":5,"themeMode":"dark"}',
      '{"themeMode":"red"}',
      '{"lockedConversationId":null,"themeMode":"dark","localeMode":"fr"}',
    ]) {
      writeFileSync(join(dataDir, "state.json"), text);
      expect(store.load()).toEqual(expected);
    }
    store.update({ themeMode: "light", localeMode: "en" });
    expect(new StateStore(dataDir).load()).toEqual({
      ...expected,
      themeMode: "light",
      localeMode: "en",
    });
  });

  it("sanitizes persisted aliases, preserves them in settings updates, and clears empty values", () => {
    const dataDir = tempDirectory();
    const statePath = join(dataDir, "state.json");
    writeFileSync(
      statePath,
      JSON.stringify({
        lockedConversationId: USER_A,
        themeMode: "dark",
        sessionAliases: {
          [USER_A]: "  first  ",
          [USER_B]: "z".repeat(100),
          empty: "  ",
          numeric: 12,
          "": "invalid",
          " ": "invalid",
        },
      }),
    );
    const store = new StateStore(dataDir);
    expect(store.load().sessionAliases).toEqual({ [USER_A]: "first", [USER_B]: "z".repeat(80) });
    store.setAlias("__proto__", "ordinary ID");
    store.update({ themeMode: "light" });
    store.setAlias(USER_A, " \n ");
    store.setAlias("__proto__", null);
    expect(new StateStore(dataDir).load()).toMatchObject({
      themeMode: "light",
      lockedConversationId: USER_A,
      sessionAliases: { [USER_B]: "z".repeat(80) },
    });
    expect(JSON.parse(readFileSync(statePath, "utf8")).sessionAliases).toEqual({
      [USER_B]: "z".repeat(80),
    });
  });

  it("loads legacy preferences and persists the new settings across restarts", async () => {
    const { dataDir, manager, options } = setup();
    new StateStore(dataDir).update({ themeMode: "dark" });
    const legacy = { lockedConversationId: USER_A, themeMode: "dark", localeMode: "en" };
    writeFileSync(join(dataDir, "state.json"), JSON.stringify(legacy));
    expect(await manager.getSnapshot()).toMatchObject({ ...legacy, ...DEFAULT_SETTINGS });

    const updated = { warnThresholdPct: 44, dangerThresholdPct: 72, pollIntervalMs: 0 } as const;
    expect(await manager.setPreferences(updated)).toMatchObject({ ...legacy, ...updated });
    expect(await new SessionManager(options).getSnapshot()).toMatchObject({
      ...legacy,
      ...updated,
    });
    expect(JSON.parse(readFileSync(join(dataDir, "state.json"), "utf8"))).toEqual({
      ...legacy,
      ...updated,
      sessionAliases: {},
      promptTemplates: DEFAULT_PROMPT_TEMPLATES,
    });
  });

  it("sanitizes stored templates and fills the first two valid slots in order", () => {
    const dataDir = tempDirectory();
    writeFileSync(
      join(dataDir, "state.json"),
      JSON.stringify({
        lockedConversationId: null,
        themeMode: "dark",
        promptTemplates: {
          handoffSummary: `  ${"h".repeat(2100)}  `,
          leanContext: 42,
          customActions: [
            null,
            { id: "empty-label", label: "  ", prompt: "Do it", trigger: "sendMessage" },
            { id: "empty-prompt", label: "Run", prompt: "  ", trigger: "updateModelContext" },
            { id: "bad-trigger", label: "Run", prompt: "Do it", trigger: "invalid" },
            {
              label: `  ${"L".repeat(35)}  `,
              prompt: `  ${"p".repeat(2100)}  `,
              trigger: "sendMessage",
            },
            {
              id: "  ",
              label: "  Context  ",
              prompt: "  Read this  ",
              trigger: "updateModelContext",
            },
            { id: "overflow", label: "Ignore", prompt: "Ignore", trigger: "sendMessage" },
          ],
        },
      }),
    );
    expect(new StateStore(dataDir).load()).toMatchObject({
      themeMode: "dark",
      promptTemplates: {
        handoffSummary: "h".repeat(2000),
        leanContext: null,
        customActions: [
          { id: "slot-1", label: "L".repeat(32), prompt: "p".repeat(2000), trigger: "sendMessage" },
          { id: "slot-2", label: "Context", prompt: "Read this", trigger: "updateModelContext" },
        ],
      },
    });
  });

  it("persists sanitized template updates and resets them without affecting other preferences", async () => {
    const { dataDir, manager, options } = setup();
    const customActions: PromptTemplates["customActions"] = [
      { id: " ", label: " ", prompt: "Ignored", trigger: "sendMessage" },
      { id: " ", label: "Blank prompt", prompt: " ", trigger: "sendMessage" },
      { id: "  saved-id  ", label: "  Run  ", prompt: "  Do it  ", trigger: "sendMessage" },
      { id: " ", label: "  Context  ", prompt: "  Review it  ", trigger: "updateModelContext" },
      { id: "overflow", label: "Ignore", prompt: "Ignore", trigger: "sendMessage" },
    ];
    const updated = await manager.setPreferences({
      themeMode: "dark",
      promptTemplates: {
        handoffSummary: "  Summarize it  ",
        leanContext: `  ${"l".repeat(1100)}  `,
        customActions,
      },
    });
    const persisted: PromptTemplates = {
      handoffSummary: "Summarize it",
      leanContext: "l".repeat(1000),
      customActions: [
        { id: "saved-id", label: "Run", prompt: "Do it", trigger: "sendMessage" },
        { id: "slot-2", label: "Context", prompt: "Review it", trigger: "updateModelContext" },
      ],
    };
    expect(updated.promptTemplates).toEqual(persisted);
    const statePath = join(dataDir, "state.json");
    expect(JSON.parse(readFileSync(statePath, "utf8")).promptTemplates).toEqual(persisted);
    const restarted = new SessionManager(options);
    expect((await restarted.getSnapshot()).promptTemplates).toEqual(persisted);
    expect(
      (await restarted.setPreferences({ promptTemplates: { leanContext: "  " } })).promptTemplates,
    ).toEqual({ ...persisted, leanContext: null });
    expect(
      (await restarted.setPreferences({ promptTemplates: { customActions: [] } })).promptTemplates,
    ).toEqual({ ...persisted, leanContext: null, customActions: [] });
    expect(
      await restarted.setPreferences({ promptTemplates: DEFAULT_PROMPT_TEMPLATES }),
    ).toMatchObject({
      themeMode: "dark",
      promptTemplates: { handoffSummary: null, leanContext: null, customActions: [] },
    });
    expect(JSON.parse(readFileSync(statePath, "utf8")).promptTemplates).toEqual(
      DEFAULT_PROMPT_TEMPLATES,
    );
  });

  it("preserves valid thresholds when a patch is invalid and falls back for invalid saved settings", async () => {
    const { dataDir, manager } = setup();
    const statePath = join(dataDir, "state.json");
    expect(
      await manager.setPreferences({ warnThresholdPct: 44.4, dangerThresholdPct: 72.6 }),
    ).toMatchObject({
      warnThresholdPct: 44,
      dangerThresholdPct: 73,
    });
    expect(
      await manager.setPreferences({ warnThresholdPct: 73, pollIntervalMs: 5000 }),
    ).toMatchObject({
      warnThresholdPct: 44,
      dangerThresholdPct: 73,
      pollIntervalMs: 5000,
    });
    expect(
      await manager.setPreferences({ warnThresholdPct: Number.NaN, dangerThresholdPct: 99 }),
    ).toMatchObject({
      warnThresholdPct: 44,
      dangerThresholdPct: 73,
    });
    for (const settings of [
      { warnThresholdPct: 96, dangerThresholdPct: 30, pollIntervalMs: 2000 },
      { warnThresholdPct: 2, dangerThresholdPct: "high", pollIntervalMs: "3000" },
    ]) {
      writeFileSync(
        statePath,
        JSON.stringify({ lockedConversationId: null, themeMode: "light", ...settings }),
      );
      expect(new StateStore(dataDir).load()).toMatchObject({
        themeMode: "light",
        ...DEFAULT_SETTINGS,
      });
    }
  });

  it("recalculates every session summary with current thresholds and model limits", async () => {
    const { brainDir, manager, options } = setup();
    const transcriptPath = writeTranscript(brainDir, USER_A, [
      planner({
        input_tokens: 600_000,
        cache_read_tokens: 0,
        content: "Ready",
        tool_calls: [{ name: "read_file", args: { Path: "src/app.ts" } }],
      }),
    ]);
    writeTranscript(brainDir, USER_B, [
      planner({
        created_at: OLDER,
        model: "deepseek-r1",
        input_tokens: 70_000,
        cache_read_tokens: 0,
      }),
    ]);

    expect(await manager.getSnapshot()).toMatchObject({
      version: "1.0.0",
      activeTranscriptPath: transcriptPath,
      handoffContext: { latestAssistantText: "Ready", recentFiles: ["src/app.ts"] },
      ledger: { turnCount: 1, totalToolCalls: 1 },
      customModelLimits: {},
      builtinModelLimits: DEFAULT_MODEL_LIMITS,
      sessions: [
        { conversationId: USER_A, limitTokens: 1_000_000, usagePct: 60, alertLevel: "warn" },
        { conversationId: USER_B, limitTokens: null, usagePct: null, alertLevel: "unknown" },
      ],
    });
    expect(
      await manager.setPreferences({ warnThresholdPct: 40, dangerThresholdPct: 55 }),
    ).toMatchObject({
      activeSession: { alertLevel: "danger" },
      modelLimit: { alertLevel: "danger" },
    });
    const customModelLimits = { "gemini-4-": 2_000_000, "deepseek-": 100_000 };
    const expected = {
      customModelLimits,
      sessions: [
        { conversationId: USER_A, limitTokens: 2_000_000, usagePct: 30, alertLevel: "ok" },
        { conversationId: USER_B, limitTokens: 100_000, usagePct: 70, alertLevel: "danger" },
      ],
    };
    expect(await manager.setPreferences({ customModelLimits })).toMatchObject(expected);
    expect(await new SessionManager(options).getSnapshot()).toMatchObject(expected);
    expect(await manager.setPreferences({ customModelLimits: {} })).toMatchObject({
      customModelLimits: {},
      modelLimit: { source: "builtin", alertLevel: "danger" },
    });
  });
});

describe("extractProjectName", () => {
  it.each([
    ["d:\\AI\\projects\\agy-context-pane\\src\\ui\\main.ts", "agy-context-pane"],
    ["/home/alex/workspaces/example/package.json", "example"],
    ["/home/alex/workspace/Case Matters/README", "Case Matters"],
    ["/home/alex/repos/server/index.ts", "server"],
    ["/src/backend/service.ts", "backend"],
  ])("extracts %s", (path, project) => {
    expect(extractProjectName([path])).toBe(project);
  });

  it("uses the deepest shared folder for paths outside known roots", () => {
    expect(
      extractProjectName([
        "/home/alex/example/packages/core.ts",
        "/home/alex/example/docs/setup.md",
      ]),
    ).toBe("example");
    expect(extractProjectName(["C:/Users/Alex/left/a.ts", "C:/Users/Alex/right/b.ts"])).toBeNull();
  });

  it("ignores Antigravity artifacts, scratch paths, and file names without a project", () => {
    const ignored = [
      "C:/Users/Alex/.gemini/antigravity/brain/projects/generated/plan.md",
      "C:/AI/brain/projects/child/result.md",
      "C:/AI/browser_sandbox/workspaces/generated/result.html",
      "/tmp/projects/disposable/a.ts",
      "D:/TEMP/repos/debris/b.ts",
      "src/app.ts",
    ];
    expect(extractProjectName(ignored)).toBeNull();
    expect(extractProjectName([...ignored, "/workspaces/real/notes.md"])).toBe("real");
    expect(extractProjectName([])).toBeNull();
  });
});
