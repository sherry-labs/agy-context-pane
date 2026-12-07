export type ThemeMode = "auto" | "dark" | "light";

export type LocaleMode = "auto" | "zh-CN" | "en";

export type PollIntervalMs = 0 | 3000 | 5000 | 10000;

export type DeltaKind = "initial" | "normal" | "model_switch" | "compacted";

export type TurnFlag = "spike" | "compacted" | "model_switch" | "cache_drop" | "error";

export type AlertLevel = "ok" | "warn" | "danger" | "unknown";

export type SelectionMode = "latest" | "locked";

export type TitleSource = "api" | "annotation" | "alias" | "transcript";

export interface ToolCallSummary {
  name: string;
  count: number;
}

export interface AlertThresholds {
  warnPct: number;
  dangerPct: number;
}

export interface ModelUsageEntry {
  model: string;
  turnCount: number;
  totalInputAdded: number;
  totalCacheRead: number;
  totalOutputTokens: number;
  avgCacheRatioPct: number;
}

export interface SessionLedger {
  turnCount: number;
  totalInputAdded: number;
  totalCacheRead: number;
  totalOutputTokens: number;
  avgCacheRatioPct: number;
  totalToolCalls: number;
  errorStepCount: number;
  compactionCount: number;
  byModel: ModelUsageEntry[];
}

export interface HandoffContext {
  latestAssistantText: string | null;
  recentFiles: string[];
}

export type TouchedFileKind = "modified" | "read";

export interface TouchedFileEntry {
  path: string;
  basename: string;
  kind: TouchedFileKind;
  reads: number;
  writes: number;
  totalOps: number;
}

export type CustomActionTrigger = "sendMessage" | "updateModelContext";

export interface CustomQuickAction {
  id: string;
  label: string;
  prompt: string;
  trigger: CustomActionTrigger;
}

export interface PromptTemplates {
  handoffSummary: string | null;
  leanContext: string | null;
  customActions: CustomQuickAction[];
}

export interface TurnRecord {
  stepIndex: number;
  createdAt: string;
  model: string;
  status: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalInputTokens: number;
  cacheRatioPct: number;
  deltaTokens: number | null;
  deltaKind: DeltaKind;
  previousModel: string | null;
  toolCalls: ToolCallSummary[];
  toolCallCount: number;
  hasError: boolean;
  errorMessage: string | null;
  flags: TurnFlag[];
}

export interface SessionSummary {
  conversationId: string;
  shortId: string;
  title: string;
  titleSource: TitleSource;
  projectName: string | null;
  isSubagent: boolean;
  lastUpdatedAt: string;
  lastModel: string | null;
  lastTotalInputTokens: number | null;
  limitTokens: number | null;
  usagePct: number | null;
  alertLevel: AlertLevel;
  turnCount: number;
  hasCompaction: boolean;
  pinned: boolean;
  starred: boolean;
  archived: boolean;
}

export interface ModelLimitInfo {
  model: string;
  limitTokens: number | null;
  usagePct: number | null;
  alertLevel: AlertLevel;
  source: "builtin" | "override" | "unknown";
}

export interface ContextSnapshot {
  version: string;
  generatedAt: string;
  selectionMode: SelectionMode;
  lockedConversationId: string | null;
  themeMode: ThemeMode;
  localeMode: LocaleMode;
  warnThresholdPct: number;
  dangerThresholdPct: number;
  pollIntervalMs: PollIntervalMs;
  activeSession: SessionSummary | null;
  latestTurn: TurnRecord | null;
  modelLimit: ModelLimitInfo | null;
  recentTurns: TurnRecord[];
  ledger: SessionLedger | null;
  activeTranscriptPath: string | null;
  handoffContext: HandoffContext | null;
  touchedFiles: TouchedFileEntry[];
  promptTemplates: PromptTemplates;
  conversationApiAvailable: boolean;
  sessionAliases: Record<string, string>;
  customModelLimits: Record<string, number>;
  builtinModelLimits: Record<string, number>;
  sessions: SessionSummary[];
  brainDir: string;
  warnings: string[];
}
