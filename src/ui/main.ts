import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostCapabilities,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import {
  buildHandoffSummaryRequest,
  buildLeanModeContextText,
  buildNewChatHandoffPrompt,
  formatMarkdownReport,
  toFileUri,
} from "../shared/report.js";
import type {
  ContextSnapshot,
  CustomActionTrigger,
  CustomQuickAction,
  LocaleMode,
  PollIntervalMs,
  PromptTemplates,
  ThemeMode,
  TouchedFileEntry,
  TurnFlag,
  TurnRecord,
} from "../shared/types.js";
import { LOCALE_DICTIONARIES, type LocaleStrings, resolveLocale } from "./locales.js";
import { renderTrendSvg } from "./trend-svg.js";

const TOGGLE_AUX_PANE_RESULT = z.object({ isError: z.boolean().optional() }).passthrough();

const app = new App({ name: "agy-context-pane", version: "1.0.0" }, {});

let hostTheme: "light" | "dark" = "light";
let hostLocale: string | undefined;
let hostCaps: McpUiHostCapabilities | undefined;
let themeMode: ThemeMode = "auto";
let localeMode: LocaleMode = "auto";
let pollIntervalMs: PollIntervalMs = 3000;
let pollTimerId: number | null = null;
let latestSnapshot: ContextSnapshot | null = null;
let bridgeConnected = false;
let pollInFlight = false;
let prefSeq = 0;
let timelineExpanded = false;
let filesExpanded = false;
let ledgerExpanded = false;
let inspectedTurnIndex: number | null = null;
let settingsOpen = false;
let renameOpen = false;
let rescueExpanded = true;
let leanModeAttached = false;
let viewMode: "detail" | "overview" = "detail";
let showOverviewSubagents = false;
let showOverviewArchived = false;
let feedbackTimerId: number | null = null;
let toastTimerId: number | null = null;

