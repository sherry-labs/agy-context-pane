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
  });

  it("uses preference defaults for missing or malformed state and can replace it", () => {
    const dataDir = tempDirectory();
    const store = new StateStore(dataDir);
    const expected = { lockedConversationId: null, themeMode: "auto", localeMode: "auto" };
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
});
