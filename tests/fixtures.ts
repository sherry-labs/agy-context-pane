import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

export function tempDirectory(): string {
  const path = mkdtempSync(join(tmpdir(), "agy-context-pane-"));
  onTestFinished(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

export function jsonLine(record: object): string {
  return `${JSON.stringify(record)}\n`;
}

export function planner(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "PLANNER_RESPONSE",
    step_index: 1,
    created_at: "2026-12-07T10:00:00.000Z",
    model: "gemini-4-neon-high",
    status: "DONE",
    input_tokens: 100,
    cache_read_tokens: 900,
    output_tokens: 25,
    ...fields,
  };
}

export function writeTranscript(
  brainDir: string,
  conversationId: string,
  records: object[],
): string {
  const path = join(brainDir, conversationId, ".system_generated", "logs", "transcript.jsonl");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, records.map(jsonLine).join(""));
  return path;
}
