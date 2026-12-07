import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import type {
  ContextSnapshot,
  LocaleMode,
  PollIntervalMs,
  ThemeMode,
  TurnFlag,
  TurnRecord,
} from "../shared/types.js";
import { LOCALE_DICTIONARIES, type LocaleStrings, resolveLocale } from "./locales.js";
import { renderTrendSvg } from "./trend-svg.js";

const app = new App({ name: "agy-context-pane", version: "1.0.0" }, {});

let hostTheme: "light" | "dark" = "light";
let hostLocale: string | undefined;
let themeMode: ThemeMode = "auto";
let localeMode: LocaleMode = "auto";
let pollIntervalMs: PollIntervalMs = 3000;
let pollTimerId: number | null = null;
let latestSnapshot: ContextSnapshot | null = null;
let bridgeConnected = false;
let pollInFlight = false;
let prefSeq = 0;
let timelineExpanded = false;
let inspectedTurnIndex: number | null = null;
let settingsOpen = false;
let feedbackTimerId: number | null = null;

const el = {
  statusDot: document.getElementById("status-dot") as HTMLSpanElement,
  appTitle: document.getElementById("app-title") as HTMLSpanElement,
  settingsBtn: document.getElementById("settings-btn") as HTMLButtonElement,
  settingsDrawer: document.getElementById("settings-drawer") as HTMLElement,
  settingsTitle: document.getElementById("settings-title") as HTMLElement,
  settingsFeedback: document.getElementById("settings-feedback") as HTMLElement,
  settingsThresholdsLabel: document.getElementById("settings-thresholds-label") as HTMLElement,
  settingsWarnLabel: document.getElementById("settings-warn-label") as HTMLElement,
  settingsDangerLabel: document.getElementById("settings-danger-label") as HTMLElement,
  warnPctInput: document.getElementById("warn-pct-input") as HTMLInputElement,
  dangerPctInput: document.getElementById("danger-pct-input") as HTMLInputElement,
  saveThresholdsBtn: document.getElementById("save-thresholds-btn") as HTMLButtonElement,
  settingsPollLabel: document.getElementById("settings-poll-label") as HTMLElement,
  settingsCustomLimitsLabel: document.getElementById("settings-custom-limits-label") as HTMLElement,
  customLimitsList: document.getElementById("custom-limits-list") as HTMLElement,
  limitModelInput: document.getElementById("limit-model-input") as HTMLInputElement,
  limitTokensInput: document.getElementById("limit-tokens-input") as HTMLInputElement,
  addLimitBtn: document.getElementById("add-limit-btn") as HTMLButtonElement,
  sessionSelect: document.getElementById("session-select") as HTMLSelectElement,
  modeBadge: document.getElementById("mode-badge") as HTMLSpanElement,
  lockBtn: document.getElementById("lock-btn") as HTMLButtonElement,
  refreshBtn: document.getElementById("refresh-btn") as HTMLButtonElement,
  warningBanner: document.getElementById("warning-banner") as HTMLElement,
  warningText: document.getElementById("warning-text") as HTMLSpanElement,
  warningUnlockBtn: document.getElementById("warning-unlock-btn") as HTMLButtonElement,
  emptyState: document.getElementById("empty-state") as HTMLElement,
  emptyTitle: document.getElementById("empty-title") as HTMLElement,
  emptyHint: document.getElementById("empty-hint") as HTMLElement,
  metricsView: document.getElementById("metrics-view") as HTMLElement,
  modelBadge: document.getElementById("model-badge") as HTMLSpanElement,
  turnMeta: document.getElementById("turn-meta") as HTMLSpanElement,
  totalInputLabel: document.getElementById("total-input-label") as HTMLSpanElement,
  usagePct: document.getElementById("usage-pct") as HTMLSpanElement,
  totalInputVal: document.getElementById("total-input-val") as HTMLSpanElement,
  limitVal: document.getElementById("limit-val") as HTMLSpanElement,
  progressWrap: document.getElementById("progress-wrap") as HTMLElement,
  progressFill: document.getElementById("progress-fill") as HTMLElement,
  unknownLimitNote: document.getElementById("unknown-limit-note") as HTMLElement,
  compactBanner: document.getElementById("compact-banner") as HTMLElement,
  cacheLabel: document.getElementById("cache-label") as HTMLElement,
  cachePctVal: document.getElementById("cache-pct-val") as HTMLElement,
  cacheSub: document.getElementById("cache-sub") as HTMLElement,
  deltaLabel: document.getElementById("delta-label") as HTMLElement,
  deltaTag: document.getElementById("delta-tag") as HTMLSpanElement,
  deltaVal: document.getElementById("delta-val") as HTMLElement,
  deltaSub: document.getElementById("delta-sub") as HTMLElement,
  trendTitle: document.getElementById("trend-title") as HTMLSpanElement,
  trendMeta: document.getElementById("trend-meta") as HTMLSpanElement,
  timelineToggleBtn: document.getElementById("timeline-toggle-btn") as HTMLButtonElement,
  trendChart: document.getElementById("trend-chart") as HTMLElement,
  trendInspector: document.getElementById("trend-inspector") as HTMLElement,
  timelineList: document.getElementById("timeline-list") as HTMLElement,
  ledgerCard: document.getElementById("ledger-card") as HTMLElement,
  ledgerTitle: document.getElementById("ledger-title") as HTMLElement,
  ledgerFacts: document.getElementById("ledger-facts") as HTMLElement,
  ledgerInLabel: document.getElementById("ledger-in-label") as HTMLElement,
  ledgerInVal: document.getElementById("ledger-in-val") as HTMLElement,
  ledgerCacheLabel: document.getElementById("ledger-cache-label") as HTMLElement,
  ledgerCacheVal: document.getElementById("ledger-cache-val") as HTMLElement,
  ledgerOutLabel: document.getElementById("ledger-out-label") as HTMLElement,
  ledgerOutVal: document.getElementById("ledger-out-val") as HTMLElement,
  ledgerAvgLabel: document.getElementById("ledger-avg-label") as HTMLElement,
  ledgerAvgVal: document.getElementById("ledger-avg-val") as HTMLElement,
  ledgerModelsWrap: document.getElementById("ledger-models-wrap") as HTMLElement,
  ledgerByModelLabel: document.getElementById("ledger-by-model-label") as HTMLElement,
  ledgerModels: document.getElementById("ledger-models") as HTMLElement,
};

const themeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".theme-btn"));
const localeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".locale-btn"));
const pollButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".poll-btn"));

function strings(): LocaleStrings {
  return LOCALE_DICTIONARIES[resolveLocale(localeMode, hostLocale)];
}

function fmtNum(n: number): string {
  return n.toLocaleString("en-US");
}

function fmtCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return fmtNum(n);
}

function fmtTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toTimeString().slice(0, 8);
}

function flagLabel(flag: TurnFlag, s: LocaleStrings): string {
  switch (flag) {
    case "spike":
      return s.flagSpike;
    case "compacted":
      return s.flagCompacted;
    case "model_switch":
      return s.flagModelSwitch;
    case "cache_drop":
      return s.flagCacheDrop;
    case "error":
      return s.flagError;
  }
}

function showSettingsFeedback(message: string, isError = false): void {
  el.settingsFeedback.textContent = message;
  el.settingsFeedback.classList.toggle("error", isError);
  el.settingsFeedback.classList.remove("hidden");
  if (feedbackTimerId !== null) window.clearTimeout(feedbackTimerId);
  feedbackTimerId = window.setTimeout(() => {
    el.settingsFeedback.classList.add("hidden");
  }, 2400);
}

function syncPollingTimer(): void {
  if (pollTimerId !== null) {
    window.clearInterval(pollTimerId);
    pollTimerId = null;
  }
  if (bridgeConnected && pollIntervalMs > 0) {
    pollTimerId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshSnapshot(false);
      }
    }, pollIntervalMs);
  }
}

function applyEffectiveTheme(): void {
  const root = document.documentElement;
  const effective = themeMode === "auto" ? hostTheme : themeMode;
  if (themeMode === "auto" || themeMode === hostTheme) {
    root.removeAttribute("data-theme-override");
  } else {
    root.setAttribute("data-theme-override", themeMode);
  }
  applyDocumentTheme(effective);
  for (const btn of themeButtons) {
    btn.classList.toggle("active", btn.dataset.theme === themeMode);
  }
}

