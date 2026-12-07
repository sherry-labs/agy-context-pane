import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import type {
  AlertThresholds,
  ContextSnapshot,
  ModelLimitInfo,
  SessionSummary,
  TurnRecord,
} from "../shared/types.js";
import {
  computeModelLimitInfo,
  DEFAULT_MODEL_LIMITS,
  loadModelLimits,
  saveModelLimits,
} from "./model-limits.js";
import { type PanePreferences, StateStore } from "./state-store.js";
import { IncrementalTranscriptReader } from "./transcript-reader.js";

export const APP_VERSION = "1.0.0";
const MAX_SESSIONS = 30;
const MAX_RECENT_TURNS = 15;

export interface SessionManagerOptions {
  dataDir: string;
  brainDir: string;
  modelLimitsPath?: string;
}

interface SnapshotOptions {
  conversationId?: string;
  forceRefresh?: boolean;
}

interface DiscoveredSession {
  summary: SessionSummary;
  latestTurn: TurnRecord;
  modelLimit: ModelLimitInfo;
  transcriptPath: string;
  transcript: NonNullable<ReturnType<IncrementalTranscriptReader["read"]>>;
  updatedAtMs: number;
  mtimeMs: number;
}

export class SessionManager {
  private readonly stateStore: StateStore;
  private readonly readers = new Map<string, IncrementalTranscriptReader>();

  constructor(private readonly options: SessionManagerOptions) {
    this.stateStore = new StateStore(options.dataDir);
  }

  setPreferences({
    customModelLimits,
    ...preferences
  }: Partial<PanePreferences> & { customModelLimits?: Record<string, number> }): ContextSnapshot {
    if (customModelLimits !== undefined) {
      saveModelLimits(this.options.dataDir, customModelLimits, this.options.modelLimitsPath);
    }
    this.stateStore.update(preferences);
    return this.getSnapshot();
  }

  getSnapshot(options: SnapshotOptions = {}): ContextSnapshot {
    const preferences = this.stateStore.load();
    const { lockedConversationId, warnThresholdPct, dangerThresholdPct } = preferences;
    const thresholds = { warnPct: warnThresholdPct, dangerPct: dangerThresholdPct };
    const customModelLimits = loadModelLimits(this.options.dataDir, this.options.modelLimitsPath);
    const warnings: string[] = [];
    const discovered = this.discoverSessions(
      options.forceRefresh,
      warnings,
      customModelLimits,
      thresholds,
    );
    const selectionMode = lockedConversationId === null ? "latest" : "locked";
    let active: DiscoveredSession | undefined;
    if (lockedConversationId !== null) {
      active = discovered.find(({ summary }) => summary.conversationId === lockedConversationId);
      if (!active) {
        warnings.unshift(
          `Locked session ${lockedConversationId.slice(0, 8)} was not found on disk. Unlock to follow the latest session.`,
        );
      }
    } else {
      active =
        discovered.find(({ summary }) => summary.conversationId === options.conversationId) ??
        discovered.find(({ summary }) => !summary.isSubagent) ??
        discovered[0];
    }

    const sessions = discovered.slice(0, MAX_SESSIONS).map(({ summary }) => summary);
    if (selectionMode === "locked" && active && !sessions.includes(active.summary)) {
      sessions[MAX_SESSIONS - 1] = active.summary;
    }
    return {
      version: APP_VERSION,
      generatedAt: new Date().toISOString(),
      selectionMode,
      ...preferences,
      activeSession: active?.summary ?? null,
      latestTurn: active?.latestTurn ?? null,
      modelLimit: active?.modelLimit ?? null,
      recentTurns: active?.transcript.turns.slice(-MAX_RECENT_TURNS) ?? [],
      ledger: active ? { ...active.transcript.ledger } : null,
      activeTranscriptPath: active?.transcriptPath ?? null,
      handoffContext: active
        ? {
            latestAssistantText: active.transcript.latestAssistantText,
            recentFiles: [...active.transcript.recentFiles],
          }
        : null,
      customModelLimits,
      builtinModelLimits: { ...DEFAULT_MODEL_LIMITS },
      sessions,
      brainDir: this.options.brainDir,
      warnings,
    };
  }

  private discoverSessions(
    forceRefresh: boolean | undefined,
    warnings: string[],
    customModelLimits: Readonly<Record<string, number>>,
    thresholds: AlertThresholds,
  ): DiscoveredSession[] {
    let directories: string[];
    try {
      directories = readdirSync(this.options.brainDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.readers.clear();
      }
      warnings.push("Could not read the Antigravity brain directory.");
      return [];
    }
    const conversationIds = new Set(directories);
    for (const id of this.readers.keys()) {
      if (!conversationIds.has(id)) this.readers.delete(id);
    }

    const sessions: DiscoveredSession[] = [];
    let unreadableCount = 0;
    for (const conversationId of conversationIds) {
      const transcriptPath = resolve(
        this.options.brainDir,
        conversationId,
        ".system_generated",
        "logs",
        "transcript.jsonl",
      );
      let reader = this.readers.get(conversationId);
      if (!reader) {
        reader = new IncrementalTranscriptReader(transcriptPath);
        this.readers.set(conversationId, reader);
      }
      try {
        const state = reader.read(forceRefresh);
        const latestTurn = state?.turns.at(-1);
        if (!state || !latestTurn) continue;
        const shortId = conversationId.slice(0, 8);
        const isSubagent = !state.hasUserInput && state.sawSystemMessage;
        const lastUpdatedAt = latestTurn.createdAt;
        const timestamp = Date.parse(lastUpdatedAt);
        const modelLimit = computeModelLimitInfo(
          latestTurn.model,
          latestTurn.totalInputTokens,
          customModelLimits,
          thresholds,
        );
        const { limitTokens, usagePct, alertLevel } = modelLimit;
        sessions.push({
          summary: {
            conversationId,
            shortId,
            title: state.firstUserTitle ?? `${isSubagent ? "Subagent" : "Session"} ${shortId}`,
            isSubagent,
            lastUpdatedAt,
            lastModel: latestTurn.model,
            lastTotalInputTokens: latestTurn.totalInputTokens,
            limitTokens,
            usagePct,
            alertLevel,
            turnCount: state.turns.length,
            hasCompaction: state.hasCompaction,
          },
          latestTurn,
          modelLimit,
          transcriptPath,
          transcript: state,
          updatedAtMs: Number.isNaN(timestamp) ? state.lastMtimeMs : timestamp,
          mtimeMs: state.lastMtimeMs,
        });
      } catch {
        unreadableCount += 1;
      }
    }
    if (unreadableCount > 0) {
      warnings.push(`Could not read ${unreadableCount} Antigravity transcript(s).`);
    }
    return sessions.sort(
      (a, b) =>
        b.updatedAtMs - a.updatedAtMs ||
        b.mtimeMs - a.mtimeMs ||
        a.summary.conversationId.localeCompare(b.summary.conversationId),
    );
  }
}