const el = {
  statusDot: document.getElementById("status-dot") as HTMLSpanElement,
  appTitle: document.getElementById("app-title") as HTMLSpanElement,
  backOverviewBtn: document.getElementById("back-overview-btn") as HTMLButtonElement,
  toastBar: document.getElementById("toast-bar") as HTMLElement,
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
  settingsTemplatesTitle: document.getElementById("settings-templates-title") as HTMLElement,
  settingsHandoffLabel: document.getElementById("settings-handoff-label") as HTMLElement,
  settingsLeanLabel: document.getElementById("settings-lean-label") as HTMLElement,
  tplHandoffInput: document.getElementById("tpl-handoff-input") as HTMLTextAreaElement,
  tplLeanInput: document.getElementById("tpl-lean-input") as HTMLTextAreaElement,
  slot1Title: document.getElementById("slot-1-title") as HTMLElement,
  slot1Trigger: document.getElementById("slot-1-trigger") as HTMLSelectElement,
  slot1Label: document.getElementById("slot-1-label") as HTMLInputElement,
  slot1Prompt: document.getElementById("slot-1-prompt") as HTMLTextAreaElement,
  slot2Title: document.getElementById("slot-2-title") as HTMLElement,
  slot2Trigger: document.getElementById("slot-2-trigger") as HTMLSelectElement,
  slot2Label: document.getElementById("slot-2-label") as HTMLInputElement,
  slot2Prompt: document.getElementById("slot-2-prompt") as HTMLTextAreaElement,
  saveTemplatesBtn: document.getElementById("save-templates-btn") as HTMLButtonElement,
  resetTemplatesBtn: document.getElementById("reset-templates-btn") as HTMLButtonElement,
  overviewView: document.getElementById("overview-view") as HTMLElement,
  overviewTitle: document.getElementById("overview-title") as HTMLElement,
  overviewArchivedWrap: document.getElementById("overview-archived-wrap") as HTMLElement,
  overviewArchivedToggle: document.getElementById("overview-archived-toggle") as HTMLInputElement,
  overviewArchivedLabel: document.getElementById("overview-archived-label") as HTMLElement,
  overviewSubagentToggle: document.getElementById("overview-subagent-toggle") as HTMLInputElement,
  overviewSubagentLabel: document.getElementById("overview-subagent-label") as HTMLElement,
  overviewRefreshBtn: document.getElementById("overview-refresh-btn") as HTMLButtonElement,
  overviewGrid: document.getElementById("overview-grid") as HTMLElement,
  overviewEmpty: document.getElementById("overview-empty") as HTMLElement,
  overviewEmptyText: document.getElementById("overview-empty-text") as HTMLElement,
  detailView: document.getElementById("detail-view") as HTMLElement,
  sessionSelect: document.getElementById("session-select") as HTMLSelectElement,
  renameBtn: document.getElementById("rename-btn") as HTMLButtonElement,
  renameRow: document.getElementById("rename-row") as HTMLElement,
  renameInput: document.getElementById("rename-input") as HTMLInputElement,
  renameSaveBtn: document.getElementById("rename-save-btn") as HTMLButtonElement,
  renameCancelBtn: document.getElementById("rename-cancel-btn") as HTMLButtonElement,
  modeBadge: document.getElementById("mode-badge") as HTMLSpanElement,
  overviewBtn: document.getElementById("overview-btn") as HTMLButtonElement,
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
  rescueCard: document.getElementById("rescue-card") as HTMLElement,
  rescueTitle: document.getElementById("rescue-title") as HTMLElement,
  rescueToggleBtn: document.getElementById("rescue-toggle-btn") as HTMLButtonElement,
  rescueActions: document.getElementById("rescue-actions") as HTMLElement,
  actHandoff: document.getElementById("act-handoff") as HTMLButtonElement,
  actNewChat: document.getElementById("act-new-chat") as HTMLButtonElement,
  actLean: document.getElementById("act-lean") as HTMLButtonElement,
  actCompact: document.getElementById("act-compact") as HTMLButtonElement,
  actOpenLog: document.getElementById("act-open-log") as HTMLButtonElement,
  actCopyReport: document.getElementById("act-copy-report") as HTMLButtonElement,
  customActionsMount: document.getElementById("custom-actions-mount") as HTMLElement,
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
  filesCard: document.getElementById("files-card") as HTMLElement,
  filesTitle: document.getElementById("files-title") as HTMLElement,
  filesCount: document.getElementById("files-count") as HTMLElement,
  filesToggleBtn: document.getElementById("files-toggle-btn") as HTMLButtonElement,
  filesList: document.getElementById("files-list") as HTMLElement,
  ledgerCard: document.getElementById("ledger-card") as HTMLElement,
  ledgerTitle: document.getElementById("ledger-title") as HTMLElement,
  ledgerSummary: document.getElementById("ledger-summary") as HTMLElement,
  ledgerToggleBtn: document.getElementById("ledger-toggle-btn") as HTMLButtonElement,
  ledgerBody: document.getElementById("ledger-body") as HTMLElement,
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

function currentLocale(): "en" | "zh-CN" {
  return resolveLocale(localeMode, hostLocale);
}

function strings(): LocaleStrings {
  return LOCALE_DICTIONARIES[currentLocale()];
}

function hasMessageCap(): boolean {
  return Boolean(hostCaps?.message);
}

function hasContextCap(): boolean {
  return Boolean(hostCaps?.updateModelContext);
}

function isGlobalSurface(): boolean {
  return bridgeConnected && !hasMessageCap() && !hasContextCap();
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

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when iframe Permissions-Policy blocks async Clipboard API.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

async function openFileInPaneOrCopy(
  filePath: string,
  openedMsg: string,
  copiedMsg: string,
): Promise<void> {
  if (bridgeConnected && !isGlobalSurface()) {
    try {
      const req = {
        method: "com.google.antigravity/toggle-aux-pane",
        params: { tabType: "fileView", uri: toFileUri(filePath) },
      } as unknown as Parameters<App["request"]>[0];
      const res = await app.request(req, TOGGLE_AUX_PANE_RESULT);
      if (!res.isError) {
        showToast(openedMsg);
        return;
      }
    } catch {
      // Fallback to copying path when toggle-aux-pane is unsupported (-32601).
    }
  }
  const ok = await copyToClipboard(filePath);
  showToast(ok ? copiedMsg : strings().toastActionFailed, !ok);
}

function showToast(message: string, isError = false): void {
  el.toastBar.textContent = message;
  el.toastBar.classList.toggle("error", isError);
  el.toastBar.classList.remove("hidden");
  if (toastTimerId !== null) window.clearTimeout(toastTimerId);
  toastTimerId = window.setTimeout(() => {
    el.toastBar.classList.add("hidden");
  }, 3200);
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

function applyTriggerOptionLabels(select: HTMLSelectElement, s: LocaleStrings): void {
  for (const opt of Array.from(select.options)) {
    if (opt.value === "sendMessage") opt.textContent = s.settingsTriggerMessage;
    if (opt.value === "updateModelContext") opt.textContent = s.settingsTriggerContext;
  }
}

function applyEffectiveLocale(): void {
  const resolved = currentLocale();
  document.documentElement.lang = resolved;
  const s = LOCALE_DICTIONARIES[resolved];
  el.appTitle.textContent = s.appTitle;
  el.backOverviewBtn.textContent = s.backToOverview;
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
  el.settingsTemplatesTitle.textContent = s.settingsTemplatesTitle;
  el.settingsHandoffLabel.textContent = s.settingsHandoffLabel;
  el.settingsLeanLabel.textContent = s.settingsLeanLabel;
  el.tplHandoffInput.placeholder = buildHandoffSummaryRequest(resolved);
  el.tplLeanInput.placeholder = latestSnapshot
    ? buildLeanModeContextText(latestSnapshot, resolved)
    : s.settingsLeanLabel;
  el.slot1Title.textContent = `${s.settingsSlotTitle} 1`;
  el.slot2Title.textContent = `${s.settingsSlotTitle} 2`;
  el.slot1Label.placeholder = s.settingsSlotLabelPlaceholder;
  el.slot2Label.placeholder = s.settingsSlotLabelPlaceholder;
  el.slot1Prompt.placeholder = s.settingsSlotPromptPlaceholder;
  el.slot2Prompt.placeholder = s.settingsSlotPromptPlaceholder;
  applyTriggerOptionLabels(el.slot1Trigger, s);
  applyTriggerOptionLabels(el.slot2Trigger, s);
  el.saveTemplatesBtn.textContent = s.settingsSaveBtn;
  el.resetTemplatesBtn.textContent = s.settingsResetTemplates;
  el.overviewTitle.textContent = s.overviewTitle;
  el.overviewArchivedLabel.textContent = s.overviewShowArchived;
  el.overviewSubagentLabel.textContent = s.overviewShowSubagents;
  el.overviewEmptyText.textContent = s.overviewEmpty;
  el.overviewBtn.textContent = s.overviewBtn;
  el.renameBtn.title = s.renameBtnTitle;
  el.renameSaveBtn.textContent = s.renameSave;
  el.renameCancelBtn.textContent = s.renameCancel;
  el.totalInputLabel.textContent = s.totalInputLabel;
  el.cacheLabel.textContent = s.cacheReadLabel;
  el.deltaLabel.textContent = s.deltaLabel;
  el.rescueTitle.textContent = s.rescueTitle;
  el.actHandoff.textContent = s.rescueHandoff;
  el.actNewChat.textContent = s.rescueNewChat;
  el.actLean.textContent = leanModeAttached ? s.rescueLeanOff : s.rescueLeanOn;
  el.actCompact.textContent = s.rescueCompact;
  el.actOpenLog.textContent = s.rescueOpenLog;
  el.actCopyReport.textContent = s.rescueCopyReport;
  el.trendTitle.textContent = s.trendTitle;
  el.timelineToggleBtn.textContent = timelineExpanded ? s.timelineToggleHide : s.timelineToggleShow;
  el.filesTitle.textContent = s.filesTitle;
  el.filesToggleBtn.textContent = filesExpanded ? s.filesToggleHide : s.filesToggleShow;
  el.ledgerTitle.textContent = s.ledgerTitle;
  el.ledgerToggleBtn.textContent = ledgerExpanded ? s.ledgerToggleHide : s.ledgerToggleShow;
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
  el.overviewRefreshBtn.title = s.refreshAction;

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

function renderViewChrome(): void {
  const inOverview = viewMode === "overview";
  el.overviewView.classList.toggle("hidden", !inOverview);
  el.detailView.classList.toggle("hidden", inOverview);
  el.backOverviewBtn.classList.toggle("hidden", inOverview || !isGlobalSurface());
}

async function toggleAnnotation(
  conversationId: string,
  patch: { pinned?: boolean; starred?: boolean; archived?: boolean },
  successToast: string,
): Promise<void> {
  if (!bridgeConnected) return;
  const seq = ++prefSeq;
  try {
    const res = await app.callServerTool({
      name: "update_conversation_annotations",
      arguments: { conversationId, ...patch },
    });
    const payload = res.structuredContent as (ContextSnapshot & { updated?: boolean }) | undefined;
    if (payload && seq === prefSeq) {
      renderSnapshot(payload);
      showToast(payload.updated ? successToast : strings().toastActionFailed, !payload.updated);
    }
  } catch {
    showToast(strings().toastActionFailed, true);
  }
}

function renderOverview(snapshot: ContextSnapshot, s: LocaleStrings): void {
  const apiReady = snapshot.conversationApiAvailable;
  el.overviewArchivedWrap.classList.toggle("hidden", !apiReady);

  const list = snapshot.sessions
    .filter(
      (item) =>
        (showOverviewSubagents || !item.isSubagent) && (showOverviewArchived || !item.archived),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  el.overviewGrid.replaceChildren();
  el.overviewEmpty.classList.toggle("hidden", list.length > 0);
  if (list.length === 0) return;

  for (const item of list) {
    const card = document.createElement("div");
    card.className = `ov-card${item.archived ? " archived" : ""}`;
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    const openDetail = () => {
      viewMode = "detail";
      renderViewChrome();
      void updatePreferences({ lockedConversationId: item.conversationId });
    };
    card.addEventListener("click", openDetail);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openDetail();
      }
    });

    const top = document.createElement("div");
    top.className = "ov-card-top";
    const titleWrap = document.createElement("span");
    titleWrap.className = "ov-title";
    titleWrap.textContent = `${item.isSubagent ? `${s.subagentTag} ` : ""}${item.title}`;
    titleWrap.title = item.title;
    top.append(titleWrap);

    if (apiReady) {
      const actions = document.createElement("div");
      actions.className = "ov-card-actions";

      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.className = `ov-act-btn${item.pinned ? " on" : ""}`;
      pinBtn.dataset.ovAct = "pin";
      pinBtn.textContent = "📌";
      pinBtn.title = s.overviewPinTitle;
      pinBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        void toggleAnnotation(
          item.conversationId,
          { pinned: !item.pinned },
          item.pinned ? s.toastUnpinned : s.toastPinned,
        );
      });

      const starBtn = document.createElement("button");
      starBtn.type = "button";
      starBtn.className = `ov-act-btn${item.starred ? " on" : ""}`;
      starBtn.dataset.ovAct = "star";
      starBtn.textContent = item.starred ? "★" : "☆";
      starBtn.title = s.overviewStarTitle;
      starBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        void toggleAnnotation(
          item.conversationId,
          { starred: !item.starred },
          item.starred ? s.toastUnstarred : s.toastStarred,
        );
      });

      const archBtn = document.createElement("button");
      archBtn.type = "button";
      archBtn.className = `ov-act-btn${item.archived ? " on" : ""}`;
      archBtn.dataset.ovAct = "archive";
      archBtn.textContent = "🗄";
      archBtn.title = item.archived ? s.overviewUnarchiveTitle : s.overviewArchiveTitle;
      archBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        void toggleAnnotation(
          item.conversationId,
          { archived: !item.archived },
          item.archived ? s.toastUnarchived : s.toastArchived,
        );
      });

      actions.append(pinBtn, starBtn, archBtn);
      top.append(actions);
    }

    const dot = document.createElement("span");
    dot.className = `brand-dot ${item.alertLevel}`;
    top.append(dot);

    const meta = document.createElement("div");
    meta.className = "ov-meta";
    const model = document.createElement("span");
    model.textContent = item.lastModel ?? "-";
    const usage = document.createElement("span");
    const tokensText =
      item.lastTotalInputTokens !== null ? fmtCompact(item.lastTotalInputTokens) : "-";
    usage.textContent =
      item.usagePct !== null ? `${tokensText} (${item.usagePct.toFixed(1)}%)` : tokensText;
    meta.append(model, usage);

    card.append(top, meta);

    if (item.usagePct !== null) {
      const track = document.createElement("div");
      track.className = "progress-track";
      const fill = document.createElement("div");
      fill.className = `progress-fill ${item.alertLevel}`;
      fill.style.width = `${Math.min(100, Math.max(0, item.usagePct))}%`;
      track.append(fill);
      card.append(track);
    }

    const foot = document.createElement("div");
    foot.className = "ov-meta";
    const turns = document.createElement("span");
    turns.textContent = `${item.turnCount} ${s.turnsUnit}${item.hasCompaction ? " · /compact" : ""}`;
    const time = document.createElement("span");
    time.textContent = fmtTime(item.lastUpdatedAt) || item.shortId;
    foot.append(turns, time);
    card.append(foot);

    el.overviewGrid.append(card);
  }
}