function applyEffectiveLocale(): void {
  const resolved = resolveLocale(localeMode, hostLocale);
  document.documentElement.lang = resolved;
  const s = LOCALE_DICTIONARIES[resolved];
  el.appTitle.textContent = s.appTitle;
  el.settingsBtn.title = s.settingsBtnTitle;
  el.settingsTitle.textContent = s.settingsTitle;
  el.settingsThresholdsLabel.textContent = s.settingsThresholds;
  el.settingsWarnLabel.textContent = s.settingsWarnPct;
  el.settingsDangerLabel.textContent = s.settingsDangerPct;
  el.saveThresholdsBtn.textContent = s.settingsSaveBtn;
  el.settingsPollLabel.textContent = s.settingsPollLabel;
  el.settingsCustomLimitsLabel.textContent = s.settingsCustomLimits;
  el.limitModelInput.placeholder = s.settingsModelPlaceholder;
  el.limitTokensInput.placeholder = s.settingsLimitPlaceholder;
  el.addLimitBtn.textContent = s.settingsAddBtn;
  el.totalInputLabel.textContent = s.totalInputLabel;
  el.cacheLabel.textContent = s.cacheReadLabel;
  el.deltaLabel.textContent = s.deltaLabel;
  el.trendTitle.textContent = s.trendTitle;
  el.timelineToggleBtn.textContent = timelineExpanded ? s.timelineToggleHide : s.timelineToggleShow;
  el.ledgerTitle.textContent = s.ledgerTitle;
  el.ledgerInLabel.textContent = s.ledgerInputAdded;
  el.ledgerCacheLabel.textContent = s.ledgerCacheRead;
  el.ledgerOutLabel.textContent = s.ledgerOutputTotal;
  el.ledgerAvgLabel.textContent = s.ledgerAvgCache;
  el.ledgerByModelLabel.textContent = s.ledgerByModel;
  el.emptyTitle.textContent = s.emptyTitle;
  el.emptyHint.textContent = s.emptyHint;
  el.unknownLimitNote.textContent = s.unknownLimitNote;
  el.compactBanner.textContent = s.compactAdvice;
  el.warningUnlockBtn.textContent = s.unlockAction;
  el.refreshBtn.title = s.refreshAction;

  for (const btn of themeButtons) {
    if (btn.dataset.theme === "auto") btn.textContent = s.themeAuto;
    if (btn.dataset.theme === "dark") btn.textContent = s.themeDark;
    if (btn.dataset.theme === "light") btn.textContent = s.themeLight;
  }
  for (const btn of localeButtons) {
    if (btn.dataset.locale === "auto") btn.textContent = s.localeAuto;
    btn.classList.toggle("active", btn.dataset.locale === localeMode);
  }
  for (const btn of pollButtons) {
    if (btn.dataset.poll === "0") btn.textContent = s.settingsPollManual;
    btn.classList.toggle("active", Number(btn.dataset.poll) === pollIntervalMs);
  }
}

