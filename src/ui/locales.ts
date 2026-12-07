import type { LocaleMode } from "../shared/types.js";

export type SupportedLocale = "en" | "zh-CN";

export interface LocaleStrings {
  appTitle: string;
  themeAuto: string;
  themeDark: string;
  themeLight: string;
  localeAuto: string;
  settingsBtnTitle: string;
  settingsTitle: string;
  settingsThresholds: string;
  settingsWarnPct: string;
  settingsDangerPct: string;
  settingsPollLabel: string;
  settingsPollManual: string;
  settingsCustomLimits: string;
  settingsModelPlaceholder: string;
  settingsLimitPlaceholder: string;
  settingsAddBtn: string;
  settingsSaveBtn: string;
  settingsSavedToast: string;
  settingsInvalidThresholds: string;
  settingsNoCustomLimits: string;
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
  timelineToggleShow: string;
  timelineToggleHide: string;
  timelineHoverHint: string;
  flagSpike: string;
  flagCompacted: string;
  flagModelSwitch: string;
  flagCacheDrop: string;
  flagError: string;
  ledgerTitle: string;
  ledgerInputAdded: string;
  ledgerCacheRead: string;
  ledgerOutputTotal: string;
  ledgerAvgCache: string;
  ledgerToolCalls: string;
  ledgerErrors: string;
  ledgerCompactions: string;
  ledgerByModel: string;
  ledgerColModel: string;
  ledgerColTurns: string;
  ledgerColOutput: string;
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
    settingsBtnTitle: "Settings",
    settingsTitle: "Settings",
    settingsThresholds: "Alert thresholds (%)",
    settingsWarnPct: "Warn ≥",
    settingsDangerPct: "Danger >",
    settingsPollLabel: "Auto-refresh",
    settingsPollManual: "Manual",
    settingsCustomLimits: "Custom model limits",
    settingsModelPlaceholder: "Model ID or prefix-",
    settingsLimitPlaceholder: "Tokens (e.g. 200000)",
    settingsAddBtn: "Add",
    settingsSaveBtn: "Save",
    settingsSavedToast: "Saved",
    settingsInvalidThresholds: "Warn % must be lower than Danger % (10–99)",
    settingsNoCustomLimits: "Using built-in reference limits only.",
    modeLatest: "Latest",
    modeLocked: "Locked",
    lockAction: "Lock",
    unlockAction: "Unlock",
    refreshAction: "Refresh",
    subagentTag: "[Subagent]",
    totalInputLabel: "Last Input",
    unknownLimitNote: "Unknown model limit · exact tokens only",
    compactAdvice: "Over danger threshold — consider running /compact",
    cacheReadLabel: "Cache Read",
    uncachedShort: "new",
    outputShort: "out",
    deltaLabel: "Turn Delta",
    deltaInitial: "First turn",
    deltaModelSwitch: "Model switch",
    deltaCompacted: "/compact",
    trendTitle: "Recent 15 turns",
    timelineToggleShow: "Timeline ▾",
    timelineToggleHide: "Timeline ▴",
    timelineHoverHint: "Hover or click a bar to inspect step",
    flagSpike: "+20k surge",
    flagCompacted: "/compact",
    flagModelSwitch: "Switch",
    flagCacheDrop: "Cache <50%",
    flagError: "Error",
    ledgerTitle: "Session Ledger",
    ledgerInputAdded: "New Input",
    ledgerCacheRead: "Cache Read",
    ledgerOutputTotal: "Output",
    ledgerAvgCache: "Avg Cache",
    ledgerToolCalls: "Tools",
    ledgerErrors: "Errors",
    ledgerCompactions: "Compacts",
    ledgerByModel: "By Model",
    ledgerColModel: "Model",
    ledgerColTurns: "Turns",
    ledgerColOutput: "Output",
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
    settingsBtnTitle: "设置",
    settingsTitle: "面板设置",
    settingsThresholds: "预警阈值（%）",
    settingsWarnPct: "黄灯 ≥",
    settingsDangerPct: "红灯 >",
    settingsPollLabel: "自动刷新",
    settingsPollManual: "手动",
    settingsCustomLimits: "自定义模型上限",
    settingsModelPlaceholder: "模型名或前缀-",
    settingsLimitPlaceholder: "上限 Token（如 200000）",
    settingsAddBtn: "添加",
    settingsSaveBtn: "保存",
    settingsSavedToast: "已保存",
    settingsInvalidThresholds: "黄灯阈值须小于红灯阈值（10–99）",
    settingsNoCustomLimits: "当前仅使用内置参考上限。",
    modeLatest: "最近更新",
    modeLocked: "已锁定",
    lockAction: "锁定",
    unlockAction: "解锁",
    refreshAction: "刷新",
    subagentTag: "[子代理]",
    totalInputLabel: "上次总输入",
    unknownLimitNote: "未知模型上限 · 仅显示精确 Token",
    compactAdvice: "已超过红灯预警阈值，建议执行 /compact 压缩上下文",
    cacheReadLabel: "缓存读入",
    uncachedShort: "新增",
    outputShort: "输出",
    deltaLabel: "轮次净变化",
    deltaInitial: "首轮",
    deltaModelSwitch: "切换模型",
    deltaCompacted: "/compact 压缩",
    trendTitle: "最近 15 轮走势",
    timelineToggleShow: "近期轮次 ▾",
    timelineToggleHide: "近期轮次 ▴",
    timelineHoverHint: "悬停或点击柱条查看单步详情",
    flagSpike: "暴涨 >20k",
    flagCompacted: "/compact",
    flagModelSwitch: "换模型",
    flagCacheDrop: "掉缓存 <50%",
    flagError: "出错",
    ledgerTitle: "本对话总账",
    ledgerInputAdded: "累计新增",
    ledgerCacheRead: "累计缓存",
    ledgerOutputTotal: "累计输出",
    ledgerAvgCache: "均缓存率",
    ledgerToolCalls: "工具调用",
    ledgerErrors: "出错步数",
    ledgerCompactions: "压缩次数",
    ledgerByModel: "分模型统计",
    ledgerColModel: "模型",
    ledgerColTurns: "轮次",
    ledgerColOutput: "累计输出",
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
