import type { TurnRecord } from "../shared/types.js";

function classifyBar(turn: TurnRecord, isLatest: boolean): string {
  if (turn.flags.includes("compacted") || turn.deltaKind === "compacted") return "bar-compact";
  if (turn.flags.includes("spike")) return "bar-spike";
  if (turn.flags.includes("cache_drop")) return "bar-cache-drop";
  if (turn.flags.includes("model_switch") || turn.deltaKind === "model_switch") return "bar-switch";
  return isLatest ? "bar-latest" : "bar-normal";
}

export function renderTrendSvg(
  turns: readonly TurnRecord[],
  activeIndex: number | null = null,
): string {
  if (turns.length === 0) return "";
  const width = 240;
  const height = 46;
  const gap = 3;
  const maxVal = Math.max(1, ...turns.map((t) => t.totalInputTokens));
  const barW = Math.max(4, (width - gap * (turns.length - 1)) / turns.length);
  const bars = turns
    .map((turn, idx) => {
      const h = Math.max(3, Math.round((turn.totalInputTokens / maxVal) * (height - 6)));
      const x = (idx * (barW + gap)).toFixed(1);
      const y = height - h;
      const cls = `${classifyBar(turn, idx === turns.length - 1)}${activeIndex === idx ? " bar-selected" : ""}`;
      const label = `#${turn.stepIndex} · ${turn.totalInputTokens.toLocaleString("en-US")} tok (${turn.cacheRatioPct}% cache)`;
      return `<rect class="${cls}" data-turn-idx="${idx}" x="${x}" y="${y}" width="${barW.toFixed(1)}" height="${h}" rx="2"><title>${label}</title></rect>`;
    })
    .join("");
  return `<svg class="trend-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Recent turns token trend">${bars}</svg>`;
}