function handleHostContext(ctx: McpUiHostContext | undefined): void {
  if (!ctx) return;
  if (ctx.theme === "light" || ctx.theme === "dark") {
    hostTheme = ctx.theme;
  }
  if (typeof ctx.locale === "string" && ctx.locale) {
    hostLocale = ctx.locale;
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
  applyEffectiveTheme();
  applyEffectiveLocale();
  if (latestSnapshot) renderSnapshot(latestSnapshot);
}

function renderSessionSelector(snapshot: ContextSnapshot, s: LocaleStrings): void {
  const select = el.sessionSelect;
  select.replaceChildren();
  if (snapshot.sessions.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = s.noSessionsOption;
    select.append(opt);
    select.disabled = true;
    return;
  }
  select.disabled = false;
  for (const session of snapshot.sessions) {
    const opt = document.createElement("option");
    opt.value = session.conversationId;
    const prefix = session.isSubagent ? `${s.subagentTag} ` : "";
    opt.textContent = `${prefix}${session.title} (${session.shortId})`;
    select.append(opt);
  }
  const activeId = snapshot.activeSession?.conversationId ?? "";
  if (activeId) {
    select.value = activeId;
  }
}

function renderSettingsControls(snapshot: ContextSnapshot, s: LocaleStrings): void {
  if (document.activeElement !== el.warnPctInput) {
    el.warnPctInput.value = String(snapshot.warnThresholdPct);
  }
  if (document.activeElement !== el.dangerPctInput) {
    el.dangerPctInput.value = String(snapshot.dangerThresholdPct);
  }
  for (const btn of pollButtons) {
    btn.classList.toggle("active", Number(btn.dataset.poll) === snapshot.pollIntervalMs);
  }

  el.customLimitsList.replaceChildren();
  const entries = Object.entries(snapshot.customModelLimits).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "subtle-note";
    empty.textContent = s.settingsNoCustomLimits;
    el.customLimitsList.append(empty);
    return;
  }
  for (const [modelKey, limit] of entries) {
    const row = document.createElement("div");
    row.className = "limit-chip-row";

    const nameSpan = document.createElement("span");
    nameSpan.className = "limit-chip-model";
    nameSpan.textContent = modelKey;
    nameSpan.title = modelKey;

    const right = document.createElement("span");
    right.className = "limit-chip-right";
    right.append(document.createTextNode(fmtNum(limit)));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "limit-del-btn";
    delBtn.textContent = "×";
    delBtn.title = `Remove ${modelKey}`;
    delBtn.addEventListener("click", () => {
      const next = { ...snapshot.customModelLimits };
      delete next[modelKey];
      void updatePreferences({ customModelLimits: next }, true);
    });
    right.append(delBtn);

    row.append(nameSpan, right);
    el.customLimitsList.append(row);
  }
}

function renderTrendInspector(turns: readonly TurnRecord[], s: LocaleStrings): void {
  if (turns.length === 0) {
    el.trendInspector.textContent = "";
    return;
  }
  if (inspectedTurnIndex === null || inspectedTurnIndex >= turns.length) {
    el.trendInspector.textContent = s.timelineHoverHint;
    return;
  }
  const turn = turns[inspectedTurnIndex];
  if (!turn) return;
  const deltaStr =
    turn.deltaTokens === null
      ? s.deltaInitial
      : `${turn.deltaTokens > 0 ? "+" : ""}${fmtCompact(turn.deltaTokens)}`;
  const toolsStr =
    turn.toolCalls.length > 0
      ? ` · ${turn.toolCalls.map((t) => (t.count > 1 ? `${t.name}×${t.count}` : t.name)).join(", ")}`
      : "";
  const timeStr = fmtTime(turn.createdAt);
  el.trendInspector.textContent = `#${turn.stepIndex}${timeStr ? ` ${timeStr}` : ""} · ${fmtCompact(turn.totalInputTokens)} (${deltaStr}) · ${turn.cacheRatioPct.toFixed(0)}%${toolsStr}`;
}

