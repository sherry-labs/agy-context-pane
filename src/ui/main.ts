import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import type { ContextSnapshot, LocaleMode, ThemeMode } from "../shared/types.js";
import { LOCALE_DICTIONARIES, type LocaleStrings, resolveLocale } from "./locales.js";
import { renderTrendSvg } from "./trend-svg.js";

const POLL_INTERVAL_MS = 3500;

const app = new App({ name: "agy-context-pane", version: "0.1.0" }, {});

let hostTheme: "light" | "dark" = "light";
let hostLocale: string | undefined;
let themeMode: ThemeMode = "auto";
let localeMode: LocaleMode = "auto";
let latestSnapshot: ContextSnapshot | null = null;
let bridgeConnected = false;
let pollInFlight = false;
let prefSeq = 0;

const el = {
  statusDot: document.getElementById("status-dot") as HTMLSpanElement,
  appTitle: document.getElementById("app-title") as HTMLSpanElement,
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
  trendChart: document.getElementById("trend-chart") as HTMLElement,
};

const themeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".theme-btn"));
const localeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".locale-btn"));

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
  el.totalInputLabel.textContent = s.totalInputLabel;
  el.cacheLabel.textContent = s.cacheReadLabel;
  el.deltaLabel.textContent = s.deltaLabel;
  el.trendTitle.textContent = s.trendTitle;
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

function renderSnapshot(snapshot: ContextSnapshot): void {
  latestSnapshot = snapshot;
  themeMode = snapshot.themeMode;
  localeMode = snapshot.localeMode ?? localeMode;
  applyEffectiveTheme();
  applyEffectiveLocale();

  const s = strings();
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

  el.trendMeta.textContent = `${snapshot.recentTurns.length} / ${session.turnCount} ${s.turnsUnit}`;
  el.trendChart.innerHTML = renderTrendSvg(snapshot.recentTurns);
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

async function updatePreferences(patch: {
  themeMode?: ThemeMode;
  localeMode?: LocaleMode;
  lockedConversationId?: string | null;
}): Promise<void> {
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
    }
  } catch {
    // Ignore if running outside host bridge.
  }
}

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

// Register MCP App handlers BEFORE connect() so no initial notification is missed.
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
    window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshSnapshot(false);
      }
    }, POLL_INTERVAL_MS);
  } catch {
    // Standalone preview outside MCP host.
  }
}

void bootstrap();
