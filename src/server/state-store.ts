import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ContextSnapshot, LocaleMode, ThemeMode } from "../shared/types.js";

export type PanePreferences = Pick<
  ContextSnapshot,
  "lockedConversationId" | "themeMode" | "localeMode"
>;

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "auto" || value === "dark" || value === "light";
}

function isLocaleMode(value: unknown): value is LocaleMode {
  return value === "auto" || value === "zh-CN" || value === "en";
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
          return {
            lockedConversationId: record.lockedConversationId as string | null,
            themeMode: record.themeMode as ThemeMode,
            localeMode: (record.localeMode as LocaleMode | undefined) ?? "auto",
          };
        }
      }
    } catch {
      // Preferences may be absent or unreadable.
    }
    return { lockedConversationId: null, themeMode: "auto", localeMode: "auto" };
  }

  update(patch: Partial<PanePreferences>): void {
    if (
      patch.lockedConversationId === undefined &&
      patch.themeMode === undefined &&
      patch.localeMode === undefined
    ) {
      return;
    }

    const current = this.load();
    const preferences: PanePreferences = {
      lockedConversationId:
        patch.lockedConversationId === undefined
          ? current.lockedConversationId
          : patch.lockedConversationId,
      themeMode: patch.themeMode ?? current.themeMode,
      localeMode: patch.localeMode ?? current.localeMode,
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