function renderTimeline(turns: readonly TurnRecord[], s: LocaleStrings): void {
  el.timelineToggleBtn.textContent = timelineExpanded ? s.timelineToggleHide : s.timelineToggleShow;
  el.timelineList.classList.toggle("hidden", !timelineExpanded);
  if (!timelineExpanded) return;

  el.timelineList.replaceChildren();
  for (let idx = turns.length - 1; idx >= 0; idx -= 1) {
    const turn = turns[idx];
    if (!turn) continue;
    const item = document.createElement("div");
    item.className = `tl-item${inspectedTurnIndex === idx ? " active" : ""}`;
    item.dataset.turnIdx = String(idx);
    item.addEventListener("click", () => {
      inspectedTurnIndex = idx;
      renderTrendAndTimeline(turns, s);
    });

    const topRow = document.createElement("div");
    topRow.className = "tl-row";
    const stepSpan = document.createElement("span");
    stepSpan.className = "tl-step";
    const timeStr = fmtTime(turn.createdAt);
    stepSpan.textContent = `#${turn.stepIndex}${timeStr ? ` · ${timeStr}` : ""}`;
    const modelSpan = document.createElement("span");
    modelSpan.className = "tl-model";
    modelSpan.textContent = turn.model;
    modelSpan.title = turn.model;
    topRow.append(stepSpan, modelSpan);

    const midRow = document.createElement("div");
    midRow.className = "tl-row";
    const metrics = document.createElement("span");
    metrics.className = "tl-metrics";
    const totalEl = document.createElement("strong");
    totalEl.textContent = fmtNum(turn.totalInputTokens);
    const deltaEl = document.createElement("span");
    if (turn.deltaTokens === null) {
      deltaEl.className = "tl-delta-pos";
      deltaEl.textContent = s.deltaInitial;
    } else {
      deltaEl.className = turn.deltaTokens < 0 ? "tl-delta-neg" : "tl-delta-pos";
      deltaEl.textContent = `${turn.deltaTokens > 0 ? "+" : ""}${fmtNum(turn.deltaTokens)}`;
    }
    metrics.append(totalEl, deltaEl);

    const cacheSpan = document.createElement("span");
    cacheSpan.className = "tl-model";
    cacheSpan.textContent = `${turn.cacheRatioPct.toFixed(1)}%`;
    midRow.append(metrics, cacheSpan);

    item.append(topRow, midRow);

    if (turn.flags.length > 0) {
      const flagsRow = document.createElement("div");
      flagsRow.className = "tl-flags";
      for (const flag of turn.flags) {
        const pill = document.createElement("span");
        pill.className = `flag-pill ${flag}`;
        pill.textContent = flagLabel(flag, s);
        if (flag === "error" && turn.errorMessage) pill.title = turn.errorMessage;
        flagsRow.append(pill);
      }
      item.append(flagsRow);
    }

    if (turn.toolCalls.length > 0) {
      const toolsRow = document.createElement("div");
      toolsRow.className = "tl-tools";
      for (const tc of turn.toolCalls) {
        const chip = document.createElement("span");
        chip.className = "tool-chip";
        chip.textContent = tc.count > 1 ? `${tc.name} ×${tc.count}` : tc.name;
        toolsRow.append(chip);
      }
      item.append(toolsRow);
    }

    el.timelineList.append(item);
  }
}

function renderTrendAndTimeline(turns: readonly TurnRecord[], s: LocaleStrings): void {
  el.trendChart.innerHTML = renderTrendSvg(turns, inspectedTurnIndex);
  renderTrendInspector(turns, s);
  renderTimeline(turns, s);
}

function renderLedger(snapshot: ContextSnapshot, s: LocaleStrings): void {
  const ledger = snapshot.ledger;
  if (!ledger || ledger.turnCount === 0) {
    el.ledgerCard.classList.add("hidden");
    return;
  }
  el.ledgerCard.classList.remove("hidden");
  el.ledgerInVal.textContent = fmtCompact(ledger.totalInputAdded);
  el.ledgerInVal.title = fmtNum(ledger.totalInputAdded);
  el.ledgerCacheVal.textContent = fmtCompact(ledger.totalCacheRead);
  el.ledgerCacheVal.title = fmtNum(ledger.totalCacheRead);
  el.ledgerOutVal.textContent = fmtCompact(ledger.totalOutputTokens);
  el.ledgerOutVal.title = fmtNum(ledger.totalOutputTokens);
  el.ledgerAvgVal.textContent = `${ledger.avgCacheRatioPct.toFixed(1)}%`;

  el.ledgerFacts.textContent = `${s.ledgerToolCalls} ${ledger.totalToolCalls} · ${s.ledgerErrors} ${ledger.errorStepCount} · ${s.ledgerCompactions} ${ledger.compactionCount}`;

  if (ledger.byModel.length > 0) {
    el.ledgerModelsWrap.classList.remove("hidden");
    el.ledgerModels.replaceChildren();
    for (const entry of ledger.byModel) {
      const row = document.createElement("div");
      row.className = "model-row";
      const name = document.createElement("span");
      name.className = "model-row-name";
      name.textContent = entry.model;
      name.title = entry.model;
      const stats = document.createElement("span");
      stats.className = "model-row-stats";
      stats.textContent = `${entry.turnCount}${s.turnsUnit} · ${fmtCompact(entry.totalOutputTokens)} ${s.outputShort} · ${entry.avgCacheRatioPct.toFixed(0)}%`;
      row.append(name, stats);
      el.ledgerModels.append(row);
    }
  } else {
    el.ledgerModelsWrap.classList.add("hidden");
  }
}

