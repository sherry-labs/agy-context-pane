import {
  appendFileSync,
  readdirSync,
  readFileSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_LIMITS } from "../src/server/model-limits.js";
import { SessionManager } from "../src/server/session-manager.js";
import { StateStore } from "../src/server/state-store.js";
import { jsonLine, planner, tempDirectory, writeTranscript } from "./fixtures.js";

const USER_A = "11111111-user-a";
const USER_B = "22222222-user-b";
const SUBAGENT = "33333333-subagent";
const OLDER = "2026-12-07T09:00:00.000Z";
const NEWER = "2026-12-07T11:00:00.000Z";
const NEWEST = "2026-12-07T12:00:00.000Z";
const USER_INPUT = { type: "USER_INPUT", content: "<USER_REQUEST>Run the tests</USER_REQUEST>" };
const SYSTEM_MESSAGE = { type: "SYSTEM_MESSAGE" };
const DEFAULT_SETTINGS = { warnThresholdPct: 60, dangerThresholdPct: 80, pollIntervalMs: 3000 };

function setup() {
  const root = tempDirectory();
  const brainDir = join(root, "brain");
  const dataDir = join(root, "data");
  const options = { brainDir, dataDir, modelLimitsPath: join(dataDir, "model-limits.json") };
  return { root, ...options, options, manager: new SessionManager(options) };
}

