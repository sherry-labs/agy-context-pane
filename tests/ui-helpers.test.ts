import { describe, expect, it } from "vitest";
import type { TurnRecord } from "../src/shared/types.js";
import { LOCALE_DICTIONARIES, resolveLocale } from "../src/ui/locales.js";
import { renderTrendSvg } from "../src/ui/trend-svg.js";

function makeTurn(overrides: Partial<TurnRecord> = {}): TurnRecord {
  return {
    stepIndex: 1,
    createdAt: "2026-12-07T04:00:00Z",
    model: "gemini-4-neon-high",
    status: "DONE",
    inputTokens: 1000,
    cacheReadTokens: 9000,
    outputTokens: 200,
    totalInputTokens: 10_000,
    cacheRatioPct: 90,
    deltaTokens: null,
    deltaKind: "initial",
    previousModel: null,
    ...overrides,
  };
}

describe("UI locale dictionary & resolution", () => {
  it("resolves host locale in auto mode and honors explicit overrides", () => {
    expect(resolveLocale("auto", "zh-CN")).toBe("zh-CN");
    expect(resolveLocale("auto", "zh-TW")).toBe("zh-CN");
    expect(resolveLocale("auto", "zh")).toBe("zh-CN");
    expect(resolveLocale("auto", "en-US")).toBe("en");
    expect(resolveLocale("auto", "ja-JP")).toBe("en");
    expect(resolveLocale("zh-CN", "en-US")).toBe("zh-CN");
    expect(resolveLocale("en", "zh-CN")).toBe("en");
  });

  it("keeps identical translation keys across en and zh-CN", () => {
    expect(Object.keys(LOCALE_DICTIONARIES["zh-CN"]).sort()).toEqual(
      Object.keys(LOCALE_DICTIONARIES.en).sort(),
    );
  });
});

describe("native SVG trend strip", () => {
  it("returns empty string for empty turns and renders 15 bars with special turn classes", () => {
    expect(renderTrendSvg([])).toBe("");
    const turns: TurnRecord[] = [
      makeTurn({ stepIndex: 1, totalInputTokens: 20_000, deltaKind: "initial" }),
      makeTurn({ stepIndex: 2, totalInputTokens: 80_000, deltaKind: "model_switch" }),
      makeTurn({ stepIndex: 3, totalInputTokens: 15_000, deltaKind: "compacted" }),
      makeTurn({ stepIndex: 4, totalInputTokens: 30_000, deltaKind: "normal" }),
    ];
    const svg = renderTrendSvg(turns);
    expect(svg).toContain('<svg class="trend-svg"');
    expect(svg).toContain('class="bar-normal"');
    expect(svg).toContain('class="bar-switch"');
    expect(svg).toContain('class="bar-compact"');
    expect(svg).toContain('class="bar-latest"');
    expect(svg.match(/<rect /g)?.length).toBe(4);
  });
});
