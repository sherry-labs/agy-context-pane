import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeModelLimitInfo,
  loadModelLimits,
  saveModelLimits,
} from "../src/server/model-limits.js";
import { tempDirectory } from "./fixtures.js";

afterEach(() => vi.unstubAllEnvs());

describe("model limits", () => {
  it.each([
    ["gemini-4-neon-high", 1_000_000],
    ["GeMiNi-3-pro", 1_000_000],
    ["gemini-2.5-pro", 1_000_000],
    ["claude-opus-5-5-high", 1_000_000],
    ["claude-opus-4-6", 1_000_000],
    ["CLAUDE-SONNET-4-6-high", 1_000_000],
    ["claude-3-5-sonnet", 200_000],
    ["claude-3-7-sonnet", 200_000],
    ["claude-sonnet-4-20250514", 200_000],
    ["claude-opus-4-20250514", 200_000],
    ["GPT-4o-2024-08-06", 128_000],
  ])("uses the reference limit for %s", (model, limitTokens) => {
    expect(computeModelLimitInfo(model, 0)).toMatchObject({
      model,
      limitTokens,
      source: "builtin",
    });
  });

  it.each([
    [599_400, 59.9, "ok"],
    [599_600, 60, "warn"],
    [600_000, 60, "warn"],
    [800_000, 80, "warn"],
    [800_600, 80.1, "danger"],
    [1_155_510, 115.6, "danger"],
  ])("assigns the alert level at %i tokens", (tokens, usagePct, alertLevel) => {
    expect(computeModelLimitInfo("gemini-4-neon-high", tokens)).toMatchObject({
      usagePct,
      alertLevel,
    });
  });

  it.each([
    [39_900, 39.9, "ok"],
    [40_000, 40, "warn"],
    [70_000, 70, "warn"],
    [70_100, 70.1, "danger"],
  ])("uses custom alert thresholds at %i tokens", (tokens, usagePct, alertLevel) => {
    expect(
      computeModelLimitInfo("local", tokens, { local: 100_000 }, { warnPct: 40, dangerPct: 70 }),
    ).toMatchObject({ usagePct, alertLevel });
  });

  it.each(["", " ", "gemini-5-unknown", "unknown", "toString"])(
    "leaves the limit and usage unknown for %j",
    (model) => {
      expect(computeModelLimitInfo(model, 296_302, { "": 100, " ": 100 })).toEqual({
        model,
        limitTokens: null,
        usagePct: null,
        alertLevel: "unknown",
        source: "unknown",
      });
    },
  );

  it("prefers an exact override over a family override over the builtin", () => {
    const dataDir = tempDirectory();
    vi.stubEnv("AGY_MODEL_LIMITS_FILE", undefined);
    writeFileSync(
      join(dataDir, "model-limits.json"),
      '{"gemini-4-":200000,"gemini-4-neon-high":500000,"local-model":8000,"zero":0,"negative":-5,"text":"256","nonfinite":1e999}',
    );
    const overrides = loadModelLimits(dataDir);
    expect(overrides).toEqual({
      "gemini-4-": 200_000,
      "gemini-4-neon-high": 500_000,
      "local-model": 8000,
    });
    expect(computeModelLimitInfo("gemini-4-neon-high", 300_000, overrides)).toMatchObject({
      limitTokens: 500_000,
      source: "override",
      usagePct: 60,
    });
    expect(computeModelLimitInfo("GEMINI-4-pro", 0, overrides)).toMatchObject({
      limitTokens: 200_000,
      source: "override",
    });
    expect(computeModelLimitInfo("local-model", 0, overrides)).toMatchObject({
      limitTokens: 8000,
      source: "override",
    });
  });

  it("uses the explicit path before the environment path and default path", () => {
    const dataDir = tempDirectory();
    const envPath = join(dataDir, "env.json");
    const explicitPath = join(dataDir, "explicit.json");
    writeFileSync(join(dataDir, "model-limits.json"), '{"gpt-4o":100}');
    writeFileSync(envPath, '{"gpt-4o":200}');
    writeFileSync(explicitPath, '{"gpt-4o":300}');
    vi.stubEnv("AGY_MODEL_LIMITS_FILE", envPath);
    expect(loadModelLimits(dataDir, explicitPath)).toEqual({ "gpt-4o": 300 });
    expect(loadModelLimits(dataDir)).toEqual({ "gpt-4o": 200 });
    saveModelLimits(dataDir, { "gpt-4o": 350 }, explicitPath);
    saveModelLimits(dataDir, { "gpt-4o": 250 });
    expect(loadModelLimits(dataDir, explicitPath)).toEqual({ "gpt-4o": 350 });
    expect(loadModelLimits(dataDir)).toEqual({ "gpt-4o": 250 });
    vi.stubEnv("AGY_MODEL_LIMITS_FILE", undefined);
    expect(loadModelLimits(dataDir)).toEqual({ "gpt-4o": 100 });
  });

  it("creates the data directory and atomically replaces it with sanitized overrides", () => {
    const dataDir = join(tempDirectory(), "nested", "data");
    vi.stubEnv("AGY_MODEL_LIMITS_FILE", undefined);
    saveModelLimits(dataDir, { stale: 100 });
    const saved = saveModelLimits(dataDir, {
      " deepseek- ": 128_000,
      "local-model": 65_535.8,
      "": 1000,
      "   ": 1000,
      zero: 0,
      negative: -8,
      tiny: 0.1,
      nan: Number.NaN,
      infinite: Number.POSITIVE_INFINITY,
    });
    expect(saved).toEqual({ "deepseek-": 128_000, "local-model": 65_536 });
    expect(loadModelLimits(dataDir)).toEqual(saved);
    expect(readdirSync(dataDir)).toEqual(["model-limits.json"]);
    expect(saveModelLimits(dataDir, {})).toEqual({});
    expect(loadModelLimits(dataDir)).toEqual({});
  });

  it("cleans up the temporary file when the destination cannot be replaced", () => {
    const dataDir = tempDirectory();
    const destination = join(dataDir, "limits.json");
    mkdirSync(destination);
    const sentinel = join(destination, "existing.txt");
    writeFileSync(sentinel, "existing content");
    expect(() => saveModelLimits(dataDir, { local: 100 }, destination)).toThrow();
    expect(readdirSync(dataDir)).toEqual(["limits.json"]);
    expect(readFileSync(sentinel, "utf8")).toBe("existing content");
  });

  it("matches exact overrides first and then the longest hyphen-terminated prefix", () => {
    const overrides = {
      "DeepSeek-": 128_000,
      "deepseek-r1-": 65_536,
      "deepseek-r1-pro": 100_000,
      "gpt-4o": 10_000,
      "claude-": 512_000,
    };
    expect(computeModelLimitInfo("DEEPSEEK-R1-PRO", 0, overrides).limitTokens).toBe(100_000);
    expect(computeModelLimitInfo("deepseek-R1-mini", 0, overrides).limitTokens).toBe(65_536);
    expect(computeModelLimitInfo("deepseek-v3", 0, overrides).limitTokens).toBe(128_000);
    expect(computeModelLimitInfo("gpt-4o-mini", 0, overrides).limitTokens).toBe(128_000);
    expect(computeModelLimitInfo("claude-opus-4-6", 0, overrides).limitTokens).toBe(512_000);
    expect(computeModelLimitInfo("deepseek", 0, overrides).alertLevel).toBe("unknown");
  });

  it("keeps builtins usable with a missing, corrupt or invalid override file", () => {
    const dataDir = tempDirectory();
    const path = join(dataDir, "overrides.json");
    expect(loadModelLimits(dataDir, path)).toEqual({});
    for (const content of ["{broken", "null", "[100]", "42"]) {
      writeFileSync(path, content);
      expect(computeModelLimitInfo("gpt-4o", 0, loadModelLimits(dataDir, path))).toMatchObject({
        limitTokens: 128_000,
        source: "builtin",
      });
    }
  });
});