async function runCustomQuickAction(action: CustomQuickAction): Promise<void> {
  if (action.trigger === "sendMessage") {
    if (!hasMessageCap()) return;
    try {
      const res = await app.sendMessage({
        role: "user",
        content: [{ type: "text", text: action.prompt }],
      });
      showToast(
        res.isError ? strings().toastActionFailed : strings().toastCustomSent,
        Boolean(res.isError),
      );
    } catch {
      showToast(strings().toastActionFailed, true);
    }
    return;
  }
  if (!hasContextCap()) return;
  try {
    await app.updateModelContext({ content: [{ type: "text", text: action.prompt }] });
    showToast(strings().toastCustomAttached);
  } catch {
    showToast(strings().toastActionFailed, true);
  }
}

function renderRescueBar(snapshot: ContextSnapshot, s: LocaleStrings): void {
  const level = snapshot.modelLimit?.alertLevel ?? "unknown";
  const cacheDrop = snapshot.latestTurn?.flags.includes("cache_drop") ?? false;
  const urgent = level === "warn" || level === "danger" || cacheDrop;

  el.rescueCard.classList.toggle(
    "alert-warn",
    level === "warn" || (cacheDrop && level !== "danger"),
  );
  el.rescueCard.classList.toggle("alert-danger", level === "danger");
  el.rescueActions.classList.toggle("hidden", !rescueExpanded);
  el.rescueToggleBtn.textContent = rescueExpanded ? s.rescueToggleHide : s.rescueToggleShow;

  const canMsg = hasMessageCap();
  const canCtx = hasContextCap();
  el.actHandoff.classList.toggle("hidden", !canMsg);
  el.actNewChat.classList.toggle("hidden", !canMsg);
  el.actLean.classList.toggle("hidden", !canCtx);
  el.actOpenLog.classList.toggle("hidden", !snapshot.activeTranscriptPath);

  const urgentClass = level === "danger" ? "highlight-danger" : urgent ? "highlight-warn" : "";
  el.actHandoff.className = `rescue-btn${canMsg ? "" : " hidden"}${urgentClass ? ` ${urgentClass}` : ""}`;
  el.actNewChat.className = `rescue-btn${canMsg ? "" : " hidden"}${level === "danger" ? " highlight-danger" : ""}`;
  el.actLean.className = `rescue-btn${canCtx ? "" : " hidden"}${leanModeAttached ? " active-pill" : urgent ? " highlight-warn" : ""}`;
  el.actLean.textContent = leanModeAttached ? s.rescueLeanOff : s.rescueLeanOn;
  el.actCompact.className = `rescue-btn${level === "danger" ? " highlight-danger" : ""}`;

  el.customActionsMount.replaceChildren();
  const actions = snapshot.promptTemplates?.customActions ?? [];
  for (const action of actions) {
    const allowed = action.trigger === "sendMessage" ? canMsg : canCtx;
    if (!allowed) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rescue-btn custom-slot-btn";
    btn.textContent = action.label;
    btn.title = action.prompt;
    btn.addEventListener("click", () => {
      void runCustomQuickAction(action);
    });
    el.customActionsMount.append(btn);
  }
}

