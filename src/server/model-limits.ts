import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ModelLimitInfo } from "../shared/types.js";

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

export function loadModelLimits(dataDir: string, overridePath?: string): Record<string, number> {
  const path =
    overridePath ?? (process.env.AGY_MODEL_LIMITS_FILE || join(dataDir, "model-limits.json"));
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(([key, value]) => key.trim() && isPositiveLimit(value)),
    );
  } catch {
    return {};
  }
}

export function computeModelLimitInfo(
  model: string,
  totalInputTokens: number,
  overrides: Readonly<Record<string, number>> = {},
): ModelLimitInfo {
  const normalizedModel = model.toLowerCase();
  const family = FAMILY_PREFIXES.find((prefix) => normalizedModel.startsWith(prefix));

  const getOverride = (key: string | undefined) => {
    if (!key) return undefined;
    if (Object.hasOwn(overrides, key) && isPositiveLimit(overrides[key])) return overrides[key];
    return Object.entries(overrides).find(
      ([name, value]) => name.toLowerCase() === key.toLowerCase() && isPositiveLimit(value),
    )?.[1];
  };
  const override = model.trim() ? (getOverride(model) ?? getOverride(family)) : undefined;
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
    alertLevel: usagePct < 60 ? "ok" : usagePct <= 80 ? "warn" : "danger",
    source: override === undefined ? "builtin" : "override",
  };
}