describe("session manager", () => {
  it("follows the newest user session and honors an explicit focus without locking", () => {
    const { brainDir, manager } = setup();
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner({ created_at: OLDER })]);
    writeTranscript(brainDir, USER_B, [SYSTEM_MESSAGE, USER_INPUT, planner({ created_at: NEWER })]);
    writeTranscript(brainDir, SUBAGENT, [SYSTEM_MESSAGE, planner({ created_at: NEWEST })]);
    writeTranscript(brainDir, "no-turns", [USER_INPUT]);

    const snapshot = manager.getSnapshot();
    expect(snapshot).toMatchObject({
      selectionMode: "latest",
      lockedConversationId: null,
      activeSession: { conversationId: USER_B, title: "Run the tests", isSubagent: false },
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
    expect(manager.getSnapshot({ conversationId: SUBAGENT })).toMatchObject({
      selectionMode: "latest",
      lockedConversationId: null,
      activeSession: { conversationId: SUBAGENT },
    });
    expect(manager.getSnapshot({ conversationId: "missing" }).activeSession?.conversationId).toBe(
      USER_B,
    );
    expect(manager.getSnapshot().activeSession?.conversationId).toBe(USER_B);
  });

  it("falls back to subagents when needed and uses mtime to break tied turn timestamps", () => {
    const { brainDir, manager } = setup();
    const first = writeTranscript(brainDir, USER_A, [SYSTEM_MESSAGE, planner()]);
    const second = writeTranscript(brainDir, USER_B, [SYSTEM_MESSAGE, planner()]);
    utimesSync(first, new Date(OLDER), new Date(OLDER));
    utimesSync(second, new Date(NEWEST), new Date(NEWEST));
    expect(manager.getSnapshot().activeSession?.conversationId).toBe(USER_B);
    writeTranscript(brainDir, "anonymous-user", [planner({ created_at: OLDER })]);
    expect(manager.getSnapshot().activeSession).toMatchObject({
      conversationId: "anonymous-user",
      title: "Session anonymou",
      isSubagent: false,
    });
  });

  it("keeps a lock across newer user and subagent writes and across manager restarts", () => {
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
      manager.setPreferences({ lockedConversationId: USER_A, themeMode: "dark" }),
    ).toMatchObject(locked);
    appendFileSync(background, jsonLine(planner({ created_at: NEWER })));
    expect(manager.getSnapshot({ conversationId: USER_B })).toMatchObject(locked);
    appendFileSync(subagent, jsonLine(planner({ created_at: NEWEST })));
    expect(manager.getSnapshot({ conversationId: SUBAGENT })).toMatchObject(locked);

    const restarted = new SessionManager(options);
    expect(restarted.getSnapshot()).toMatchObject({ ...locked, themeMode: "dark" });
    expect(restarted.setPreferences({ lockedConversationId: null })).toMatchObject({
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

  it("retains a missing lock and clears the active fields until the session reappears", () => {
    const { root, brainDir, manager } = setup();
    writeTranscript(brainDir, USER_A, [USER_INPUT, planner()]);
    writeTranscript(brainDir, USER_B, [USER_INPUT, planner({ created_at: NEWER })]);
    manager.setPreferences({ lockedConversationId: USER_A });
    const archived = join(root, "archived");
    renameSync(join(brainDir, USER_A), archived);
    expect(manager.getSnapshot({ conversationId: USER_B })).toMatchObject({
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
    expect(manager.getSnapshot()).toMatchObject({
      activeSession: { conversationId: USER_A, turnCount: 1 },
      latestTurn: { stepIndex: 99, deltaKind: "initial" },
      warnings: [],
    });
  });

  it("caps recent turns at 15 and includes an older locked session in the 30 summaries", () => {
    const { brainDir, manager } = setup();
    writeTranscript(brainDir, USER_A, [
      USER_INPUT,
      ...Array.from({ length: 19 }, (_, step) => planner({ step_index: step, created_at: OLDER })),
    ]);
    for (let index = 0; index < 32; index += 1) {
      writeTranscript(brainDir, `newer-${index}`, [USER_INPUT, planner({ created_at: NEWER })]);
    }
    const unlocked = manager.getSnapshot();
    expect(unlocked.sessions).toHaveLength(30);
    expect(unlocked.sessions.some((session) => session.conversationId === USER_A)).toBe(false);

    const locked = manager.setPreferences({ lockedConversationId: USER_A });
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

  it("loads legacy preferences and persists the new settings across restarts", () => {
    const { dataDir, manager, options } = setup();
    new StateStore(dataDir).update({ themeMode: "dark" });
    const legacy = { lockedConversationId: USER_A, themeMode: "dark", localeMode: "en" };
    writeFileSync(join(dataDir, "state.json"), JSON.stringify(legacy));
    expect(manager.getSnapshot()).toMatchObject({ ...legacy, ...DEFAULT_SETTINGS });

    const updated = { warnThresholdPct: 44, dangerThresholdPct: 72, pollIntervalMs: 0 } as const;
    expect(manager.setPreferences(updated)).toMatchObject({ ...legacy, ...updated });
    expect(new SessionManager(options).getSnapshot()).toMatchObject({ ...legacy, ...updated });
    expect(JSON.parse(readFileSync(join(dataDir, "state.json"), "utf8"))).toEqual({
      ...legacy,
      ...updated,
    });
  });

  it("preserves valid thresholds when a patch is invalid and falls back for invalid saved settings", () => {
    const { dataDir, manager } = setup();
    const statePath = join(dataDir, "state.json");
    expect(
      manager.setPreferences({ warnThresholdPct: 44.4, dangerThresholdPct: 72.6 }),
    ).toMatchObject({
      warnThresholdPct: 44,
      dangerThresholdPct: 73,
    });
    expect(manager.setPreferences({ warnThresholdPct: 73, pollIntervalMs: 5000 })).toMatchObject({
      warnThresholdPct: 44,
      dangerThresholdPct: 73,
      pollIntervalMs: 5000,
    });
    expect(
      manager.setPreferences({ warnThresholdPct: Number.NaN, dangerThresholdPct: 99 }),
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

  it("recalculates every session summary with current thresholds and model limits", () => {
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

    expect(manager.getSnapshot()).toMatchObject({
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
    expect(manager.setPreferences({ warnThresholdPct: 40, dangerThresholdPct: 55 })).toMatchObject({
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
    expect(manager.setPreferences({ customModelLimits })).toMatchObject(expected);
    expect(new SessionManager(options).getSnapshot()).toMatchObject(expected);
    expect(manager.setPreferences({ customModelLimits: {} })).toMatchObject({
      customModelLimits: {},
      modelLimit: { source: "builtin", alertLevel: "danger" },
    });
  });
});
