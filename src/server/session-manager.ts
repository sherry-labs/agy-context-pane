import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import type {
  AlertThresholds,
  ContextSnapshot,
  ModelLimitInfo,
  SessionSummary,
  TurnRecord,
} from "../shared/types.js";
import { readLocalAnnotationTitle } from "./annotation-reader.js";
import {
  type ConversationAnnotationPatch,
  ConversationApiClient,
  type ConversationApiMeta,
} from "./conversation-api.js";
import {
  computeModelLimitInfo,
  DEFAULT_MODEL_LIMITS,
  loadModelLimits,
  saveModelLimits,
} from "./model-limits.js";
import { normalizeSessionAlias, type PanePreferencesPatch, StateStore } from "./state-store.js";
import { IncrementalTranscriptReader } from "./transcript-reader.js";

export const APP_VERSION = "1.0.0";
const MAX_SESSIONS = 30;
const MAX_RECENT_TURNS = 15;

export interface SessionManagerOptions {
  dataDir: string;
  brainDir: string;
  modelLimitsPath?: string;
  conversationApi?: ConversationApiClient;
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
  private readonly conversationApi: ConversationApiClient;
  private readonly readers = new Map<string, IncrementalTranscriptReader>();

  constructor(private readonly options: SessionManagerOptions) {
    this.stateStore = new StateStore(options.dataDir);
    this.conversationApi = options.conversationApi ?? new ConversationApiClient();
  }

  async setPreferences({
    customModelLimits,
    ...preferences
  }: PanePreferencesPatch & {
    customModelLimits?: Record<string, number>;
  }): Promise<ContextSnapshot> {
    if (customModelLimits !== undefined) {
      saveModelLimits(this.options.dataDir, customModelLimits, this.options.modelLimitsPath);
    }
    this.stateStore.update(preferences);
    return this.getSnapshot();
  }

  async renameConversation(
    conversationId: string,
    rawTitle: string,
  ): Promise<{ snapshot: ContextSnapshot; renamedVia: "api" | "alias" }> {
    const title = normalizeSessionAlias(rawTitle);
    if (
      title &&
      this.conversationApi.isConfigured() &&
      (await this.conversationApi.renameConversation(conversationId, title))
    ) {
      this.stateStore.setAlias(conversationId, null);
      return { snapshot: await this.getSnapshot({ forceRefresh: true }), renamedVia: "api" };
    }

    this.stateStore.setAlias(conversationId, title);
    return { snapshot: await this.getSnapshot(), renamedVia: "alias" };
  }

  async updateConversationAnnotations(
    conversationId: string,
    annotations: ConversationAnnotationPatch,
  ): Promise<{ snapshot: ContextSnapshot; updated: boolean }> {
    const updated =
      this.conversationApi.isConfigured() &&
      (await this.conversationApi.updateAnnotations(conversationId, annotations));
    return { snapshot: await this.getSnapshot({ forceRefresh: updated }), updated };
  }

  async getSnapshot(options: SnapshotOptions = {}): Promise<ContextSnapshot> {
    let conversations = this.conversationApi.isConfigured()
      ? await this.conversationApi.listConversations(options.forceRefresh)
      : null;
    let preferences = this.stateStore.load();
    const lockedId = preferences.lockedConversationId;
    if (conversations && lockedId && !conversations.has(lockedId)) {
      const locked = await this.conversationApi.getConversation(lockedId);
      if (locked) conversations = new Map(conversations).set(lockedId, locked);
      preferences = this.stateStore.load();
    }

    const { lockedConversationId, warnThresholdPct, dangerThresholdPct, sessionAliases } =
      preferences;
    const thresholds = { warnPct: warnThresholdPct, dangerPct: dangerThresholdPct };
    const customModelLimits = loadModelLimits(this.options.dataDir, this.options.modelLimitsPath);
    const warnings: string[] = [];
    const discovered = this.discoverSessions(
      options.forceRefresh,
      warnings,
      customModelLimits,
      thresholds,
      conversations,
      sessionAliases,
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
      touchedFiles: active?.transcript.touchedFiles ?? [],
      customModelLimits,
      builtinModelLimits: { ...DEFAULT_MODEL_LIMITS },
      conversationApiAvailable: conversations !== null,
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
    conversations: ReadonlyMap<string, ConversationApiMeta> | null,
    sessionAliases: Readonly<Record<string, string>>,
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
        const meta = conversations?.get(conversationId);
        const isSubagent =
          Boolean(meta?.parentConversationId) || (!state.hasUserInput && state.sawSystemMessage);
        const apiTitle = meta?.title || meta?.summary;
        const annotationTitle = apiTitle
          ? null
          : readLocalAnnotationTitle(this.options.brainDir, conversationId);
        const alias =
          !apiTitle && !annotationTitle && Object.hasOwn(sessionAliases, conversationId)
            ? sessionAliases[conversationId]
            : undefined;
        const { projectName, firstUserTitle } = state;
        const transcriptTitle =
          projectName && firstUserTitle
            ? `[${projectName}] ${firstUserTitle}`
            : (firstUserTitle ?? `${isSubagent ? "Subagent" : "Session"} ${shortId}`);
        const resolvedTitle = apiTitle || annotationTitle || alias || transcriptTitle;
        const titleSource = apiTitle
          ? "api"
          : annotationTitle
            ? "annotation"
            : alias
              ? "alias"
              : "transcript";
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
            title: resolvedTitle,
            titleSource,
            projectName,
            isSubagent,
            lastUpdatedAt,
            lastModel: latestTurn.model,
            lastTotalInputTokens: latestTurn.totalInputTokens,
            limitTokens,
            usagePct,
            alertLevel,
            turnCount: state.turns.length,
            hasCompaction: state.hasCompaction,
            pinned: meta?.pinned ?? false,
            starred: meta?.starred ?? false,
            archived: meta?.archived ?? false,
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