function renderSessionSelector(snapshot: ContextSnapshot, s: LocaleStrings): void {
  const select = el.sessionSelect;
  select.replaceChildren();
  const activeId = snapshot.activeSession?.conversationId ?? "";
  const selectable = snapshot.sessions.filter(
    (session) => !session.isSubagent || session.conversationId === activeId,
  );
  const canRenameSynced = snapshot.conversationApiAvailable && Boolean(snapshot.activeSession);
  el.renameBtn.classList.toggle("hidden", !snapshot.conversationApiAvailable);
  el.renameBtn.disabled = !canRenameSynced;
  if (!canRenameSynced && renameOpen) {
    renameOpen = false;
    el.renameRow.classList.add("hidden");
  }

  if (selectable.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = s.noSessionsOption;
    select.append(opt);
    select.disabled = true;
    return;
  }
  select.disabled = false;
  for (const session of selectable) {
    const opt = document.createElement("option");
    opt.value = session.conversationId;
    opt.textContent = `${session.title} (${session.shortId})`;
    select.append(opt);
  }
  if (activeId) {
    select.value = activeId;
  }
  el.renameInput.placeholder = s.renamePlaceholderApi;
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

  const tpl = snapshot.promptTemplates;
  if (tpl) {
    if (document.activeElement !== el.tplHandoffInput) {
      el.tplHandoffInput.value = tpl.handoffSummary ?? "";
    }
    if (document.activeElement !== el.tplLeanInput) {
      el.tplLeanInput.value = tpl.leanContext ?? "";
    }
    const slot1 = tpl.customActions[0];
    if (document.activeElement !== el.slot1Label) el.slot1Label.value = slot1?.label ?? "";
    if (document.activeElement !== el.slot1Prompt) el.slot1Prompt.value = slot1?.prompt ?? "";
    if (document.activeElement !== el.slot1Trigger) {
      el.slot1Trigger.value = slot1?.trigger ?? "sendMessage";
    }
    const slot2 = tpl.customActions[1];
    if (document.activeElement !== el.slot2Label) el.slot2Label.value = slot2?.label ?? "";
    if (document.activeElement !== el.slot2Prompt) el.slot2Prompt.value = slot2?.prompt ?? "";
    if (document.activeElement !== el.slot2Trigger) {
      el.slot2Trigger.value = slot2?.trigger ?? "updateModelContext";
    }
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

function renderTouchedFiles(files: readonly TouchedFileEntry[], s: LocaleStrings): void {
  if (files.length === 0) {
    el.filesCard.classList.add("hidden");
    return;
  }
  el.filesCard.classList.remove("hidden");
  el.filesCount.textContent = String(files.length);
  el.filesToggleBtn.textContent = filesExpanded ? s.filesToggleHide : s.filesToggleShow;
  el.filesList.classList.toggle("hidden", !filesExpanded);
  if (!filesExpanded) return;

  el.filesList.replaceChildren();
  for (const file of files) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "file-row";
    row.title = file.path;
    row.addEventListener("click", () => {
      void openFileInPaneOrCopy(file.path, s.toastFileOpened, s.toastFilePathCopied);
    });

    const badge = document.createElement("span");
    badge.className = `file-kind ${file.kind}`;
    badge.textContent = file.kind === "modified" ? s.fileKindMod : s.fileKindRead;

    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = file.basename;

    const ops = document.createElement("span");
    ops.className = "file-ops";
    ops.textContent = `×${file.totalOps}`;

    row.append(badge, name, ops);
    el.filesList.append(row);
  }
}

function renderLedger(snapshot: ContextSnapshot, s: LocaleStrings): void {
  const ledger = snapshot.ledger;
  if (!ledger || ledger.turnCount === 0) {
    el.ledgerCard.classList.add("hidden");
    return;
  }
  el.ledgerCard.classList.remove("hidden");
  el.ledgerSummary.textContent = `${fmtCompact(ledger.totalInputAdded)} · ${ledger.avgCacheRatioPct.toFixed(0)}%`;
  el.ledgerToggleBtn.textContent = ledgerExpanded ? s.ledgerToggleHide : s.ledgerToggleShow;
  el.ledgerBody.classList.toggle("hidden", !ledgerExpanded);
  if (!ledgerExpanded) return;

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
  renderViewChrome();

  const s = strings();
  renderSettingsControls(snapshot, s);
  renderOverview(snapshot, s);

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

  renderRescueBar(snapshot, s);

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
  renderTouchedFiles(snapshot.touchedFiles ?? [], s);
  renderLedger(snapshot, s);
}

async function refreshSnapshot(forceRefresh = false): Promise<void> {
  if (!bridgeConnected || pollInFlight) return;
  const startedSeq = prefSeq;
  pollInFlight = true;
  el.refreshBtn.classList.add("busy");
  el.overviewRefreshBtn.classList.add("busy");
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
    el.overviewRefreshBtn.classList.remove("busy");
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
    promptTemplates?: PromptTemplates;
  },
  feedbackText?: string | boolean,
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
      if (feedbackText) {
        showSettingsFeedback(
          typeof feedbackText === "string" ? feedbackText : strings().settingsSavedToast,
        );
      }
    }
  } catch {
    // Ignore if running outside host bridge.
  }
}

