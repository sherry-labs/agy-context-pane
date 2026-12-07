import type { LocaleMode } from "../shared/types.js";

export type SupportedLocale = "en" | "zh-CN";

export interface LocaleStrings {
  appTitle: string;
  themeAuto: string;
  themeDark: string;
  themeLight: string;
  localeAuto: string;
  modeLatest: string;
  modeLocked: string;
  lockAction: string;
  unlockAction: string;
  refreshAction: string;
  subagentTag: string;
  totalInputLabel: string;
  unknownLimitNote: string;
  compactAdvice: string;
  cacheReadLabel: string;
  uncachedShort: string;
  outputShort: string;
  deltaLabel: string;
  deltaInitial: string;
  deltaModelSwitch: string;
  deltaCompacted: string;
  trendTitle: string;
  turnsUnit: string;
  stepPrefix: string;
  emptyTitle: string;
  emptyHint: string;
  lockedMissingHint: string;
  noSessionsOption: string;
  errorTurnTag: string;
}

export const LOCALE_DICTIONARIES: Record<SupportedLocale, LocaleStrings> = {
  en: {
    appTitle: "Context",
    themeAuto: "Auto",
    themeDark: "Dark",
    themeLight: "Light",
    localeAuto: "Auto",
    modeLatest: "Latest",
    modeLocked: "Locked",
    lockAction: "Lock",
    unlockAction: "Unlock",
    refreshAction: "Refresh",
    subagentTag: "[Subagent]",
    totalInputLabel: "Last Input",
    unknownLimitNote: "Unknown model limit · exact tokens only",
    compactAdvice: "Over 80% of reference window — consider running /compact",
    cacheReadLabel: "Cache Read",
    uncachedShort: "new",
    outputShort: "out",
    deltaLabel: "Turn Delta",
    deltaInitial: "First turn",
    deltaModelSwitch: "Model switch",
    deltaCompacted: "/compact",
    trendTitle: "Recent 15 turns",
    turnsUnit: "turns",
    stepPrefix: "Step",
    emptyTitle: "Waiting for model turn",
    emptyHint: "No PLANNER_RESPONSE records found yet in local transcripts.",
    lockedMissingHint: "Locked session not found on disk. Unlock to follow the latest session.",
    noSessionsOption: "No active sessions",
    errorTurnTag: "ERR",
  },
  "zh-CN": {
    appTitle: "上下文",
    themeAuto: "自动",
    themeDark: "深色",
    themeLight: "浅色",
    localeAuto: "自动",
    modeLatest: "最近更新",
    modeLocked: "已锁定",
    lockAction: "锁定",
    unlockAction: "解锁",
    refreshAction: "刷新",
    subagentTag: "[子代理]",
    totalInputLabel: "上次总输入",
    unknownLimitNote: "未知模型上限 · 仅显示精确 Token",
    compactAdvice: "已超过参考上限 80%，建议执行 /compact 压缩上下文",
    cacheReadLabel: "缓存读入",
    uncachedShort: "新增",
    outputShort: "输出",
    deltaLabel: "轮次净变化",
    deltaInitial: "首轮",
    deltaModelSwitch: "切换模型",
    deltaCompacted: "/compact 压缩",
    trendTitle: "最近 15 轮走势",
    turnsUnit: "轮",
    stepPrefix: "步骤",
    emptyTitle: "等待模型响应",
    emptyHint: "本机 transcript.jsonl 中尚未检测到 PLANNER_RESPONSE 记录。",
    lockedMissingHint: "已锁定的会话在磁盘上未找到，可解锁恢复跟踪最近更新。",
    noSessionsOption: "暂无会话",
    errorTurnTag: "异常",
  },
};

export function resolveLocale(mode: LocaleMode, hostLocale?: string | null): SupportedLocale {
  if (mode === "zh-CN" || mode === "en") {
    return mode;
  }
  const candidate = hostLocale || (typeof navigator !== "undefined" ? navigator.language : "");
  return /^zh\b/i.test(candidate) ? "zh-CN" : "en";
}
