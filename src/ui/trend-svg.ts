import type { TurnRecord } from "../shared/types.js";

export function renderTrendSvg(turns: readonly TurnRecord[]): string {
  if (turns.length === 0) return "";
  const width = 240;
  const height = 44;
  const gap = 3;
  const maxVal = Math.max(1, ...turns.map((t) => t.totalInputTokens));
  const barW = Math.max(4, (width - gap * (turns.length - 1)) / turns.length);
  const bars = turns
    .map((turn, idx) => {
      const h = Math.max(3, Math.round((turn.totalInputTokens / maxVal) * (height - 6)));
      const x = (idx * (barW + gap)).toFixed(1);
      const y = height - h;
      const cls =
        turn.deltaKind === "compacted"
          ? "bar-compact"
          : turn.deltaKind === "model_switch"
            ? "bar-switch"
            : idx === turns.length - 1
              ? "bar-latest"
              : "bar-normal";
      const label = `#${turn.stepIndex} · ${turn.totalInputTokens.toLocaleString("en-US")} tok (${turn.cacheRatioPct}% cache)`;
      return `<rect class="${cls}" x="${x}" y="${y}" width="${barW.toFixed(1)}" height="${h}" rx="2"><title>${label}</title></rect>`;
    })
    .join("");
  return `<svg class="trend-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Recent turns token trend">${bars}</svg>`;
}
