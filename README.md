# agy-context-pane

[English](README.md) · [简体中文](README.zh-CN.md)

An official-native **Antigravity MCP App** sidebar plugin (`aux_pane`) for real-time context window, prompt cache, and turn-by-turn token monitoring.

Built strictly on Antigravity's native plugin system (`~/.gemini/config/plugins/agy-context-pane/`) and `@modelcontextprotocol/ext-apps` (SEP-1865):
- **Zero binary/asar patching** — never modifies `app.asar` or `.exe`, never conflicts with third-party localization launchers, and survives Antigravity updates.
- **Zero external desktop floating windows** — mounts natively into Antigravity's right auxiliary sidebar (`aux_pane`).
- **Real official transcript data** — incrementally parses `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (`PLANNER_RESPONSE` & `CHECKPOINT` records).

## Preview

| Dark Host Theme (zh-CN · Locked Session) | Light Host Theme (en · >80% `/compact` Alert) |
| :---: | :---: |
| ![Dark zh-CN sidebar](docs/screenshots/dark-zh-active.png) | ![Light en warning sidebar](docs/screenshots/light-en-warning.png) |

## Features (v0.1.0)

- **Automatic Host Theme Sync + Manual Override**: Syncs live with any light/dark Antigravity theme via `applyDocumentTheme`, `applyHostStyleVariables`, and `onhostcontextchanged`, plus a compact **Auto / Dark / Light** capsule persisted in `${PLUGIN_DATA}`.
- **Bilingual UI (`en` / `zh-CN`)**: Auto-detects `hostContext.locale` (`zh*` → Chinese, otherwise English), with an **Auto / 中 / EN** switcher persisted in `${PLUGIN_DATA}` (so third-party Chinese launchers reporting `en-US` still respect your choice).
- **Verified Token & Cache Accounting**:
  - **Total Input Tokens** = `input_tokens + cache_read_tokens` (empirically verified on both Gemini and Claude transcripts).
  - **Cache Read Ratio** (`%`) with uncached new-token breakdown.
  - **Turn-to-Turn Net Delta**, explicitly flagging **model switches** and **`/compact` compactions** (`CHECKPOINT` boundary).
  - **Configurable Reference Window Bar**: `<60%` green · `60%–80%` amber · `>80%` red with `/compact` reminder. For unknown models, displays exact tokens only — never guesses a percentage.
  - **20-line Native SVG Trend Strip**: Shows the latest 15 turns with distinct markers for compactions and model switches (zero heavy chart libraries).
- **Session Locking Without Screen-Stealing**:
  - Opens cleanly with empty `{}` arguments from the sidebar `+` menu, defaulting to the most recently updated user conversation (`Latest`, deprioritizing transient subagents).
  - Selecting or clicking **Lock** deadlocks the pane to that conversation (persisted on disk via app-only tools) so concurrent background chats or spawned subagents never steal focus.
- **Fault-Tolerant Incremental Reader**: Reads only newly appended bytes via byte offsets and UTF-8 `StringDecoder`, safely buffering partial trailing lines and re-parsing cleanly on truncation or file rewrite.

## Installation

### Prerequisites
- [Node.js](https://nodejs.org/) 22+ (`node` available in `PATH`)
- [pnpm](https://pnpm.io/) 10+

### Build & Install Locally

```bash
git clone https://github.com/sherry-labs/agy-context-pane.git
cd agy-context-pane
pnpm install
pnpm run dev:sync
```

`pnpm run dev:sync` builds the self-contained single-file UI (`dist/ui/index.html`) and bundled MCP server (`dist/server.mjs`), then installs the plugin bundle (without `node_modules`) into:

```text
~/.gemini/config/plugins/agy-context-pane/
├── plugin.json
├── mcp_config.json
├── assets/logo.svg
└── dist/
    ├── server.mjs
    └── ui/index.html
```

Antigravity automatically discovers plugins placed under `~/.gemini/config/plugins/`. Open **Context** from the right sidebar `+` menu (or ask the agent to open Context Monitor).

## Custom Model Reference Limits

Built-in reference limits cover common Gemini, Claude, and GPT-4o families. Unknown models intentionally omit percentages rather than guessing.

To add or override reference limits, create `${PLUGIN_DATA}/model-limits.json` (on Windows: `%USERPROFILE%\.gemini\antigravity\plugin_data\agy-context-pane\model-limits.json`; on macOS/Linux: `~/.gemini/antigravity/plugin_data/agy-context-pane/model-limits.json`):

```json
{
  "my-custom-model-pro": 256000,
  "claude-3-7-sonnet": 200000
}
```

You can also point `AGY_MODEL_LIMITS_FILE` to a custom JSON file path.

## Development & Testing

```bash
pnpm run typecheck   # TypeScript strict check
pnpm run test        # 54 offline Vitest unit & integration tests
pnpm run lint        # Biome lint & format check
pnpm run build       # Build single-file UI + bundled MCP server
pnpm run dev:sync    # Build and sync into ~/.gemini/config/plugins/agy-context-pane
```

See [docs/transcript-schema-audit.md](docs/transcript-schema-audit.md) for the empirical audit of Antigravity's `transcript.jsonl` schema across Gemini, Claude, and `/compact` checkpoints.

## Non-Goals (v0.1.0)

To keep v0.1.0 fast, accurate, and maintainable, it intentionally omits heuristic "Top 5 tool token attribution", global cross-project leaderboards, and multi-page settings panels.

## License

[MIT](LICENSE)