function renderSnapshot(snapshot: ContextSnapshot): void {
  const prevPoll = pollIntervalMs;
  latestSnapshot = snapshot;
  themeMode = snapshot.themeMode;
  localeMode = snapshot.localeMode ?? localeMode;
  pollIntervalMs = snapshot.pollIntervalMs ?? 3000;
  if (prevPoll !== pollIntervalMs) syncPollingTimer();

  applyEffectiveTheme();
  applyEffectiveLocale();

  const s = strings();
  renderSettingsControls(snapshot, s);

  const isLocked = snapshot.selectionMode === "locked";
  el.modeBadge.textContent = isLocked ? s.modeLocked : s.modeLatest;
  el.modeBadge.classList.toggle("locked", isLocked);
  el.modeBadge.classList.toggle("latest", !isLocked);
  el.lockBtn.textContent = isLocked ? s.unlockAction : s.lockAction;
  el.lockBtn.disabled = !isLocked && !snapshot.activeSession;

  renderSessionSelector(snapshot, s);

  const lockedMissing = isLocked && !snapshot.activeSession;
  if (snapshot.warnings.length > 0 || lockedMissing) {
    el.warningText.textContent = lockedMissing ? s.lockedMissingHint : (snapshot.warnings[0] ?? "");
    el.warningUnlockBtn.classList.toggle("hidden", !lockedMissing);
    el.warningBanner.classList.remove("hidden");
  } else {
    el.warningBanner.classList.add("hidden");
  }

  const turn = snapshot.latestTurn;
  const session = snapshot.activeSession;
  if (!turn || !session) {
    el.statusDot.className = "brand-dot unknown";
    el.metricsView.classList.add("hidden");
    el.emptyState.classList.remove("hidden");
    return;
  }

  el.emptyState.classList.add("hidden");
  el.metricsView.classList.remove("hidden");

  const limit = snapshot.modelLimit;
  const level = limit?.alertLevel ?? "unknown";
  el.statusDot.className = `brand-dot ${level}`;

  el.modelBadge.textContent = turn.model;
  el.modelBadge.title = turn.model;
  const timeStr = fmtTime(turn.createdAt);
  const errSuffix = turn.status !== "DONE" ? ` · ${s.errorTurnTag}` : "";
  el.turnMeta.textContent = `${s.stepPrefix} #${turn.stepIndex}${timeStr ? ` · ${timeStr}` : ""}${errSuffix}`;

  el.totalInputVal.textContent = fmtNum(turn.totalInputTokens);
  if (limit && limit.limitTokens !== null && limit.usagePct !== null) {
    el.limitVal.textContent = `/ ${fmtNum(limit.limitTokens)}`;
    el.limitVal.classList.remove("hidden");
    el.usagePct.textContent = `${limit.usagePct.toFixed(1)}%`;
    el.usagePct.className = `usage-pct ${level}`;
    el.usagePct.classList.remove("hidden");
    const clamped = Math.min(100, Math.max(0, limit.usagePct));
    el.progressFill.style.width = `${clamped}%`;
    el.progressFill.className = `progress-fill ${level}`;
    el.progressWrap.classList.remove("hidden");
    el.unknownLimitNote.classList.add("hidden");
    el.compactBanner.classList.toggle("hidden", level !== "danger");
  } else {
    el.limitVal.classList.add("hidden");
    el.usagePct.classList.add("hidden");
    el.progressWrap.classList.add("hidden");
    el.unknownLimitNote.classList.remove("hidden");
    el.compactBanner.classList.add("hidden");
  }

  el.cachePctVal.textContent = `${turn.cacheRatioPct.toFixed(1)}%`;
  el.cacheSub.textContent = `${fmtCompact(turn.cacheReadTokens)} · +${fmtCompact(turn.inputTokens)} ${s.uncachedShort}`;
  el.cacheSub.title = `${fmtNum(turn.cacheReadTokens)} cache · +${fmtNum(turn.inputTokens)} ${s.uncachedShort} · ${fmtNum(turn.outputTokens)} ${s.outputShort}`;

  el.deltaTag.className = "delta-tag hidden";
  if (turn.deltaKind === "initial" || turn.deltaTokens === null) {
    el.deltaVal.textContent = s.deltaInitial;
    el.deltaVal.className = "stat-value";
    el.deltaSub.textContent = `${session.turnCount} ${s.turnsUnit}`;
  } else {
    const sign = turn.deltaTokens > 0 ? "+" : "";
    el.deltaVal.textContent = `${sign}${fmtNum(turn.deltaTokens)}`;
    el.deltaVal.className = `stat-value ${turn.deltaTokens < 0 ? "neg" : "pos"}`;
    if (turn.deltaKind === "compacted") {
      el.deltaTag.textContent = s.deltaCompacted;
      el.deltaTag.className = "delta-tag compact";
      el.deltaSub.textContent = `${fmtCompact(turn.totalInputTokens)} now`;
    } else if (turn.deltaKind === "model_switch") {
      el.deltaTag.textContent = s.deltaModelSwitch;
      el.deltaTag.className = "delta-tag switch";
      el.deltaSub.textContent = turn.previousModel ? `← ${turn.previousModel}` : s.deltaModelSwitch;
    } else {
      el.deltaSub.textContent = `${session.turnCount} ${s.turnsUnit}`;
    }
  }

  if (inspectedTurnIndex !== null && inspectedTurnIndex >= snapshot.recentTurns.length) {
    inspectedTurnIndex = null;
  }
  el.trendMeta.textContent = `${snapshot.recentTurns.length} / ${session.turnCount} ${s.turnsUnit}`;
  renderTrendAndTimeline(snapshot.recentTurns, s);
  renderLedger(snapshot, s);
}

