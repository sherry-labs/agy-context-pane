import type { ContextSnapshot, TurnFlag } from "./types.js";

type ReportLocale = "en" | "zh-CN";

export function toFileUri(filePath: string): string {
  const normalized = filePath.replaceAll("\\", "/");
  const path = normalized.startsWith("/") ? normalized : `/${normalized}`;
  const encoded = encodeURI(path).replaceAll("#", "%23").replaceAll("?", "%3F");
  return encoded.startsWith("//") ? `file:${encoded}` : `file://${encoded}`;
}

function formatter(locale: ReportLocale): Intl.NumberFormat {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
}

function markdownText(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\\`*_[\]<>|]/g, "\\$&");
}

function backticks(value: string, minimum: number): string {
  let length = minimum;
  for (const run of value.match(/`+/g) ?? []) length = Math.max(length, run.length + 1);
  return "`".repeat(length);
}

export function buildHandoffSummaryRequest(locale: ReportLocale): string {
  return locale === "zh-CN"
    ? "请为新对话写一份简明的交接摘要。按以下四项组织：已完成事项、关键文件（附路径和用途）、当前阻塞、下一步。请保留继续工作所需的决定和验证结果。"
    : "Write a concise handoff summary for a new conversation. Use four sections: Done, Key Files (with paths and purpose), Current Blockers, and Next Steps. Include decisions and verification results needed to resume.";
}

export function buildNewChatHandoffPrompt(snapshot: ContextSnapshot, locale: ReportLocale): string {
  const zh = locale === "zh-CN";
  const { activeSession, handoffContext } = snapshot;
  const sections = [
    zh
      ? "请在同一项目中接续上一段对话，结合交接内容和项目现状从下一项未完成的工作继续。"
      : "Continue the previous conversation in the same project. Use this handoff and the current project state to pick up at the next unfinished step.",
  ];
  if (activeSession) {
    sections.push(
      `**${zh ? "上一段对话" : "Previous conversation"}** · ${markdownText(activeSession.title)} (${markdownText(activeSession.shortId)})`,
    );
  }

  const files = handoffContext?.recentFiles.map((file) => file.trim()).filter(Boolean) ?? [];
  if (files.length > 0) {
    const items = files.map((file) => {
      const path = file.replace(/\s*\r?\n\s*/g, " ");
      const fence = backticks(path, 1);
      return `- ${fence} ${path} ${fence}`;
    });
    sections.push([`**${zh ? "关键文件" : "Key files"}**`, ...items].join("\n"));
  }

  const summary = handoffContext?.latestAssistantText?.trim().slice(0, 2000).trimEnd();
  if (summary) {
    const fence = backticks(summary, 3);
    sections.push(
      `**${zh ? "最近的助手交接内容" : "Latest assistant handoff"}**\n\n${fence}\n${summary}\n${fence}`,
    );
  } else {
    sections.push(
      zh
        ? "暂无助手交接摘要。请根据现有项目资料确认进度，如有必要，请询问缺少的信息。"
        : "No assistant handoff summary is available. Use the available project context to establish progress and ask for any missing details needed to continue.",
    );
  }
  return sections.join("\n\n");
}

export function buildLeanModeContextText(snapshot: ContextSnapshot, locale: ReportLocale): string {
  const zh = locale === "zh-CN";
  const { latestTurn, modelLimit, activeSession } = snapshot;
  const number = formatter(locale);
  const input = latestTurn?.totalInputTokens ?? activeSession?.lastTotalInputTokens;
  const usage = modelLimit?.usagePct ?? activeSession?.usagePct;
  const window =
    usage == null
      ? ""
      : zh
        ? `（占窗口的 ${number.format(usage)}%）`
        : ` (${number.format(usage)}% of window)`;
  const cache =
    latestTurn == null
      ? ""
      : zh
        ? `，缓存命中率 ${number.format(latestTurn.cacheRatioPct)}%`
        : `, with a ${number.format(latestTurn.cacheRatioPct)}% cache hit rate`;
  if (zh) {
    const current =
      input == null
        ? "当前上下文用量未知"
        : `当前上下文使用 ${number.format(input)} 个输入 token${window}${cache}`;
    return `${current}。请只读取相关的文件片段，批量执行有针对性的查询，并保持输出简练。`;
  }
  const current =
    input == null
      ? "Current context usage is unknown"
      : `Current context usage is ${number.format(input)} input tokens${window}${cache}`;
  return `${current}. Read only relevant file sections, batch targeted lookups, and keep output concise.`;
}

