import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AlertThresholds, ModelLimitInfo } from "../shared/types.js";

export const DEFAULT_ALERT_THRESHOLDS: Readonly<AlertThresholds> = { warnPct: 60, dangerPct: 80 };

export const DEFAULT_MODEL_LIMITS: Readonly<Record<string, number>> = {
  "gemini-4-": 1_000_000,
  "gemini-3-": 1_000_000,
  "gemini-2.5-": 1_000_000,
  "claude-opus-5-5": 1_000_000,
  "claude-opus-4-6": 1_000_000,
  "claude-sonnet-4-6": 1_000_000,
  "claude-3-5-": 200_000,
  "claude-3-7-": 200_000,
  "claude-sonnet-4-2025": 200_000,
  "claude-opus-4-2025": 200_000,
  "gpt-4o": 128_000,
};

const FAMILY_PREFIXES = Object.keys(DEFAULT_MODEL_LIMITS).sort((a, b) => b.length - a.length);

function isPositiveLimit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function modelLimitsPath(dataDir: string, overridePath?: string): string {
  return overridePath ?? process.env.AGY_MODEL_LIMITS_FILE ?? join(dataDir, "model-limits.json");
}

function sanitizeModelLimits(limits: Record<string, unknown>): Record<string, number> {
  const entries: [string, number][] = [];
  for (const [key, value] of Object.entries(limits)) {
    const name = key.trim();
    if (!name || !isPositiveLimit(value)) continue;
    const rounded = Math.round(value);
    if (rounded > 0) entries.push([name, rounded]);
  }
  return Object.fromEntries(entries);
}

export function loadModelLimits(dataDir: string, overridePath?: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(modelLimitsPath(dataDir, overridePath), "utf8"),
    );
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return sanitizeModelLimits(parsed as Record<string, unknown>);
  } catch {
    return {};
  }
}

export function saveModelLimits(
  dataDir: string,
  limits: Record<string, number>,
  overridePath?: string,
): Record<string, number> {
  const sanitized = sanitizeModelLimits(limits);
  const path = modelLimitsPath(dataDir, overridePath);
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true });
  const tempPath = join(parent, `model-limits-${randomUUID()}.tmp`);
  try {
    writeFileSync(tempPath, `${JSON.stringify(sanitized, null, 2)}\n`, { flag: "wx" });
    renameSync(tempPath, path);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
  return sanitized;
}

function findOverride(
  model: string,
  overrides: Readonly<Record<string, number>>,
): number | undefined {
  if (!model.trim()) return undefined;
  if (Object.hasOwn(overrides, model) && isPositiveLimit(overrides[model])) return overrides[model];

  const normalizedModel = model.toLowerCase();
  let longestPrefix = 0;
  let prefixLimit: number | undefined;
  for (const [key, limit] of Object.entries(overrides)) {
    if (!isPositiveLimit(limit)) continue;
    const name = key.toLowerCase();
    if (name === normalizedModel) return limit;
    if (name.length > longestPrefix && name.endsWith("-") && normalizedModel.startsWith(name)) {
      longestPrefix = name.length;
      prefixLimit = limit;
    }
  }
  return prefixLimit;
}

export function computeModelLimitInfo(
  model: string,
  totalInputTokens: number,
  overrides: Readonly<Record<string, number>> = {},
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS,
): ModelLimitInfo {
  const normalizedModel = model.toLowerCase();
  const family = FAMILY_PREFIXES.find((prefix) => normalizedModel.startsWith(prefix));

  const override = findOverride(model, overrides);
  const builtin = family === undefined ? undefined : DEFAULT_MODEL_LIMITS[family];
  const limitTokens = override ?? builtin ?? null;
  if (limitTokens === null) {
    return { model, limitTokens, usagePct: null, alertLevel: "unknown", source: "unknown" };
  }

  const usagePct = Math.round((totalInputTokens / limitTokens) * 1000) / 10;
  return {
    model,
    limitTokens,
    usagePct,
    alertLevel:
      usagePct < thresholds.warnPct ? "ok" : usagePct <= thresholds.dangerPct ? "warn" : "danger",
    source: override === undefined ? "builtin" : "override",
  };
}
