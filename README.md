# agy-context-pane

[![Antigravity](https://img.shields.io/badge/Antigravity-2.34%2B-2563eb?style=flat-square)](https://antigravity.google)
[![Version](https://img.shields.io/badge/release-v1.0.0-16a34a?style=flat-square)](https://github.com/sherry-labs/agy-context-pane/releases/tag/v1.0.0)
[![MCP App](https://img.shields.io/badge/MCP%20App-SEP--1865-7c3aed?style=flat-square)](https://github.com/modelcontextprotocol/ext-apps)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md)

An official-native **Antigravity MCP App** interactive context cockpit — available both as a right-hand sidebar (`aux_pane`) and as a full-page **Global Overview** (`global`) from the left navigation rail.

Built strictly on Antigravity's native plugin architecture (`~/.gemini/config/plugins/agy-context-pane/`) and `@modelcontextprotocol/ext-apps` (SEP-1865):
- **Zero binary/asar patching** — never modifies `app.asar` or `.exe`, never conflicts with third-party localization launchers, and survives Antigravity updates.
- **Zero external desktop floating windows** — mounts natively inside Antigravity's `aux_pane` and `global` surfaces with live host theme sync.
- **100% factual transcript telemetry** — incrementally parses `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (`PLANNER_RESPONSE`, `CHECKPOINT`, `tool_calls`, and `error`).

## Preview

> **Tip**: Drag the divider between the chat area and the right side pane all the way to the right (narrowest width, ~300–360px) for the cleanest, most compact cockpit look.

| Dark Cockpit (`aux_pane` · Quick Actions + Touched Files) | Light Alert (`aux_pane` · >80% `/compact` + Ledger) |
| :---: | :---: |
| ![Dark zh-CN cockpit](docs/screenshots/dark-zh-active.png) | ![Light en warning cockpit](docs/screenshots/light-en-warning.png) |

### Global Conversations Overview (`global` Entrypoint)

![Global overview grid](docs/screenshots/global-overview.png)

## Features (v1.0.0)

### 1. Live Host Theme Sync & Lightweight Bilingual UI
- Syncs pixel-for-pixel with any Antigravity light/dark theme via `applyDocumentTheme`, `applyHostStyleVariables`, and `onhostcontextchanged`, with an **Auto / Dark / Light** capsule (neutral charcoal fallback only when forcing the opposite polarity).
- Zero-dependency `src/ui/locales.ts` (`en` / `zh-CN`) auto-matches `hostContext.locale`, with an **Auto / 中 / EN** switcher persisted in `${PLUGIN_DATA}/state.json` (resilient even when third-party Chinese launchers report `en-US`).

### 2. Verified Token, Cache & Interactive Turn Timeline
- **Total Input Tokens** = `input_tokens + cache_read_tokens` (empirically verified on both Gemini and Claude transcripts).
- **Interactive 15-turn Native SVG Trend Strip**: Hover or click any bar to inspect the step, or expand the **Timeline** list showing time, model, total tokens, net delta, anomaly markers (**orange** `>20k` surge, **blue** `/compact` cliff, **red** `<50%` cache drop, **purple** model switch, error tag), and factual `tool_calls` names recorded for that step (zero speculative attribution).
- **Unknown models never guess percentages**: Displays exact token count only until you configure a reference limit.

### 3. Full-Conversation Cumulative Ledger & Per-Model Breakdown
- Incrementally aggregates the entire `transcript.jsonl`: cumulative uncached input (`Σ input_tokens`), cumulative cache reads (`Σ cache_read_tokens`), cumulative output (`Σ output_tokens`), session-wide average cache hit rate, total tool calls, errored steps (`error`), and compaction count (`CHECKPOINT`).
- Breaks down turns, cumulative output, and average cache hit rate by `model`.

### 4. Context Rescue Quick Action Bar (Capability-Gated)
Always visible directly in the cockpit (collapsible on click) and highlighted automatically when hitting yellow/red thresholds or a `<50%` cache drop:
- **Draft Handoff** (`app.sendMessage`): asks the active chat to produce a concise *Done / Key Files / Blockers / Next Steps* handoff.
- **New Chat + Handoff** (`app.sendMessage` with `_meta["com.google.antigravity/message"] = { target: "new" }`): launches a fresh conversation in the same project pre-seeded with the latest handoff summary and recently touched files.
- **Lean Next Turn** (`app.updateModelContext`): attaches a zero-extra-turn context pill reminding the model of current window usage to avoid whole-file reads and verbose output (one click to clear).
- **Compact Context**: directly triggers `/compact` via `app.sendMessage()` when available in `aux_pane` (gracefully falling back to copying `/compact` on surfaces without `message` capability).
- **Open Log & Copy Report**: opens `transcript.jsonl` via `com.google.antigravity/toggle-aux-pane` (gracefully falling back to copying the path when unsupported) and copies a clean Markdown usage report.

### 5. Touched Files, Global Pin/Star/Archive & Custom Prompt Templates
- **Touched Files (Collapsible)**: extracts the top 8 deduplicated files from real `edit_file` / `write_file` (**MOD**) and `read_file` (**READ**) `tool_calls` (modified-first + frequency sorted); click any file to open it directly via `com.google.antigravity/toggle-aux-pane` (`file:///...`, falling back to copying the path when unsupported).
- **Deadlocked Session Lock**: excludes subagents from the session dropdown and defaults to the latest user session; once locked, background chats and spawned subagents never steal focus.
- **Single-Source-of-Truth Real Titles & Synced Rename (`✎`)**: reads official Antigravity titles automatically (`ConversationService` when available, or local `~/.gemini/antigravity/annotations/<id>.pbtxt` with full UTF-8 protobuf decoding) so renames inside Antigravity always propagate into the plugin immediately. The `✎` rename button and `global` overview **Pin / Star / Archive** controls appear only when `ConversationService` is available in the MCP server environment (`UpdateConversation`), guaranteeing true bidirectional consistency.
- **Settings Drawer (`⚙`)**: adjust warn/danger thresholds (`%`), auto-refresh interval (`3s` / `5s` / `10s` / `Manual`), custom model reference limits, and **Quick Action Templates** (customize Draft Handoff & Lean Context prompts + up to 2 custom action slots triggering `sendMessage` or `updateModelContext`, with one-click Reset Defaults).
- **Global Overview (`global` entrypoint)**: multi-column dashboard of all active conversations; clicking a card inspects its details while automatically hiding `message` / `updateModelContext` actions absent on the `global` surface.

## Installation

### Prerequisites
- Antigravity **2.34+**
- [Node.js](https://nodejs.org/) 22+ (`node` in `PATH`)
- [pnpm](https://pnpm.io/) 10+

### Build & Install Locally

```bash
git clone https://github.com/sherry-labs/agy-context-pane.git
cd agy-context-pane
pnpm install
pnpm run dev:sync
```

`pnpm run dev:sync` builds the single-file UI (`dist/ui/index.html`, compliant with strict MCP App CSP) and bundled MCP server (`dist/server.mjs`), then installs the self-contained bundle (zero `node_modules`) into `~/.gemini/config/plugins/agy-context-pane/`.

Open **Context** from the right sidebar `+` menu, or open **Context Monitor** from the left sidebar for the full-page global overview.

## Development & Verification

```bash
pnpm run typecheck   # Strict TypeScript check
pnpm run test        # 125 offline Vitest unit & integration tests
pnpm run lint        # Biome lint & format check
pnpm run build       # Build single-file UI + bundled MCP server
pnpm run dev:sync    # Build and sync to ~/.gemini/config/plugins/agy-context-pane
```

See [docs/transcript-schema-audit.md](docs/transcript-schema-audit.md) for the empirical audit of local Antigravity `transcript.jsonl` records.

## License

[MIT](LICENSE)
