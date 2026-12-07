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
>;

const DEFAULT_PREFERENCES: Readonly<PanePreferences> = {
  lockedConversationId: null,
  themeMode: "auto",
  localeMode: "auto",
  warnThresholdPct: DEFAULT_ALERT_THRESHOLDS.warnPct,
  dangerThresholdPct: DEFAULT_ALERT_THRESHOLDS.dangerPct,
  pollIntervalMs: 3000,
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

export class StateStore {
  private readonly path: string;

  constructor(private readonly dataDir: string) {
    this.path = join(dataDir, "state.json");
  }

  load(): PanePreferences {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.path, "utf8"));
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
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
          };
        }
      }
    } catch {
      // Preferences may be absent or unreadable.
    }
    return { ...DEFAULT_PREFERENCES };
  }

  update(patch: Partial<PanePreferences>): void {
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