async function refreshSnapshot(forceRefresh = false): Promise<void> {
  if (!bridgeConnected || pollInFlight) return;
  const startedSeq = prefSeq;
  pollInFlight = true;
  el.refreshBtn.classList.add("busy");
  try {
    const res = await app.callServerTool({
      name: "get_context_snapshot",
      arguments: { forceRefresh },
    });
    const snapshot = res.structuredContent as ContextSnapshot | undefined;
    if (snapshot && startedSeq === prefSeq) {
      renderSnapshot(snapshot);
    }
  } catch {
    // Ignore transient poll errors when pane is closing or reloading.
  } finally {
    pollInFlight = false;
    el.refreshBtn.classList.remove("busy");
  }
}

async function updatePreferences(
  patch: {
    themeMode?: ThemeMode;
    localeMode?: LocaleMode;
    lockedConversationId?: string | null;
    warnThresholdPct?: number;
    dangerThresholdPct?: number;
    pollIntervalMs?: PollIntervalMs;
    customModelLimits?: Record<string, number>;
  },
  showSaved = false,
): Promise<void> {
  if (!bridgeConnected) return;
  const seq = ++prefSeq;
  try {
    const res = await app.callServerTool({
      name: "set_pane_preferences",
      arguments: patch,
    });
    const snapshot = res.structuredContent as ContextSnapshot | undefined;
    if (snapshot && seq === prefSeq) {
      renderSnapshot(snapshot);
      if (showSaved) showSettingsFeedback(strings().settingsSavedToast);
    }
  } catch {
    // Ignore if running outside host bridge.
  }
}

el.settingsBtn.addEventListener("click", () => {
  settingsOpen = !settingsOpen;
  el.settingsDrawer.classList.toggle("hidden", !settingsOpen);
  el.settingsBtn.classList.toggle("active", settingsOpen);
  el.settingsBtn.setAttribute("aria-expanded", String(settingsOpen));
});

el.saveThresholdsBtn.addEventListener("click", () => {
  const warn = Math.round(Number(el.warnPctInput.value));
  const danger = Math.round(Number(el.dangerPctInput.value));
  if (
    !Number.isFinite(warn) ||
    !Number.isFinite(danger) ||
    warn < 10 ||
    danger > 99 ||
    warn >= danger
  ) {
    showSettingsFeedback(strings().settingsInvalidThresholds, true);
    return;
  }
  void updatePreferences({ warnThresholdPct: warn, dangerThresholdPct: danger }, true);
});

