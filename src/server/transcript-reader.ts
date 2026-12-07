import { Buffer } from "node:buffer";
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import type {
  DeltaKind,
  ModelUsageEntry,
  SessionLedger,
  ToolCallSummary,
  TouchedFileEntry,
  TurnFlag,
  TurnRecord,
} from "../shared/types.js";

const HEAD_BYTES = 256;
const CHUNK_BYTES = 64 * 1024;
const TITLE_LENGTH = 48;
const MAX_RECENT_FILES = 8;
const MAX_TOUCHED_FILES = 8;
const WORKSPACE_ROOTS = new Set(["projects", "repos", "workspace", "workspaces"]);
const GENERATED_FOLDERS = new Set([".gemini", "brain", "browser_sandbox", "tmp", "temp"]);

type TouchedFileStats = Pick<TouchedFileEntry, "path" | "basename" | "reads" | "writes"> & {
  lastSeenOrder: number;
};

interface TranscriptState {
  byteOffset: number;
  remainder: string;
  lastSize: number;
  lastMtimeMs: number;
  headSignature: Buffer;
  turns: TurnRecord[];
  ledger: SessionLedger;
  modelUsage: Map<string, ModelUsageEntry>;
  latestAssistantText: string | null;
  recentFiles: string[];
  touchedFiles: TouchedFileEntry[];
  touchedFileStats: Map<string, TouchedFileStats>;
  toolCallOrder: number;
  projectName: string | null;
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

function cacheRatioPct(input: number, cacheRead: number): number {
  const total = input + cacheRead;
  return total > 0 ? Math.round((cacheRead / total) * 1000) / 10 : 0;
}

function addUsage(usage: Omit<ModelUsageEntry, "model">, turn: TurnRecord): void {
  usage.turnCount += 1;
  usage.totalInputAdded += turn.inputTokens;
  usage.totalCacheRead += turn.cacheReadTokens;
  usage.totalOutputTokens += turn.outputTokens;
  usage.avgCacheRatioPct = cacheRatioPct(usage.totalInputAdded, usage.totalCacheRead);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function filePath(value: unknown): string | undefined {
  const path = nonEmptyText(value);
  if (path?.startsWith('"') && path.endsWith('"')) {
    try {
      const decoded: unknown = JSON.parse(path);
      if (typeof decoded === "string") return decoded.trim() ? decoded : undefined;
    } catch {
      // Preserve the original path if it only happens to look JSON-quoted.
    }
  }
  return path;
}

function isProjectFolder(folder: string | undefined): folder is string {
  if (!folder || folder.startsWith(".") || folder.endsWith(":")) return false;
  const name = folder.toLowerCase();
  return !WORKSPACE_ROOTS.has(name) && name !== "src" && name !== "users" && name !== "home";
}

export function extractProjectName(recentFiles: readonly string[]): string | null {
  const paths = [...new Set(recentFiles.map((file) => file.trim().replaceAll("\\", "/")))];
  const folders = paths
    .map((path) => path.split(/\/+/).slice(0, -1))
    .filter((parts) =>
      parts.every((part) => part !== ".." && !GENERATED_FOLDERS.has(part.toLowerCase())),
    );

  for (const parts of folders) {
    const root = parts.findIndex((part) => WORKSPACE_ROOTS.has(part.toLowerCase()));
    const project = parts[root + 1];
    if (root >= 0 && isProjectFolder(project)) return project;
  }

  const [first, ...rest] = folders.filter((parts) => parts.some(Boolean));
  if (first && rest.length > 0) {
    let shared: string | null = null;
    for (const [index, part] of first.entries()) {
      if (!rest.every((parts) => parts[index] === part)) break;
      const parent = first[index - 1]?.toLowerCase();
      if (parent !== "users" && parent !== "home" && isProjectFolder(part)) shared = part;
    }
    if (shared) return shared;
  }

  for (const parts of folders) {
    const root = parts.findIndex((part) => part.toLowerCase() === "src");
    const project = parts[root + 1];
    if (root > 0 && isProjectFolder(project)) return project;
  }
  return null;
}

function summarizeTools(calls: unknown[], state: TranscriptState): ToolCallSummary[] {
  const { recentFiles, touchedFileStats } = state;
  const counts = new Map<string, number>();
  for (const call of calls) {
    state.toolCallOrder += 1;
    const tool = asRecord(call);
    const name =
      nonEmptyText(tool?.name) ??
      nonEmptyText(tool?.tool_name) ??
      nonEmptyText(asRecord(tool?.function)?.name);
    if (!name) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);

    const isWrite = name === "write_file" || name === "edit_file";
    if (!isWrite && name !== "read_file") continue;
    const args = asRecord(tool?.args);
    const primaryPath = filePath(args?.Path);
    if (primaryPath) {
      const existing = recentFiles.indexOf(primaryPath);
      if (existing !== -1) recentFiles.splice(existing, 1);
      recentFiles.unshift(primaryPath);
      if (recentFiles.length > MAX_RECENT_FILES) recentFiles.pop();
    }
    const path =
      primaryPath ??
      filePath(args?.path) ??
      filePath(args?.AbsolutePath) ??
      filePath(args?.TargetFile);
    if (!path) continue;

    const normalized = path.replaceAll("\\", "/");
    const key =
      /^[a-zA-Z]:\//.test(normalized) || normalized.startsWith("//") || path.includes("\\")
        ? normalized.toLowerCase()
        : normalized;
    let stats = touchedFileStats.get(key);
    if (!stats) {
      const basename = normalized.slice(normalized.lastIndexOf("/") + 1);
      stats = { path, basename, reads: 0, writes: 0, lastSeenOrder: 0 };
      touchedFileStats.set(key, stats);
    }
    stats.lastSeenOrder = state.toolCallOrder;
    if (isWrite) stats.writes += 1;
    else stats.reads += 1;
  }
  return Array.from(counts, ([name, count]) => ({ name, count })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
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
    state.projectName = extractProjectName(state.recentFiles);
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
          this.state.ledger.compactionCount += 1;
          break;
        case "ERROR_MESSAGE":
          this.state.ledger.errorStepCount += 1;
          break;
        case "PLANNER_RESPONSE":
          this.addTurn(record);
          break;
      }
    }
  }

  private addTurn(record: Record<string, unknown>): void {
    const { ledger, modelUsage, turns } = this.state;
    const assistantText = nonEmptyText(record.content);
    if (assistantText) this.state.latestAssistantText = assistantText.slice(0, 2000);
    const calls: unknown[] = Array.isArray(record.tool_calls) ? record.tool_calls : [];
    const toolCalls = summarizeTools(calls, this.state);

    const inputTokens = tokenCount(record.input_tokens);
    const cacheReadTokens = tokenCount(record.cache_read_tokens);
    if (inputTokens === undefined && cacheReadTokens === undefined) return;

    const totalInputTokens = (inputTokens ?? 0) + (cacheReadTokens ?? 0);
    if (!Number.isFinite(totalInputTokens)) return;
    const cacheRatio = cacheRatioPct(inputTokens ?? 0, cacheReadTokens ?? 0);
    const model = typeof record.model === "string" && record.model ? record.model : "unknown";
    const previous = turns.at(-1);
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
        ledger.compactionCount += 1;
      } else {
        deltaKind = "normal";
      }
    }
    const errorMessage = nonEmptyText(record.error)?.slice(0, 160) ?? null;
    const hasError = record.status === "ERROR" || errorMessage !== null;
    const flags: TurnFlag[] = [];
    if (deltaKind === "compacted") flags.push("compacted");
    if (deltaKind === "model_switch") flags.push("model_switch");
    if (deltaKind === "normal" && deltaTokens !== null && deltaTokens > 20_000) flags.push("spike");
    if (previous && deltaKind !== "compacted" && totalInputTokens >= 10_000 && cacheRatio < 50) {
      flags.push("cache_drop");
    }
    if (hasError) flags.push("error");

    const turn: TurnRecord = {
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
      cacheRatioPct: cacheRatio,
      deltaTokens,
      deltaKind,
      previousModel: previous?.model ?? null,
      toolCalls,
      toolCallCount: calls.length,
      hasError,
      errorMessage,
      flags,
    };
    turns.push(turn);
    addUsage(ledger, turn);
    ledger.totalToolCalls += turn.toolCallCount;
    if (hasError) ledger.errorStepCount += 1;

    let usage = modelUsage.get(model);
    if (!usage) {
      usage = {
        model,
        turnCount: 0,
        totalInputAdded: 0,
        totalCacheRead: 0,
        totalOutputTokens: 0,
        avgCacheRatioPct: 0,
      };
      modelUsage.set(model, usage);
    }
    addUsage(usage, turn);
  }

  private reset(): void {
    this.state = this.emptyState();
    this.decoder = new StringDecoder("utf8");
  }

  private emptyState(): TranscriptState {
    const modelUsage = new Map<string, ModelUsageEntry>();
    const touchedFileStats = new Map<string, TouchedFileStats>();
    return {
      byteOffset: 0,
      remainder: "",
      lastSize: -1,
      lastMtimeMs: -1,
      headSignature: Buffer.alloc(0),
      turns: [],
      ledger: {
        turnCount: 0,
        totalInputAdded: 0,
        totalCacheRead: 0,
        totalOutputTokens: 0,
        avgCacheRatioPct: 0,
        totalToolCalls: 0,
        errorStepCount: 0,
        compactionCount: 0,
        get byModel() {
          // Sort when a snapshot needs the breakdown, without revisiting transcript turns.
          return Array.from(modelUsage.values(), (usage) => ({ ...usage })).sort(
            (a, b) => b.turnCount - a.turnCount || a.model.localeCompare(b.model),
          );
        },
      },
      modelUsage,
      latestAssistantText: null,
      recentFiles: [],
      get touchedFiles(): TouchedFileEntry[] {
        return [...touchedFileStats.values()]
          .sort(
            (a, b) =>
              Number(b.writes > 0) - Number(a.writes > 0) ||
              b.reads + b.writes - (a.reads + a.writes) ||
              b.lastSeenOrder - a.lastSeenOrder ||
              a.path.localeCompare(b.path),
          )
          .slice(0, MAX_TOUCHED_FILES)
          .map(({ path, basename, reads, writes }) => ({
            path,
            basename,
            kind: writes > 0 ? "modified" : "read",
            reads,
            writes,
            totalOps: reads + writes,
          }));
      },
      touchedFileStats,
      toolCallOrder: 0,
      projectName: null,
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
