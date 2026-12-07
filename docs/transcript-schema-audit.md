# Empirical Transcript Schema Audit (Milestone 0)

Audited on **2026-12-07** across **13 real local transcripts** (`749` `PLANNER_RESPONSE` records) under `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`.

## 1. Record Types Observed

| Record `type` | Count | Notes |
| --- | ---: | --- |
| `PLANNER_RESPONSE` | 749 | Primary model turn record with exact token counts |
| `GENERIC` | 1100 | Tool outputs / runtime events |
| `USER_INPUT` | 180 | User prompt text wrapped in `<USER_REQUEST>...</USER_REQUEST>` |
| `SYSTEM_MESSAGE` | 118 | System / subagent startup messages |
| `ERROR_MESSAGE` | 30 | Error notices |
| `CHECKPOINT` | 1 | Official `/compact` compaction boundary (`source: "SYSTEM"`, `status: "DONE"`) |

## 2. `PLANNER_RESPONSE` Exact Fields

Observed keys:
`step_index`, `source`, `type`, `status`, `created_at`, `model`, `input_tokens`, `cache_read_tokens`, `output_tokens`, `thinking`, `tool_calls`, `truncated_fields`, `content`, `error`.

Observed model IDs in local transcripts:
- `gemini-4-neon-high` (713)
- `gemini-4-hydrogen-tiered-high` (20)
- `gemini-4-hydrogen-high` (14)
- `claude-opus-5-5-high` (2)

## 3. Token Accounting Verification (Gemini & Claude)

Empirically verified across adjacent turns on both Gemini and Claude:

- **Gemini (`04df918c`)**:
  - Step 15: `input_tokens = 8,241`, `cache_read_tokens = 49,558` → sum `57,799`
  - Step 17: `input_tokens = 6,503`, `cache_read_tokens = 57,797` → sum `64,300` (`cache_read(17) ≈ sum(15)`)
  - Step 19: `input_tokens = 5,036`, `cache_read_tokens = 64,298` → sum `69,334` (`cache_read(19) ≈ sum(17)`)
- **Cross-model switch Gemini ↔ Claude (`0967d41b`)**:
  - Step 235 (`gemini-4-neon-high`): `in = 2,686`, `cache = 234,373` → sum `237,059`
  - Step 237 (`claude-opus-5-5-high`): `in = 280,791`, `cache = 9,884` → sum `290,675` (tokenizer change + cold Claude cache)
  - Step 240 (`claude-opus-5-5-high`): `in = 8,355`, `cache = 287,947` → sum `296,302` (`cache_read(240) ≈ sum(237)`)
  - Step 242 (`gemini-4-neon-high`): `in = 6,263`, `cache = 237,060` → sum `243,323` (warm Gemini cache resumed!)

**Conclusion**:
1. For both Gemini and Claude in Antigravity `transcript.jsonl`, `input_tokens` represents **uncached input tokens** (disjoint from `cache_read_tokens`).
2. **Total Input Tokens** = `input_tokens + cache_read_tokens`.
3. **Cache Read Ratio** = `totalInput > 0 ? (cache_read_tokens / totalInput) * 100 : 0`.
4. **Cross-model transitions** (`prev.model !== cur.model`) MUST be tagged separately (`deltaKind = "model_switch"`) because tokenizers differ across model families.

## 4. `/compact` Compaction Verification

Observed in `e9ea3678-88fd-4206-b7a0-90a03334b4f6`:
- Step 296 (`PLANNER_RESPONSE`): `in = 2,466`, `cache = 275,743` → total `278,209`
- Step 297 (`USER_INPUT`): `<USER_REQUEST>\n/compact \n</USER_REQUEST>`
- Step 298 (`CHECKPOINT`, `source: "SYSTEM"`, `status: "DONE"`): `# Resuming from a compaction...`
- Step 300 (`PLANNER_RESPONSE`): `in = 20,444`, `cache = 0` → total `20,444`

**Conclusion**:
- Detect `/compact` primarily via any `type === "CHECKPOINT"` record between two `PLANNER_RESPONSE` turns, with a conservative heuristic fallback (same model, large drop ≥ 40% and ≥ 15,000 tokens when cache resets near zero). Tag as `deltaKind = "compacted"`.

## 5. Edge Cases & Subagent Detection

- **Error turns**: `PLANNER_RESPONSE` with `status === "ERROR"` (e.g., stream EOF) can still carry valid numeric `input_tokens` / `cache_read_tokens`. Keep numeric token records while preserving `status`, and safely skip any record lacking valid finite token fields.
- **Subagent transcripts**: Subagent conversations (`04df918c`, `de8cc7c8`, `87d6650c`) begin with `step_index: 0, type: "SYSTEM_MESSAGE"` and contain no `USER_INPUT` records. Regular user conversations contain `USER_INPUT` whose `<USER_REQUEST>...</USER_REQUEST>` body yields a concise session preview title.

## 6. v1.0.0 Empirical Verification (`tool_calls`, `ConversationService`, `/compact`)

- **`tool_calls` schema (1,243 calls audited)**: 100% of `PLANNER_RESPONSE.tool_calls` entries use `{ name: string, args: Record<string, unknown> }`. File tool calls (`read_file`, `write_file`, `edit_file`) expose `args.Path` (often JSON-quoted strings), enabling workspace/project name extraction and handoff file lists without speculative attribution.
- **Error counting**: `error` strings appear on both failed `PLANNER_RESPONSE` records (`status === "ERROR"`) and `ERROR_MESSAGE` records; both are counted in `SessionLedger.errorStepCount`.
- **MCP Server environment & `ConversationService`**: Live verification against `agy-context-pane_monitor` showed that Antigravity injects `ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` into agent shell commands (`run_command`), not into MCP server subprocesses. Accordingly, `ConversationApiClient` automatically activates official `product.v1.ConversationService` titles/renames when those variables are present and gracefully degrades to `[projectName]` extraction + persistent local aliases (`${PLUGIN_DATA}/state.json`) otherwise.
- **`/compact` slash command handling**: Per official MCP App spec, `app.sendMessage()` delivers plain user text (whereas `/compact` is a composer-only slash command). The `/compact` rescue button therefore safely copies `/compact` to clipboard with a paste-and-Enter toast rather than wasting a model turn on literal text.