for (const btn of pollButtons) {
  btn.addEventListener("click", () => {
    const ms = Number(btn.dataset.poll) as PollIntervalMs;
    pollIntervalMs = ms;
    syncPollingTimer();
    applyEffectiveLocale();
    void updatePreferences({ pollIntervalMs: ms }, true);
  });
}

el.addLimitBtn.addEventListener("click", () => {
  const modelKey = el.limitModelInput.value.trim();
  const limit = Math.round(Number(el.limitTokensInput.value));
  if (!modelKey || !Number.isFinite(limit) || limit <= 0) return;
  const current = latestSnapshot?.customModelLimits ?? {};
  const next = { ...current, [modelKey]: limit };
  el.limitModelInput.value = "";
  el.limitTokensInput.value = "";
  void updatePreferences({ customModelLimits: next }, true);
});

el.timelineToggleBtn.addEventListener("click", () => {
  timelineExpanded = !timelineExpanded;
  if (latestSnapshot) {
    renderTrendAndTimeline(latestSnapshot.recentTurns, strings());
  }
});

el.trendChart.addEventListener("mouseover", (event) => {
  const target = event.target as Element | null;
  const idxAttr = target?.getAttribute("data-turn-idx");
  if (idxAttr === null || idxAttr === undefined || !latestSnapshot) return;
  const idx = Number(idxAttr);
  if (Number.isInteger(idx) && idx !== inspectedTurnIndex) {
    inspectedTurnIndex = idx;
    renderTrendInspector(latestSnapshot.recentTurns, strings());
  }
});

el.trendChart.addEventListener("click", (event) => {
  const target = event.target as Element | null;
  const idxAttr = target?.getAttribute("data-turn-idx");
  if (idxAttr === null || idxAttr === undefined || !latestSnapshot) return;
  const idx = Number(idxAttr);
  if (!Number.isInteger(idx)) return;
  inspectedTurnIndex = idx;
  timelineExpanded = true;
  renderTrendAndTimeline(latestSnapshot.recentTurns, strings());
});

for (const btn of themeButtons) {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.theme as ThemeMode | undefined;
    if (!mode) return;
    themeMode = mode;
    applyEffectiveTheme();
    void updatePreferences({ themeMode: mode });
  });
}

for (const btn of localeButtons) {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.locale as LocaleMode | undefined;
    if (!mode) return;
    localeMode = mode;
    applyEffectiveLocale();
    if (latestSnapshot) renderSnapshot({ ...latestSnapshot, localeMode: mode });
    void updatePreferences({ localeMode: mode });
  });
}

el.sessionSelect.addEventListener("change", () => {
  const chosenId = el.sessionSelect.value;
  if (!chosenId) return;
  void updatePreferences({ lockedConversationId: chosenId });
});

el.lockBtn.addEventListener("click", () => {
  if (!latestSnapshot) return;
  if (latestSnapshot.selectionMode === "locked") {
    void updatePreferences({ lockedConversationId: null });
  } else if (latestSnapshot.activeSession) {
    void updatePreferences({ lockedConversationId: latestSnapshot.activeSession.conversationId });
  }
});

el.warningUnlockBtn.addEventListener("click", () => {
  void updatePreferences({ lockedConversationId: null });
});

el.refreshBtn.addEventListener("click", () => {
  void refreshSnapshot(true);
});

app.ontoolresult = (result) => {
  const snapshot = result.structuredContent as ContextSnapshot | undefined;
  if (snapshot) renderSnapshot(snapshot);
};

app.onhostcontextchanged = (ctx) => {
  handleHostContext(ctx);
};

async function bootstrap(): Promise<void> {
  applyEffectiveTheme();
  applyEffectiveLocale();
  try {
    await app.connect();
    bridgeConnected = true;
    handleHostContext(app.getHostContext());
    if (!latestSnapshot) {
      await refreshSnapshot(false);
    }
    syncPollingTimer();
  } catch {
    // Standalone preview outside MCP host.
  }
}

void bootstrap();
