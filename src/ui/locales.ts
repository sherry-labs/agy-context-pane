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
  settingsTemplatesTitle: string;
  settingsHandoffLabel: string;
  settingsLeanLabel: string;
  settingsSlotTitle: string;
  settingsSlotLabelPlaceholder: string;
  settingsSlotPromptPlaceholder: string;
  settingsTriggerMessage: string;
  settingsTriggerContext: string;
  settingsResetTemplates: string;
  settingsTemplatesResetToast: string;
  modeLatest: string;
  modeLocked: string;
  lockAction: string;
  unlockAction: string;
  refreshAction: string;
  renameBtnTitle: string;
  renamePlaceholderApi: string;
  renamePlaceholderAlias: string;
  renameSave: string;
  renameCancel: string;
  renameSavedApi: string;
  renameSavedAlias: string;
  overviewBtn: string;
  backToOverview: string;
  overviewTitle: string;
  overviewShowSubagents: string;
  overviewShowArchived: string;
  overviewEmpty: string;
  overviewPinTitle: string;
  overviewStarTitle: string;
  overviewArchiveTitle: string;
  overviewUnarchiveTitle: string;
  toastPinned: string;
  toastUnpinned: string;
  toastStarred: string;
  toastUnstarred: string;
  toastArchived: string;
  toastUnarchived: string;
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
  rescueTitle: string;
  rescueToggleShow: string;
  rescueToggleHide: string;
  rescueHandoff: string;
  rescueNewChat: string;
  rescueLeanOn: string;
  rescueLeanOff: string;
  rescueCompact: string;
  rescueOpenLog: string;
  rescueCopyReport: string;
  toastHandoffSent: string;
  toastNewChatStarted: string;
  toastLeanAttached: string;
  toastLeanCleared: string;
  toastCompactSent: string;
  toastCompactCopied: string;
  toastCustomSent: string;
  toastCustomAttached: string;
  toastLogOpened: string;
  toastLogPathCopied: string;
  toastFileOpened: string;
  toastFilePathCopied: string;
  toastReportCopied: string;
  toastActionFailed: string;
  trendTitle: string;
  timelineToggleShow: string;
  timelineToggleHide: string;
  timelineHoverHint: string;
  flagSpike: string;
  flagCompacted: string;
  flagModelSwitch: string;
  flagCacheDrop: string;
  flagError: string;
  filesTitle: string;
  filesToggleShow: string;
  filesToggleHide: string;
  fileKindMod: string;
  fileKindRead: string;
  ledgerTitle: string;
  ledgerToggleShow: string;
  ledgerToggleHide: string;
  ledgerInputAdded: string;
  ledgerCacheRead: string;
  ledgerOutputTotal: string;
  ledgerAvgCache: string;
  ledgerToolCalls: string;
  ledgerErrors: string;
  ledgerCompactions: string;
  ledgerByModel: string;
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
    settingsTemplatesTitle: "Quick Action Templates",
    settingsHandoffLabel: "Draft Handoff prompt",
    settingsLeanLabel: "Lean Next Turn context pill",
    settingsSlotTitle: "Custom Slot",
    settingsSlotLabelPlaceholder: "Button label",
    settingsSlotPromptPlaceholder: "Prompt text (leave empty to disable)",
    settingsTriggerMessage: "Send message",
    settingsTriggerContext: "Attach context pill",
    settingsResetTemplates: "Reset Defaults",
    settingsTemplatesResetToast: "Templates reset to defaults",
    modeLatest: "Latest",
    modeLocked: "Locked",
    lockAction: "Lock",
    unlockAction: "Unlock",
    refreshAction: "Refresh",
    renameBtnTitle: "Rename conversation",
    renamePlaceholderApi: "Rename Antigravity conversation...",
    renamePlaceholderAlias: "Local alias (empty to reset)...",
    renameSave: "Save",
    renameCancel: "Cancel",
    renameSavedApi: "Renamed in Antigravity",
    renameSavedAlias: "Saved local alias",
    overviewBtn: "All",
    backToOverview: "← Overview",
    overviewTitle: "Active Conversations",
    overviewShowSubagents: "Subagents",
    overviewShowArchived: "Archived",
    overviewEmpty: "No conversations with recorded model turns yet.",
    overviewPinTitle: "Pin / Unpin",
    overviewStarTitle: "Star / Unstar",
    overviewArchiveTitle: "Archive (hide safely)",
    overviewUnarchiveTitle: "Unarchive",
    toastPinned: "Conversation pinned",
    toastUnpinned: "Conversation unpinned",
    toastStarred: "Conversation starred",
    toastUnstarred: "Conversation unstarred",
    toastArchived: "Conversation archived",
    toastUnarchived: "Conversation restored",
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
    rescueTitle: "Quick Actions",
    rescueToggleShow: "Actions ▾",
    rescueToggleHide: "Actions ▴",
    rescueHandoff: "Draft Handoff",
    rescueNewChat: "New Chat + Handoff",
    rescueLeanOn: "Lean Next Turn",
    rescueLeanOff: "Lean ON · Clear",
    rescueCompact: "Compact Context",
    rescueOpenLog: "Open Log",
    rescueCopyReport: "Copy Report",
    toastHandoffSent: "Handoff request sent to chat",
    toastNewChatStarted: "Started new chat with handoff",
    toastLeanAttached: "Lean-mode pill attached to next message",
    toastLeanCleared: "Cleared lean-mode pill",
    toastCompactSent: "Sent /compact to chat",
    toastCompactCopied: "Copied /compact — paste (Ctrl+V) & press Enter",
    toastCustomSent: "Sent custom prompt to chat",
    toastCustomAttached: "Attached custom context pill",
    toastLogOpened: "Opened transcript.jsonl in side pane",
    toastLogPathCopied: "Copied transcript path to clipboard",
    toastFileOpened: "Opened file in side pane",
    toastFilePathCopied: "Copied file path to clipboard",
    toastReportCopied: "Copied Markdown usage report",
    toastActionFailed: "Action unavailable on this surface",
    trendTitle: "Recent 15 turns",
    timelineToggleShow: "Timeline ▾",
    timelineToggleHide: "Timeline ▴",
    timelineHoverHint: "Hover or click a bar to inspect step",
    flagSpike: "+20k surge",
    flagCompacted: "/compact",
    flagModelSwitch: "Switch",
    flagCacheDrop: "Cache <50%",
    flagError: "Error",
    filesTitle: "Touched Files",
    filesToggleShow: "Expand ▾",
    filesToggleHide: "Collapse ▴",
    fileKindMod: "MOD",
    fileKindRead: "READ",
    ledgerTitle: "Session Ledger",
    ledgerToggleShow: "Details ▾",
    ledgerToggleHide: "Details ▴",
    ledgerInputAdded: "New Input",
    ledgerCacheRead: "Cache Read",
    ledgerOutputTotal: "Output",
    ledgerAvgCache: "Avg Cache",
    ledgerToolCalls: "Tools",
    ledgerErrors: "Errors",
    ledgerCompactions: "Compacts",
    ledgerByModel: "By Model",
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
    settingsTemplatesTitle: "自定义快捷指令模板",
    settingsHandoffLabel: "「整理交接摘要」提示词",
    settingsLeanLabel: "「下一句省流胶囊」文案",
    settingsSlotTitle: "自定义快捷槽",
    settingsSlotLabelPlaceholder: "按钮名称",
    settingsSlotPromptPlaceholder: "提示词内容（留空则不启用）",
    settingsTriggerMessage: "发送消息 (sendMessage)",
    settingsTriggerContext: "挂载胶囊 (updateModelContext)",
    settingsResetTemplates: "恢复默认",
    settingsTemplatesResetToast: "已恢复默认指令模板",
    modeLatest: "最近更新",
    modeLocked: "已锁定",
    lockAction: "锁定",
    unlockAction: "解锁",
    refreshAction: "刷新",
    renameBtnTitle: "重命名对话",
    renamePlaceholderApi: "修改 Antigravity 真实标题...",
    renamePlaceholderAlias: "设置本地备注名（留空重置）...",
    renameSave: "确定",
    renameCancel: "取消",
    renameSavedApi: "已同步修改对话标题",
    renameSavedAlias: "已保存本地备注名",
    overviewBtn: "总览",
    backToOverview: "← 返回总览",
    overviewTitle: "近期活跃对话",
    overviewShowSubagents: "含子代理",
    overviewShowArchived: "含已归档",
    overviewEmpty: "暂无包含模型响应记录的对话。",
    overviewPinTitle: "置顶 / 取消置顶",
    overviewStarTitle: "标星 / 取消标星",
    overviewArchiveTitle: "归档（仅隐藏不删除）",
    overviewUnarchiveTitle: "取消归档",
    toastPinned: "已置顶对话",
    toastUnpinned: "已取消置顶",
    toastStarred: "已标星对话",
    toastUnstarred: "已取消标星",
    toastArchived: "已归档对话",
    toastUnarchived: "已取消归档",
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
    rescueTitle: "上下文抢救",
    rescueToggleShow: "抢救动作 ▾",
    rescueToggleHide: "抢救动作 ▴",
    rescueHandoff: "整理交接摘要",
    rescueNewChat: "带摘要开新对话",
    rescueLeanOn: "下一句省流模式",
    rescueLeanOff: "省流已挂载 · 取消",
    rescueCompact: "一键压缩上下文",
    rescueOpenLog: "打开日志",
    rescueCopyReport: "复制报告",
    toastHandoffSent: "已向当前对话发送交接摘要请求",
    toastNewChatStarted: "已在同项目拉起带摘要的新对话",
    toastLeanAttached: "已为下一句挂载省流提醒胶囊",
    toastLeanCleared: "已取消省流提醒胶囊",
    toastCompactSent: "已发送 /compact 压缩指令",
    toastCompactCopied: "已复制 /compact — 在输入框按 Ctrl+V 回车即可压缩",
    toastCustomSent: "已发送自定义快捷指令",
    toastCustomAttached: "已挂载自定义上下文胶囊",
    toastLogOpened: "已在侧栏打开 transcript.jsonl",
    toastLogPathCopied: "已复制 transcript.jsonl 路径",
    toastFileOpened: "已在侧栏打开文件",
    toastFilePathCopied: "已复制文件路径到剪贴板",
    toastReportCopied: "已复制 Markdown 用量报告",
    toastActionFailed: "当前视图不支持此操作",
    trendTitle: "最近 15 轮走势",
    timelineToggleShow: "近期轮次 ▾",
    timelineToggleHide: "近期轮次 ▴",
    timelineHoverHint: "悬停或点击柱条查看单步详情",
    flagSpike: "暴涨 >20k",
    flagCompacted: "/compact",
    flagModelSwitch: "换模型",
    flagCacheDrop: "掉缓存 <50%",
    flagError: "出错",
    filesTitle: "触碰文件",
    filesToggleShow: "展开 ▾",
    filesToggleHide: "收起 ▴",
    fileKindMod: "改",
    fileKindRead: "读",
    ledgerTitle: "本对话总账",
    ledgerToggleShow: "明细 ▾",
    ledgerToggleHide: "明细 ▴",
    ledgerInputAdded: "累计新增",
    ledgerCacheRead: "累计缓存",
    ledgerOutputTotal: "累计输出",
    ledgerAvgCache: "均缓存率",
    ledgerToolCalls: "工具调用",
    ledgerErrors: "出错步数",
    ledgerCompactions: "压缩次数",
    ledgerByModel: "分模型统计",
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