async function submitRename(): Promise<void> {
  if (!bridgeConnected || !latestSnapshot?.activeSession) return;
  const conversationId = latestSnapshot.activeSession.conversationId;
  const title = el.renameInput.value.trim();
  const seq = ++prefSeq;
  try {
    const res = await app.callServerTool({
      name: "rename_conversation",
      arguments: { conversationId, title },
    });
    const payload = res.structuredContent as
      | (ContextSnapshot & { renamedVia?: "api" | "alias" })
      | undefined;
    if (payload && seq === prefSeq) {
      renameOpen = false;
      el.renameRow.classList.add("hidden");
      renderSnapshot(payload);
      showToast(
        payload.renamedVia === "api" ? strings().renameSavedApi : strings().renameSavedAlias,
      );
    }
  } catch {
    showToast(strings().toastActionFailed, true);
  }
}

function collectTemplatesFromForm(): PromptTemplates {
  const customActions: CustomQuickAction[] = [];
  const slots = [
    {
      id: "slot-1",
      label: el.slot1Label.value.trim(),
      prompt: el.slot1Prompt.value.trim(),
      trigger: el.slot1Trigger.value as CustomActionTrigger,
    },
    {
      id: "slot-2",
      label: el.slot2Label.value.trim(),
      prompt: el.slot2Prompt.value.trim(),
      trigger: el.slot2Trigger.value as CustomActionTrigger,
    },
  ];
  for (const slot of slots) {
    if (slot.label && slot.prompt) {
      customActions.push(slot);
    }
  }
  return {
    handoffSummary: el.tplHandoffInput.value.trim() || null,
    leanContext: el.tplLeanInput.value.trim() || null,
    customActions,
  };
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

el.saveTemplatesBtn.addEventListener("click", () => {
  void updatePreferences({ promptTemplates: collectTemplatesFromForm() }, true);
});

el.resetTemplatesBtn.addEventListener("click", () => {
  el.tplHandoffInput.value = "";
  el.tplLeanInput.value = "";
  el.slot1Label.value = "";
  el.slot1Prompt.value = "";
  el.slot2Label.value = "";
  el.slot2Prompt.value = "";
  void updatePreferences(
    { promptTemplates: { handoffSummary: null, leanContext: null, customActions: [] } },
    strings().settingsTemplatesResetToast,
  );
});

el.overviewBtn.addEventListener("click", () => {
  viewMode = "overview";
  renderViewChrome();
  if (latestSnapshot) renderOverview(latestSnapshot, strings());
});

el.backOverviewBtn.addEventListener("click", () => {
  viewMode = "overview";
  renderViewChrome();
  if (latestSnapshot) renderOverview(latestSnapshot, strings());
});

el.overviewSubagentToggle.addEventListener("change", () => {
  showOverviewSubagents = el.overviewSubagentToggle.checked;
  if (latestSnapshot) renderOverview(latestSnapshot, strings());
});

el.overviewArchivedToggle.addEventListener("change", () => {
  showOverviewArchived = el.overviewArchivedToggle.checked;
  if (latestSnapshot) renderOverview(latestSnapshot, strings());
});

el.overviewRefreshBtn.addEventListener("click", () => {
  void refreshSnapshot(true);
});

el.renameBtn.addEventListener("click", () => {
  if (!latestSnapshot?.activeSession) return;
  renameOpen = !renameOpen;
  el.renameRow.classList.toggle("hidden", !renameOpen);
  if (renameOpen) {
    el.renameInput.value = latestSnapshot.activeSession.title;
    el.renameInput.focus();
    el.renameInput.select();
  }
});

el.renameCancelBtn.addEventListener("click", () => {
  renameOpen = false;
  el.renameRow.classList.add("hidden");
});

el.renameSaveBtn.addEventListener("click", () => {
  void submitRename();
});

el.renameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void submitRename();
  } else if (event.key === "Escape") {
    renameOpen = false;
    el.renameRow.classList.add("hidden");
  }
});

