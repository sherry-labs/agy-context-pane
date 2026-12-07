import { describe, expect, it } from "vitest";
import {
  buildHandoffSummaryRequest,
  buildLeanModeContextText,
  buildNewChatHandoffPrompt,
  formatMarkdownReport,
  toFileUri,
} from "../src/shared/report.js";
import type { ContextSnapshot, SessionSummary, TurnRecord } from "../src/shared/types.js";

const session: SessionSummary = {
  conversationId: "abcd1234-example",
  shortId: "abcd1234",
  title: "Implement [Rescue]",
  titleSource: "api",
  projectName: "example",
  isSubagent: false,
  lastUpdatedAt: "2026-12-07T10:00:00Z",
  lastModel: "model|variant",
  lastTotalInputTokens: 60_000,
  limitTokens: 100_000,
  usagePct: 60,
  alertLevel: "warn",
  turnCount: 4,
  hasCompaction: true,
  pinned: false,
  starred: false,
  archived: false,
};

const turn: TurnRecord = {
  stepIndex: 4,
  createdAt: session.lastUpdatedAt,
  model: "model|variant",
  status: "DONE",
  inputTokens: 3000,
  cacheReadTokens: 57_000,
  outputTokens: 25,
  totalInputTokens: 60_000,
  cacheRatioPct: 95,
  deltaTokens: 35_000,
  deltaKind: "normal",
  previousModel: null,
  toolCalls: [],
  toolCallCount: 0,
  hasError: false,
  errorMessage: null,
  flags: ["spike"],
};

const modelUsage = {
  model: turn.model,
  turnCount: 4,
  totalInputAdded: 23_000,
  totalCacheRead: 77_000,
  totalOutputTokens: 900,
  avgCacheRatioPct: 77,
};

const snapshot: ContextSnapshot = {
  version: "1.0.0",
  generatedAt: session.lastUpdatedAt,
  selectionMode: "latest",
  lockedConversationId: null,
  themeMode: "auto",
  localeMode: "auto",
  warnThresholdPct: 60,
  dangerThresholdPct: 80,
  pollIntervalMs: 3000,
  activeSession: session,
  latestTurn: turn,
  modelLimit: {
    model: turn.model,
    limitTokens: 100_000,
    usagePct: 60,
    alertLevel: "warn",
    source: "override",
  },
  recentTurns: [
    { ...turn, stepIndex: 1, flags: [] },
    { ...turn, stepIndex: 2, flags: ["compacted"], deltaKind: "compacted" },
    { ...turn, stepIndex: 3, flags: ["cache_drop"], cacheRatioPct: 45.2 },
    turn,
  ],
  ledger: {
    ...modelUsage,
    totalToolCalls: 7,
    errorStepCount: 2,
    compactionCount: 1,
    byModel: [modelUsage],
  },
  activeTranscriptPath: "/brain/abcd1234/transcript.jsonl",
  handoffContext: {
    recentFiles: ["src/shared/report.ts", "D:\\AI\\projects\\example\\a`b.ts"],
    latestAssistantText: "  Done.\n```ts\nconst example = true;\n```\nNext: verify.  ",
  },
  touchedFiles: [],
  promptTemplates: { handoffSummary: null, leanContext: null, customActions: [] },
  conversationApiAvailable: true,
  sessionAliases: {},
  customModelLimits: {},
  builtinModelLimits: {},
  sessions: [session],
  brainDir: "/brain",
  warnings: [],
};

const emptySnapshot: ContextSnapshot = {
  ...snapshot,
  activeSession: null,
  latestTurn: null,
  modelLimit: null,
  recentTurns: [],
  ledger: null,
  activeTranscriptPath: null,
  handoffContext: null,
  sessions: [],
};

const unknownLimit: ContextSnapshot = {
  ...snapshot,
  activeSession: { ...session, limitTokens: null, usagePct: null, alertLevel: "unknown" },
  modelLimit: {
    model: turn.model,
    limitTokens: null,
    usagePct: null,
    alertLevel: "unknown",
    source: "unknown",
  },
};

describe("toFileUri", () => {
  it.each([
    ["D:\\AI\\项目\\a b.ts", "file:///D:/AI/%E9%A1%B9%E7%9B%AE/a%20b.ts"],
    ["D:/AI/projects/foo bar/a.ts", "file:///D:/AI/projects/foo%20bar/a.ts"],
    ["\\\\server\\share\\a b.ts", "file://server/share/a%20b.ts"],
    ["//server/share/a b.ts", "file://server/share/a%20b.ts"],
    ["/tmp/a b.ts", "file:///tmp/a%20b.ts"],
    ["/tmp/a#b?c%.ts", "file:///tmp/a%23b%3Fc%25.ts"],
  ])("converts %s to a file URI", (path, uri) => {
    expect(toFileUri(path)).toBe(uri);
  });
});

