import { Buffer } from "node:buffer";
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import type { DeltaKind, TurnRecord } from "../shared/types.js";

const HEAD_BYTES = 256;
const CHUNK_BYTES = 64 * 1024;
const TITLE_LENGTH = 48;

interface TranscriptState {
  byteOffset: number;
  remainder: string;
  lastSize: number;
  lastMtimeMs: number;
  headSignature: Buffer;
  turns: TurnRecord[];
  firstUserTitle: string | null;
  hasUserInput: boolean;
  sawSystemMessage: boolean;
  pendingCompaction: boolean;
  hasCompaction: boolean;
  parseErrors: number;
  lastFileMtimeIso: string;
}

function tokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function userTitle(content: string): string | null {
  const request = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(content)?.[1] ?? content;
  const title = Array.from(request.trim().replace(/\s+/g, " "));
  return title.length > TITLE_LENGTH
    ? `${title.slice(0, TITLE_LENGTH - 1).join("")}…`
    : title.join("") || null;
}

export class IncrementalTranscriptReader {
  private state = this.emptyState();
  private decoder = new StringDecoder("utf8");

  constructor(private readonly path: string) {}

  read(forceRefresh = false): Readonly<TranscriptState> | null {
    try {
      const stat = statSync(this.path, { throwIfNoEntry: false });
      if (!stat?.isFile()) {
        this.reset();
        return null;
      }
      if (
        !forceRefresh &&
        stat.size === this.state.lastSize &&
        stat.mtimeMs === this.state.lastMtimeMs
      ) {
        return this.state;
      }

      const fd = openSync(this.path, "r");
      try {
        return this.readFile(fd);
      } finally {
        closeSync(fd);
      }
    } catch (error) {
      this.reset();
      if (
        error !== null &&
        typeof error === "object" &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ENOTDIR")
      ) {
        return null;
      }
      throw error;
    }
  }

  private readFile(fd: number): Readonly<TranscriptState> | null {
    // Use the size of the open file so appends beyond this point wait for the next refresh.
    const stat = fstatSync(fd);
    const head = Buffer.alloc(Math.min(stat.size, HEAD_BYTES));
    let headRead = 0;
    while (headRead < head.length) {
      const count = readSync(fd, head, headRead, head.length - headRead, headRead);
      if (count === 0) {
        this.reset();
        return null;
      }
      headRead += count;
    }

    const { byteOffset, headSignature, lastMtimeMs } = this.state;
    if (
      byteOffset > 0 &&
      (stat.size < byteOffset ||
        !head.subarray(0, headSignature.length).equals(headSignature) ||
        (stat.size === byteOffset && stat.mtimeMs !== lastMtimeMs))
    ) {
      // A new mtime without growth can signal edits beyond the saved header.
      this.reset();
    }

    const state = this.state;
    const chunk = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, stat.size - state.byteOffset));
    state.lastFileMtimeIso = stat.mtime.toISOString();
    while (state.byteOffset < stat.size) {
      const length = Math.min(chunk.length, stat.size - state.byteOffset);
      const count = readSync(fd, chunk, 0, length, state.byteOffset);
      if (count === 0) {
        this.reset();
        return null;
      }
      state.byteOffset += count;
      this.consumeText(this.decoder.write(chunk.subarray(0, count)));
    }
    state.headSignature = head;
    state.lastSize = stat.size;
    state.lastMtimeMs = stat.mtimeMs;
    return state;
  }

  private consumeText(text: string): void {
    const lines = (this.state.remainder + text).split("\n");
    this.state.remainder = lines.pop() ?? "";
    for (const line of lines) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(line.endsWith("\r") ? line.slice(0, -1) : line);
      } catch {
        this.state.parseErrors += 1;
        continue;
      }
      if (parsed === null || typeof parsed !== "object" || !("type" in parsed)) continue;
      const record = parsed as Record<string, unknown>;
      switch (record.type) {
        case "USER_INPUT":
          this.state.hasUserInput = true;
          if (this.state.firstUserTitle === null && typeof record.content === "string") {
            this.state.firstUserTitle = userTitle(record.content);
          }
          break;
        case "SYSTEM_MESSAGE":
          this.state.sawSystemMessage = true;
          break;
        case "CHECKPOINT":
          this.state.pendingCompaction = true;
          this.state.hasCompaction = true;
          break;
        case "PLANNER_RESPONSE":
          this.addTurn(record);
          break;
      }
    }
  }

  private addTurn(record: Record<string, unknown>): void {
    const inputTokens = tokenCount(record.input_tokens);
    const cacheReadTokens = tokenCount(record.cache_read_tokens);
    if (inputTokens === undefined && cacheReadTokens === undefined) return;

    const totalInputTokens = (inputTokens ?? 0) + (cacheReadTokens ?? 0);
    if (!Number.isFinite(totalInputTokens)) return;
    const cacheRatioPct =
      totalInputTokens > 0
        ? Math.round(((cacheReadTokens ?? 0) / totalInputTokens) * 1000) / 10
        : 0;
    const model = typeof record.model === "string" && record.model ? record.model : "unknown";
    const previous = this.state.turns.at(-1);
    const deltaTokens = previous ? totalInputTokens - previous.totalInputTokens : null;
    let deltaKind: DeltaKind = "initial";
    if (previous && deltaTokens !== null) {
      if (this.state.pendingCompaction) {
        deltaKind = "compacted";
        this.state.pendingCompaction = false;
      } else if (previous.model !== model) {
        deltaKind = "model_switch";
      } else if (
        previous.totalInputTokens >= 25_000 &&
        deltaTokens <= -15_000 &&
        totalInputTokens <= previous.totalInputTokens * 0.6 &&
        (cacheReadTokens ?? 0) <= totalInputTokens * 0.2
      ) {
        deltaKind = "compacted";
        this.state.hasCompaction = true;
      } else {
        deltaKind = "normal";
      }
    }
    this.state.turns.push({
      stepIndex: tokenCount(record.step_index) ?? 0,
      createdAt:
        typeof record.created_at === "string" && record.created_at
          ? record.created_at
          : this.state.lastFileMtimeIso,
      model,
      status: typeof record.status === "string" ? record.status : "UNKNOWN",
      inputTokens: inputTokens ?? 0,
      cacheReadTokens: cacheReadTokens ?? 0,
      outputTokens: tokenCount(record.output_tokens) ?? 0,
      totalInputTokens,
      cacheRatioPct,
      deltaTokens,
      deltaKind,
      previousModel: previous?.model ?? null,
    });
  }

  private reset(): void {
    this.state = this.emptyState();
    this.decoder = new StringDecoder("utf8");
  }

  private emptyState(): TranscriptState {
    return {
      byteOffset: 0,
      remainder: "",
      lastSize: -1,
      lastMtimeMs: -1,
      headSignature: Buffer.alloc(0),
      turns: [],
      firstUserTitle: null,
      hasUserInput: false,
      sawSystemMessage: false,
      pendingCompaction: false,
      hasCompaction: false,
      parseErrors: 0,
      lastFileMtimeIso: "",
    };
  }
}
