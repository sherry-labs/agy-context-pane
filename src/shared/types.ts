export type ThemeMode = "auto" | "dark" | "light";

export type LocaleMode = "auto" | "zh-CN" | "en";

export type DeltaKind = "initial" | "normal" | "model_switch" | "compacted";

export type AlertLevel = "ok" | "warn" | "danger" | "unknown";

export type SelectionMode = "latest" | "locked";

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
}

export interface SessionSummary {
  conversationId: string;
  shortId: string;
  title: string;
  isSubagent: boolean;
  lastUpdatedAt: string;
  lastModel: string | null;
  lastTotalInputTokens: number | null;
  turnCount: number;
  hasCompaction: boolean;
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
  activeSession: SessionSummary | null;
  latestTurn: TurnRecord | null;
  modelLimit: ModelLimitInfo | null;
  recentTurns: TurnRecord[];
  sessions: SessionSummary[];
  brainDir: string;
  warnings: string[];
}
