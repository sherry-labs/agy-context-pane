import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ContextSnapshot, LocaleMode, PollIntervalMs, ThemeMode } from "../shared/types.js";
import { DEFAULT_ALERT_THRESHOLDS } from "./model-limits.js";

export type PanePreferences = Pick<
  ContextSnapshot,
  | "lockedConversationId"
  | "themeMode"
  | "localeMode"
  | "warnThresholdPct"
  | "dangerThresholdPct"
  | "pollIntervalMs"
  | "sessionAliases"
>;

const DEFAULT_PREFERENCES: Readonly<PanePreferences> = {
  lockedConversationId: null,
  themeMode: "auto",
  localeMode: "auto",
  warnThresholdPct: DEFAULT_ALERT_THRESHOLDS.warnPct,
  dangerThresholdPct: DEFAULT_ALERT_THRESHOLDS.dangerPct,
  pollIntervalMs: 3000,
  sessionAliases: {},
};

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "auto" || value === "dark" || value === "light";
}

function isLocaleMode(value: unknown): value is LocaleMode {
  return value === "auto" || value === "zh-CN" || value === "en";
}

function isPollInterval(value: unknown): value is PollIntervalMs {
  return value === 0 || value === 3000 || value === 5000 || value === 10000;
}

function readThreshold(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return rounded >= min && rounded <= max ? rounded : undefined;
}

export function normalizeSessionAlias(value: string): string {
  return Array.from(value.trim()).slice(0, 80).join("").trimEnd();
}

function readAliases(value: unknown): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const aliases: [string, string][] = [];
  for (const [id, valueText] of Object.entries(value)) {
    if (!id.trim() || typeof valueText !== "string") continue;
    const alias = normalizeSessionAlias(valueText);
    if (alias) aliases.push([id, alias]);
  }
  return Object.fromEntries(aliases);
}

export class StateStore {
  private readonly path: string;

  constructor(private readonly dataDir: string) {
    this.path = join(dataDir, "state.json");
  }

  load(): PanePreferences {
    let sessionAliases: Record<string, string> = {};
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.path, "utf8"));
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        sessionAliases = readAliases(record.sessionAliases);
        const validLock =
          "lockedConversationId" in record &&
          (record.lockedConversationId === null || typeof record.lockedConversationId === "string");
        const validTheme = "themeMode" in record && isThemeMode(record.themeMode);
        const validLocale = !("localeMode" in record) || isLocaleMode(record.localeMode);
        if (validLock && validTheme && validLocale) {
          const warnThresholdPct =
            readThreshold(record.warnThresholdPct, 10, 98) ?? DEFAULT_PREFERENCES.warnThresholdPct;
          const dangerThresholdPct =
            readThreshold(record.dangerThresholdPct, 11, 99) ??
            DEFAULT_PREFERENCES.dangerThresholdPct;
          const validThresholds = warnThresholdPct < dangerThresholdPct;
          return {
            lockedConversationId: record.lockedConversationId as string | null,
            themeMode: record.themeMode as ThemeMode,
            localeMode: (record.localeMode as LocaleMode | undefined) ?? "auto",
            warnThresholdPct: validThresholds
              ? warnThresholdPct
              : DEFAULT_PREFERENCES.warnThresholdPct,
            dangerThresholdPct: validThresholds
              ? dangerThresholdPct
              : DEFAULT_PREFERENCES.dangerThresholdPct,
            pollIntervalMs: isPollInterval(record.pollIntervalMs)
              ? record.pollIntervalMs
              : DEFAULT_PREFERENCES.pollIntervalMs,
            sessionAliases,
          };
        }
      }
    } catch {
      // Preferences may be absent or unreadable.
    }
    return { ...DEFAULT_PREFERENCES, sessionAliases };
  }

  setAlias(conversationId: string, alias: string | null): void {
    if (!conversationId.trim()) return;
    const preferences = this.load();
    const title = normalizeSessionAlias(alias ?? "");
    if (title) {
      preferences.sessionAliases = { ...preferences.sessionAliases, [conversationId]: title };
    } else if (Object.hasOwn(preferences.sessionAliases, conversationId)) {
      delete preferences.sessionAliases[conversationId];
    } else {
      return;
    }
    this.save(preferences);
  }

  update(patch: Partial<Omit<PanePreferences, "sessionAliases">>): void {
    if (
      patch.lockedConversationId === undefined &&
      patch.themeMode === undefined &&
      patch.localeMode === undefined &&
      patch.warnThresholdPct === undefined &&
      patch.dangerThresholdPct === undefined &&
      patch.pollIntervalMs === undefined
    ) {
      return;
    }

    const current = this.load();
    const warnThresholdPct =
      patch.warnThresholdPct === undefined
        ? current.warnThresholdPct
        : readThreshold(patch.warnThresholdPct, 10, 98);
    const dangerThresholdPct =
      patch.dangerThresholdPct === undefined
        ? current.dangerThresholdPct
        : readThreshold(patch.dangerThresholdPct, 11, 99);
    const validThresholds =
      warnThresholdPct !== undefined &&
      dangerThresholdPct !== undefined &&
      warnThresholdPct < dangerThresholdPct;
    const preferences: PanePreferences = {
      ...current,
      lockedConversationId:
        patch.lockedConversationId === undefined
          ? current.lockedConversationId
          : patch.lockedConversationId,
      themeMode: patch.themeMode ?? current.themeMode,
      localeMode: patch.localeMode ?? current.localeMode,
      warnThresholdPct: validThresholds ? warnThresholdPct : current.warnThresholdPct,
      dangerThresholdPct: validThresholds ? dangerThresholdPct : current.dangerThresholdPct,
      pollIntervalMs: isPollInterval(patch.pollIntervalMs)
        ? patch.pollIntervalMs
        : current.pollIntervalMs,
    };
    this.save(preferences);
  }

  private save(preferences: PanePreferences): void {
    mkdirSync(this.dataDir, { recursive: true });
    const tempPath = join(this.dataDir, `state-${randomUUID()}.tmp`);
    try {
      writeFileSync(tempPath, `${JSON.stringify(preferences, null, 2)}\n`, { flag: "wx" });
      renameSync(tempPath, this.path);
    } catch (error) {
      rmSync(tempPath, { force: true });
      throw error;
    }
  }
}