el.rescueToggleBtn.addEventListener("click", () => {
  rescueExpanded = !rescueExpanded;
  if (latestSnapshot) renderRescueBar(latestSnapshot, strings());
});

el.actHandoff.addEventListener("click", async () => {
  if (!hasMessageCap()) return;
  const text =
    latestSnapshot?.promptTemplates?.handoffSummary?.trim() ||
    buildHandoffSummaryRequest(currentLocale());
  try {
    const res = await app.sendMessage({
      role: "user",
      content: [{ type: "text", text }],
    });
    if (res.isError) {
      showToast(strings().toastActionFailed, true);
    } else {
      showToast(strings().toastHandoffSent);
    }
  } catch {
    showToast(strings().toastActionFailed, true);
  }
});

el.actNewChat.addEventListener("click", async () => {
  if (!hasMessageCap() || !latestSnapshot) return;
  try {
    const params = {
      role: "user" as const,
      content: [
        { type: "text" as const, text: buildNewChatHandoffPrompt(latestSnapshot, currentLocale()) },
      ],
      _meta: { "com.google.antigravity/message": { target: "new" } },
    };
    const res = await app.sendMessage(params as Parameters<App["sendMessage"]>[0]);
    if (res.isError) {
      showToast(strings().toastActionFailed, true);
    } else {
      showToast(strings().toastNewChatStarted);
    }
  } catch {
    showToast(strings().toastActionFailed, true);
  }
});