describe.each(["en", "zh-CN"] as const)("rescue helpers in %s", (locale) => {
  const zh = locale === "zh-CN";

  it("asks for all four handoff sections", () => {
    const request = buildHandoffSummaryRequest(locale);
    const headings = zh
      ? ["已完成事项", "关键文件", "当前阻塞", "下一步"]
      : ["Done", "Key Files", "Current Blockers", "Next Steps"];
    for (const heading of headings) expect(request).toContain(heading);
  });

  it("continues in the same project with the conversation, files and safely fenced assistant text", () => {
    const prompt = buildNewChatHandoffPrompt(snapshot, locale);
    expect(prompt).toContain(zh ? "同一项目" : "same project");
    expect(prompt).toContain("Implement \\[Rescue\\] (abcd1234)");
    expect(prompt).toContain("` src/shared/report.ts `");
    expect(prompt).toContain("`` D:\\AI\\projects\\example\\a`b.ts ``");
    expect(prompt).toContain("````\nDone.\n```ts\nconst example = true;\n```\nNext: verify.\n````");
    const oversized = buildNewChatHandoffPrompt(
      { ...snapshot, handoffContext: { recentFiles: [], latestAssistantText: "a".repeat(2100) } },
      locale,
    );
    expect(oversized).toContain(`\n${"a".repeat(2000)}\n`);
  });

  it("provides a usable prompt without assistant text or a session", () => {
    const fallback = zh ? "暂无助手交接摘要" : "No assistant handoff summary";
    expect(buildNewChatHandoffPrompt(emptySnapshot, locale)).toContain(fallback);
    const prompt = buildNewChatHandoffPrompt(
      {
        ...snapshot,
        handoffContext: { recentFiles: ["src/shared/report.ts"], latestAssistantText: "  " },
      },
      locale,
    );
    expect(prompt).toContain(fallback);
    expect(prompt).toContain("src/shared/report.ts");
    expect(prompt).not.toContain("```");
  });

  it("attaches concise token, window and cache context and handles an unknown limit", () => {
    const lean = buildLeanModeContextText(snapshot, locale);
    for (const text of [
      "60,000",
      "60%",
      "95%",
      ...(zh
        ? ["文件片段", "批量", "简练"]
        : ["relevant file sections", "batch targeted lookups", "concise"]),
    ]) {
      expect(lean).toContain(text);
    }
    const unknown = buildLeanModeContextText(unknownLimit, locale);
    expect(unknown).toContain("60,000");
    expect(unknown).toContain("95%");
    expect(unknown).not.toContain("60%");
    expect(buildLeanModeContextText(emptySnapshot, locale)).toContain(
      zh ? "当前上下文用量未知" : "Current context usage is unknown",
    );
  });

  it("reports current usage, every ledger total, per-model rows and flagged turns", () => {
    const report = formatMarkdownReport(snapshot, locale);
    const labels = zh
      ? [
          "上下文用量报告",
          "Σ 输入",
          "Σ 缓存",
          "Σ 输出",
          "工具调用",
          "错误",
          "压缩",
          "Token 激增",
          "上下文压缩",
          "缓存命中率下降",
        ]
      : [
          "Context Usage Report",
          "Σ input",
          "Σ cache",
          "Σ output",
          "Tool calls",
          "Errors",
          "Compactions",
          "Token spike",
          "Compaction",
          "Cache drop",
        ];
    for (const text of [
      ...labels,
      "Implement \\[Rescue\\]",
      "60,000",
      "60%",
      "95%",
      "45.2%",
      "| model\\|variant | 4 | 23,000 | 77,000 | 900 | 77% |",
    ]) {
      expect(report).toContain(text);
    }
    expect(report).toContain(
      zh
        ? "**工具调用** · 7\n- **错误** · 2\n- **压缩** · 1"
        : "**Tool calls** · 7\n- **Errors** · 2\n- **Compactions** · 1",
    );
    expect(report).not.toContain(zh ? "**步骤 1**" : "**Step 1**");
  });

  it("renders unknown usage and empty activity explicitly", () => {
    expect(formatMarkdownReport(unknownLimit, locale)).toContain(
      zh ? "**上下文窗口占用** · 未知" : "**Context window usage** · Unknown",
    );
    const empty = formatMarkdownReport(emptySnapshot, locale);
    for (const text of zh
      ? ["无活动对话", "暂无累计用量", "暂无模型用量", "近期没有标记的轮次"]
      : [
          "No active conversation",
          "No cumulative usage recorded",
          "No model usage recorded",
          "No recent turns flagged",
        ]) {
      expect(empty).toContain(text);
    }
  });
});
