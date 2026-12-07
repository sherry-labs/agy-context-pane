import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { ContextSnapshot, SessionSummary, TurnRecord } from "../shared/types.js";
import { computeModelLimitInfo, loadModelLimits } from "./model-limits.js";
import { type PanePreferences, StateStore } from "./state-store.js";
import { IncrementalTranscriptReader } from "./transcript-reader.js";

export const APP_VERSION = "0.1.0";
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
  turns: TurnRecord[];
  updatedAtMs: number;
  mtimeMs: number;
}

export class SessionManager {
  private readonly stateStore: StateStore;
  private readonly readers = new Map<string, IncrementalTranscriptReader>();

  constructor(private readonly options: SessionManagerOptions) {
    this.stateStore = new StateStore(options.dataDir);
  }

  setPreferences(patch: Partial<PanePreferences>): ContextSnapshot {
    this.stateStore.update(patch);
    return this.getSnapshot();
  }

  getSnapshot(options: SnapshotOptions = {}): ContextSnapshot {
    const { lockedConversationId, themeMode, localeMode } = this.stateStore.load();
    const warnings: string[] = [];
    const discovered = this.discoverSessions(options.forceRefresh, warnings);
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
    const latestTurn = active?.latestTurn ?? null;
    const modelLimit = latestTurn
      ? computeModelLimitInfo(
          latestTurn.model,
          latestTurn.totalInputTokens,
          loadModelLimits(this.options.dataDir, this.options.modelLimitsPath),
        )
      : null;

    return {
      version: APP_VERSION,
      generatedAt: new Date().toISOString(),
      selectionMode,
      lockedConversationId,
      themeMode,
      localeMode,
      activeSession: active?.summary ?? null,
      latestTurn,
      modelLimit,
      recentTurns: active?.turns.slice(-MAX_RECENT_TURNS) ?? [],
      sessions,
      brainDir: this.options.brainDir,
      warnings,
    };
  }

  private discoverSessions(
    forceRefresh: boolean | undefined,
    warnings: string[],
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
      let reader = this.readers.get(conversationId);
      if (!reader) {
        reader = new IncrementalTranscriptReader(
          join(
            this.options.brainDir,
            conversationId,
            ".system_generated",
            "logs",
            "transcript.jsonl",
          ),
        );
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
        sessions.push({
          summary: {
            conversationId,
            shortId,
            title: state.firstUserTitle ?? `${isSubagent ? "Subagent" : "Session"} ${shortId}`,
            isSubagent,
            lastUpdatedAt,
            lastModel: latestTurn.model,
            lastTotalInputTokens: latestTurn.totalInputTokens,
            turnCount: state.turns.length,
            hasCompaction: state.hasCompaction,
          },
          latestTurn,
          turns: state.turns,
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