el.actLean.addEventListener("click", async () => {
  if (!hasContextCap() || !latestSnapshot) return;
  try {
    if (leanModeAttached) {
      await app.updateModelContext({ content: [] });
      leanModeAttached = false;
      showToast(strings().toastLeanCleared);
    } else {
      const text =
        latestSnapshot.promptTemplates?.leanContext?.trim() ||
        buildLeanModeContextText(latestSnapshot, currentLocale());
      await app.updateModelContext({ content: [{ type: "text", text }] });
      leanModeAttached = true;
      showToast(strings().toastLeanAttached);
    }
    renderRescueBar(latestSnapshot, strings());
  } catch {
    showToast(strings().toastActionFailed, true);
  }
});

el.actCompact.addEventListener("click", async () => {
  if (hasMessageCap()) {
    try {
      const res = await app.sendMessage({
        role: "user",
        content: [{ type: "text", text: "/compact" }],
      });
      if (!res.isError) {
        showToast(strings().toastCompactSent);
        return;
      }
    } catch {
      // Fall back to clipboard copy below if sendMessage is rejected.
    }
  }
  const ok = await copyToClipboard("/compact");
  showToast(ok ? strings().toastCompactCopied : strings().toastActionFailed, !ok);
});

el.actOpenLog.addEventListener("click", async () => {
  const path = latestSnapshot?.activeTranscriptPath;
  if (!path) return;
  await openFileInPaneOrCopy(path, strings().toastLogOpened, strings().toastLogPathCopied);
});

el.actCopyReport.addEventListener("click", async () => {
  if (!latestSnapshot) return;
  const report = formatMarkdownReport(latestSnapshot, currentLocale());
  const ok = await copyToClipboard(report);
  showToast(ok ? strings().toastReportCopied : strings().toastActionFailed, !ok);
});

el.timelineToggleBtn.addEventListener("click", () => {
  timelineExpanded = !timelineExpanded;
  if (latestSnapshot) renderTrendAndTimeline(latestSnapshot.recentTurns, strings());
});

el.filesToggleBtn.addEventListener("click", () => {
  filesExpanded = !filesExpanded;
  if (latestSnapshot) renderTouchedFiles(latestSnapshot.touchedFiles ?? [], strings());
});

el.ledgerToggleBtn.addEventListener("click", () => {
  ledgerExpanded = !ledgerExpanded;
  if (latestSnapshot) renderLedger(latestSnapshot, strings());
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
    hostCaps = app.getHostCapabilities();
    if (isGlobalSurface()) {
      viewMode = "overview";
    }
    renderViewChrome();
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