const FLAG_NAMES: Record<ReportLocale, Record<TurnFlag, string>> = {
  en: {
    spike: "Token spike",
    compacted: "Compaction",
    model_switch: "Model switch",
    cache_drop: "Cache drop",
    error: "Error",
  },
  "zh-CN": {
    spike: "Token 激增",
    compacted: "上下文压缩",
    model_switch: "模型切换",
    cache_drop: "缓存命中率下降",
    error: "错误",
  },
};

export function formatMarkdownReport(snapshot: ContextSnapshot, locale: ReportLocale): string {
  const zh = locale === "zh-CN";
  const { activeSession, latestTurn, modelLimit, ledger, recentTurns } = snapshot;
  const { format } = formatter(locale);
  const unknown = zh ? "未知" : "Unknown";
  const count = (value: number | null | undefined) => (value == null ? unknown : format(value));
  const percent = (value: number | null | undefined) =>
    value == null ? unknown : `${format(value)}%`;
  const title = activeSession?.title ?? (zh ? "无活动对话" : "No active conversation");
  const model = latestTurn?.model ?? modelLimit?.model ?? activeSession?.lastModel ?? unknown;
  const report = [
    zh ? "# 上下文用量报告" : "# Context Usage Report",
    "",
    `- **${zh ? "对话" : "Conversation"}** · ${markdownText(title)}`,
    `- **${zh ? "模型" : "Model"}** · ${markdownText(model)}`,
    `- **${zh ? "当前输入 token" : "Current input tokens"}** · ${count(latestTurn?.totalInputTokens ?? activeSession?.lastTotalInputTokens)}`,
    `- **${zh ? "上下文窗口占用" : "Context window usage"}** · ${percent(modelLimit?.usagePct ?? activeSession?.usagePct)}`,
    `- **${zh ? "缓存命中率" : "Cache hit rate"}** · ${percent(latestTurn?.cacheRatioPct)}`,
    "",
    zh ? "## 累计用量" : "## Cumulative Usage",
    "",
  ];
  if (ledger) {
    const totals: [string, string][] = [
      [zh ? "Σ 输入" : "Σ input", format(ledger.totalInputAdded)],
      [zh ? "Σ 缓存" : "Σ cache", format(ledger.totalCacheRead)],
      [zh ? "Σ 输出" : "Σ output", format(ledger.totalOutputTokens)],
      [zh ? "平均缓存命中率" : "Average cache hit rate", percent(ledger.avgCacheRatioPct)],
      [zh ? "工具调用" : "Tool calls", format(ledger.totalToolCalls)],
      [zh ? "错误" : "Errors", format(ledger.errorStepCount)],
      [zh ? "压缩" : "Compactions", format(ledger.compactionCount)],
    ];
    report.push(...totals.map(([label, value]) => `- **${label}** · ${value}`));
  } else {
    report.push(zh ? "暂无累计用量。" : "No cumulative usage recorded.");
  }

  report.push("", zh ? "## 按模型统计" : "## Usage by Model", "");
  if (ledger?.byModel.length) {
    report.push(
      zh
        ? "| 模型 | 轮次 | Σ 输入 | Σ 缓存 | Σ 输出 | 平均缓存命中率 |"
        : "| Model | Turns | Σ input | Σ cache | Σ output | Avg. cache hit rate |",
      "| --- | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const row of ledger.byModel) {
      report.push(
        `| ${markdownText(row.model)} | ${format(row.turnCount)} | ${format(row.totalInputAdded)} | ${format(row.totalCacheRead)} | ${format(row.totalOutputTokens)} | ${percent(row.avgCacheRatioPct)} |`,
      );
    }
  } else {
    report.push(zh ? "暂无模型用量。" : "No model usage recorded.");
  }

  report.push("", zh ? "## 最近标记的轮次" : "## Flagged Recent Turns", "");
  const flagged = recentTurns.filter((turn) => turn.flags.length > 0);
  for (const turn of flagged) {
    const flags = turn.flags.map((flag) => FLAG_NAMES[locale][flag]).join(zh ? "、" : ", ");
    const step = zh ? `步骤 ${turn.stepIndex}` : `Step ${turn.stepIndex}`;
    const input = `${format(turn.totalInputTokens)} ${zh ? "个输入 token" : "input tokens"}`;
    const cache = zh
      ? `缓存命中率 ${percent(turn.cacheRatioPct)}`
      : `${percent(turn.cacheRatioPct)} cache hit`;
    report.push(`- **${step}** · ${flags} · ${input} · ${cache}`);
  }
  if (flagged.length === 0) report.push(zh ? "近期没有标记的轮次。" : "No recent turns flagged.");
  return report.join("\n");
}
