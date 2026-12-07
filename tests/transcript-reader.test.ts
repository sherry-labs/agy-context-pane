import { Buffer } from "node:buffer";
import { appendFileSync, readSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { IncrementalTranscriptReader } from "../src/server/transcript-reader.js";
import { jsonLine, planner, tempDirectory, writeTranscript } from "./fixtures.js";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, readSync: vi.fn(fs.readSync) };
});

function readerFor(records: object[] = []) {
  const path = writeTranscript(tempDirectory(), "conversation", records);
  return { path, reader: new IncrementalTranscriptReader(path) };
}

describe("incremental transcript reader", () => {
  it("uses token sums and signed deltas across Gemini, Claude and back", () => {
    const { reader } = readerFor([
      planner({ input_tokens: 2686, cache_read_tokens: 234_373, step_index: 235 }),
      planner({
        model: "claude-opus-5-5-high",
        input_tokens: 280_791,
        cache_read_tokens: 9884,
        step_index: 237,
      }),
      planner({
        model: "claude-opus-5-5-high",
        input_tokens: 8355,
        cache_read_tokens: 287_947,
        step_index: 240,
      }),
      planner({ input_tokens: 6263, cache_read_tokens: 237_060, step_index: 242 }),
    ]);
    expect(reader.read()?.turns).toMatchObject([
      {
        totalInputTokens: 237_059,
        cacheRatioPct: 98.9,
        deltaTokens: null,
        deltaKind: "initial",
        previousModel: null,
        stepIndex: 235,
        outputTokens: 25,
      },
      {
        totalInputTokens: 290_675,
        cacheRatioPct: 3.4,
        deltaTokens: 53_616,
        deltaKind: "model_switch",
        previousModel: "gemini-4-neon-high",
      },
      {
        totalInputTokens: 296_302,
        cacheRatioPct: 97.2,
        deltaTokens: 5627,
        deltaKind: "normal",
        previousModel: "claude-opus-5-5-high",
      },
      {
        totalInputTokens: 243_323,
        cacheRatioPct: 97.4,
        deltaTokens: -52_979,
        deltaKind: "model_switch",
        previousModel: "claude-opus-5-5-high",
      },
    ]);
  });

  it("consumes a checkpoint on the next valid turn even across refreshes and a model switch", () => {
    const { path, reader } = readerFor([
      planner({ input_tokens: 2466, cache_read_tokens: 275_743 }),
      { type: "CHECKPOINT", source: "SYSTEM", status: "DONE" },
      { type: "PLANNER_RESPONSE", status: "ERROR" },
    ]);
    expect(reader.read()).toMatchObject({ hasCompaction: true, pendingCompaction: true });
    const next = planner({
      model: "claude-opus-5-5-high",
      input_tokens: 20_444,
      cache_read_tokens: 0,
    });
    appendFileSync(path, jsonLine(next) + jsonLine(next));
    const state = reader.read();
    expect(state?.turns.map(({ deltaKind }) => deltaKind)).toEqual([
      "initial",
      "compacted",
      "normal",
    ]);
    expect(state).toMatchObject({ hasCompaction: true, pendingCompaction: false });
  });

  it.each([
    [25_000, 10_000, 2000, "compacted"],
    [24_999, 9999, 0, "normal"],
    [25_000, 10_001, 0, "normal"],
    [40_000, 25_000, 0, "normal"],
    [25_000, 10_000, 2001, "normal"],
  ])(
    "classifies a heuristic drop from %i to %i with %i cache tokens",
    (previous, total, cache, kind) => {
      const { reader } = readerFor([
        planner({ input_tokens: previous, cache_read_tokens: 0 }),
        planner({ input_tokens: total - cache, cache_read_tokens: cache }),
      ]);
      expect(reader.read()).toMatchObject({
        turns: [{ deltaKind: "initial" }, { deltaKind: kind, deltaTokens: total - previous }],
        hasCompaction: kind === "compacted",
      });
    },
  );

  it("returns the cache unchanged and reads only the header and appended bytes after growth", () => {
    const { path, reader } = readerFor([{ type: "GENERIC", content: "x".repeat(1024) }, planner()]);
    const initial = reader.read();
    const originalTurn = initial?.turns[0];
    const originalSize = initial?.byteOffset;
    vi.mocked(readSync).mockClear();
    expect(reader.read()).toBe(initial);
    expect(readSync).not.toHaveBeenCalled();

    const appended = jsonLine(planner({ step_index: 2 }));
    appendFileSync(path, appended);
    const updated = reader.read();
    expect(updated?.turns).toHaveLength(2);
    expect(updated?.turns[0]).toBe(originalTurn);
    expect(readSync).toHaveBeenCalledTimes(2);
    expect(readSync).toHaveBeenNthCalledWith(1, expect.any(Number), expect.any(Buffer), 0, 256, 0);
    expect(readSync).toHaveBeenNthCalledWith(
      2,
      expect.any(Number),
      expect.any(Buffer),
      0,
      Buffer.byteLength(appended),
      originalSize,
    );
  });

  it("defers a partial UTF-8 line and preserves the cache while a short file grows", () => {
    const { path, reader } = readerFor([planner()]);
    const originalTurn = reader.read()?.turns[0];
    const title = "修复上下文";
    const line = Buffer.from(jsonLine({ type: "USER_INPUT", content: title }));
    const boundary = line.indexOf(Buffer.from("修")) + 1;
    appendFileSync(path, line.subarray(0, boundary));
    const firstPart = reader.read();
    expect(firstPart?.turns[0]).toBe(originalTurn);
    expect(firstPart).toMatchObject({ firstUserTitle: null, hasUserInput: false, parseErrors: 0 });
    appendFileSync(path, line.subarray(boundary, -1));
    expect(reader.read()).toMatchObject({
      firstUserTitle: null,
      hasUserInput: false,
      parseErrors: 0,
    });
    appendFileSync(path, "\n");
    expect(reader.read()).toMatchObject({
      firstUserTitle: title,
      hasUserInput: true,
      parseErrors: 0,
    });
  });

  it("skips malformed CRLF lines and ignores valid non-record JSON", () => {
    const { path, reader } = readerFor();
    writeFileSync(
      path,
      `{broken\r\nnull\r\n42\r\n{again\r\n${jsonLine(planner()).replace("\n", "\r\n")}`,
    );
    const parsed = reader.read();
    expect(parsed?.turns).toHaveLength(1);
    expect(parsed?.parseErrors).toBe(2);
  });

  it("accepts error turns with valid input counts and normalizes missing or invalid fields", () => {
    const { path, reader } = readerFor([
      planner({
        status: "ERROR",
        input_tokens: undefined,
        cache_read_tokens: 123,
        output_tokens: -1,
      }),
      planner({
        input_tokens: 0,
        cache_read_tokens: -1,
        output_tokens: undefined,
        model: "",
        created_at: undefined,
      }),
      planner({ input_tokens: "15", cache_read_tokens: -1, output_tokens: 500 }),
      { type: "PLANNER_RESPONSE", status: "ERROR" },
    ]);
    appendFileSync(path, '{"type":"PLANNER_RESPONSE","input_tokens":1e999}\n');
    const state = reader.read();
    expect(state?.turns).toMatchObject([
      {
        status: "ERROR",
        inputTokens: 0,
        cacheReadTokens: 123,
        outputTokens: 0,
        totalInputTokens: 123,
        cacheRatioPct: 100,
        hasError: true,
        errorMessage: null,
        flags: ["error"],
      },
      {
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalInputTokens: 0,
        cacheRatioPct: 0,
        model: "unknown",
        createdAt: state?.lastFileMtimeIso,
        toolCalls: [],
        toolCallCount: 0,
        hasError: false,
        errorMessage: null,
        flags: ["model_switch"],
      },
    ]);
    expect(state?.parseErrors).toBe(0);
  });

  it("groups recognized tool names and counts every entry in the raw tool_calls array", () => {
    const { reader } = readerFor([
      planner({
        tool_calls: [
          { name: "read_file", tool_name: "ignored" },
          { tool_name: "read_file" },
          { name: "", function: { name: "edit_file" } },
          { name: "write_file" },
          { name: "edit_file" },
          { function: { name: "edit_file" } },
          { name: "search" },
          { name: " ", tool_name: 42 },
          null,
        ],
      }),
      planner({ tool_calls: { name: "read_file" } }),
    ]);
    expect(reader.read()?.turns).toMatchObject([
      {
        toolCallCount: 9,
        toolCalls: [
          { name: "edit_file", count: 3 },
          { name: "read_file", count: 2 },
          { name: "search", count: 1 },
          { name: "write_file", count: 1 },
        ],
      },
      { toolCallCount: 0, toolCalls: [] },
    ]);
  });

  it("orders anomaly flags and respects spike, cache drop and error boundaries", () => {
    const { reader } = readerFor([
      planner({ input_tokens: 10_000, cache_read_tokens: 0 }),
      planner({ input_tokens: 15_000, cache_read_tokens: 15_000, error: " \n " }),
      planner({ input_tokens: 40_001, cache_read_tokens: 10_000, error: `  ${"x".repeat(200)}  ` }),
      planner({ model: "alternate", input_tokens: 60_000, cache_read_tokens: 0 }),
      { type: "CHECKPOINT" },
      planner({ model: "alternate", input_tokens: 10_000, cache_read_tokens: 0, status: "ERROR" }),
      planner({ model: "alternate", input_tokens: 9999, cache_read_tokens: 0 }),
      planner({ model: "alternate", input_tokens: 10_000, cache_read_tokens: 0 }),
    ]);
    expect(reader.read()?.turns).toMatchObject([
      { flags: [] },
      { deltaTokens: 20_000, cacheRatioPct: 50, flags: [], hasError: false, errorMessage: null },
      { flags: ["spike", "cache_drop", "error"], hasError: true, errorMessage: "x".repeat(160) },
      { flags: ["model_switch", "cache_drop"] },
      { flags: ["compacted", "error"], hasError: true, errorMessage: null },
      { flags: [] },
      { flags: ["cache_drop"] },
    ]);
  });

  it("accumulates all valid turns, errors, and compactions across incremental reads", () => {
    const { path, reader } = readerFor([
      planner({ model: "zeta", tool_calls: [{ name: "read_file" }, { name: "read_file" }] }),
      planner({
        model: "alpha",
        input_tokens: 200,
        cache_read_tokens: 800,
        output_tokens: 10,
        status: "ERROR",
      }),
      { type: "ERROR_MESSAGE", error: "separate error" },
    ]);
    expect(reader.read()?.ledger).toMatchObject({
      turnCount: 2,
      totalToolCalls: 2,
      errorStepCount: 2,
    });

    const remaining = [
      planner({
        model: "zeta",
        input_tokens: 10_000,
        cache_read_tokens: 20_000,
        output_tokens: 5,
        tool_calls: [{ name: "search" }],
      }),
      { type: "CHECKPOINT" },
      { type: "CHECKPOINT" },
      planner({
        model: "zeta",
        input_tokens: 5000,
        cache_read_tokens: 0,
        output_tokens: 0,
        error: "failed",
      }),
      planner({
        model: "zeta",
        input_tokens: 20_000,
        cache_read_tokens: 30_000,
        output_tokens: 20,
      }),
      planner({ model: "zeta", input_tokens: 9000, cache_read_tokens: 1000, output_tokens: 15 }),
      planner({ model: "beta", input_tokens: 0, cache_read_tokens: 0, output_tokens: 0 }),
      { type: "ERROR_MESSAGE" },
    ];
    appendFileSync(path, remaining.map(jsonLine).join(""));
    const state = reader.read();
    expect(state?.turns[5]?.flags).toEqual(["compacted"]);
    expect(state?.ledger).toEqual({
      turnCount: 7,
      totalInputAdded: 44_300,
      totalCacheRead: 52_700,
      totalOutputTokens: 75,
      avgCacheRatioPct: 54.3,
      totalToolCalls: 3,
      errorStepCount: 4,
      compactionCount: 3,
      byModel: [
        {
          model: "zeta",
          turnCount: 5,
          totalInputAdded: 44_100,
          totalCacheRead: 51_900,
          totalOutputTokens: 65,
          avgCacheRatioPct: 54.1,
        },
        {
          model: "alpha",
          turnCount: 1,
          totalInputAdded: 200,
          totalCacheRead: 800,
          totalOutputTokens: 10,
          avgCacheRatioPct: 80,
        },
        {
          model: "beta",
          turnCount: 1,
          totalInputAdded: 0,
          totalCacheRead: 0,
          totalOutputTokens: 0,
          avgCacheRatioPct: 0,
        },
      ],
    });
    expect(reader.read(true)?.ledger.turnCount).toBe(7);
  });

  it("keeps the newest assistant snippet and eight most recently touched unique paths", () => {
    const files = Array.from({ length: 10 }, (_, index) => `D:\\src\\file-${index}.ts`);
    const { path, reader } = readerFor([
      planner({
        content: "  First response  ",
        tool_calls: files.slice(0, 9).map((Path) => ({ name: "read_file", args: { Path } })),
      }),
      planner({
        content: " \n ",
        tool_calls: [{ name: "edit_file", args: { Path: JSON.stringify(files[2]) } }],
      }),
    ]);
    expect(reader.read()).toMatchObject({
      latestAssistantText: "First response",
      recentFiles: [files[2], ...files.slice(3, 9).reverse(), files[1]],
    });
    appendFileSync(
      path,
      jsonLine({
        type: "PLANNER_RESPONSE",
        content: `  ${"a".repeat(2100)}  `,
        tool_calls: [
          { name: "write_file", args: { Path: JSON.stringify(files[9]) } },
          { name: "read_file", args: { Path: 42 } },
          { name: "search", args: { Path: "ignored" } },
        ],
      }),
    );
    expect(reader.read()).toMatchObject({
      latestAssistantText: "a".repeat(2000),
      recentFiles: [files[9], files[2], ...files.slice(3, 9).reverse()],
      ledger: { turnCount: 2, totalToolCalls: 10 },
    });
  });

  it("counts file tools, unwraps their paths, and deduplicates Windows path variants", () => {
    const windowsPath = "D:\\Projects\\Pane\\Main.ts";
    const { reader } = readerFor([
      planner({
        tool_calls: [
          { name: "read_file", args: { Path: JSON.stringify(windowsPath), path: "unused.ts" } },
          { name: "edit_file", args: { path: "d:/projects/pane/main.ts" } },
          { name: "write_file", args: { Path: "  ", AbsolutePath: "D:\\projects/pane/MAIN.ts" } },
          { name: "read_file", args: { TargetFile: "/tmp/Main.ts" } },
          { name: "read_file", args: { Path: "/tmp/main.ts" } },
          { name: "search", args: { Path: "/tmp/ignored.ts" } },
          { name: "edit_file", args: { Path: JSON.stringify("  ") } },
          { name: "read_file", args: { Path: 42 } },
        ],
      }),
    ]);
    expect(reader.read()?.touchedFiles).toEqual([
      {
        path: windowsPath,
        basename: "Main.ts",
        kind: "modified",
        reads: 1,
        writes: 2,
        totalOps: 3,
      },
      { path: "/tmp/main.ts", basename: "main.ts", kind: "read", reads: 1, writes: 0, totalOps: 1 },
      { path: "/tmp/Main.ts", basename: "Main.ts", kind: "read", reads: 1, writes: 0, totalOps: 1 },
    ]);
  });

  it("ranks the top eight by modification, frequency, and latest operation across appends", () => {
    const read = (Path: string) => ({ name: "read_file", args: { Path } });
    const write = (Path: string) => ({ name: "write_file", args: { Path } });
    const others = Array.from({ length: 8 }, (_, index) => `read-${index}.ts`);
    const { path, reader } = readerFor([
      planner({
        tool_calls: [
          write("frequent-write.ts"),
          read("frequent-write.ts"),
          read("frequent-write.ts"),
          write("older-write.ts"),
          write("newer-write.ts"),
          ...Array.from({ length: 4 }, () => read("frequent-read.ts")),
          ...others.map(read),
        ],
      }),
    ]);
    const basenames = () => reader.read()?.touchedFiles.map(({ basename }) => basename);
    expect(basenames()).toEqual([
      "frequent-write.ts",
      "newer-write.ts",
      "older-write.ts",
      "frequent-read.ts",
      ...others.slice(4).reverse(),
    ]);
    appendFileSync(
      path,
      jsonLine({
        type: "PLANNER_RESPONSE",
        tool_calls: [read("older-write.ts"), read("read-0.ts")],
      }),
    );
    expect(basenames()).toEqual([
      "frequent-write.ts",
      "older-write.ts",
      "newer-write.ts",
      "frequent-read.ts",
      "read-0.ts",
      ...others.slice(5).reverse(),
    ]);
    const touched = reader.read(true)?.touchedFiles;
    expect(touched?.[1]).toMatchObject({ reads: 1, writes: 1, totalOps: 2 });
    expect(touched?.[4]).toMatchObject({ reads: 2, writes: 0, totalOps: 2 });
  });

  it("extracts the first usable request, collapses whitespace and caps the title at 48 characters", () => {
    const { reader } = readerFor([
      { type: "USER_INPUT", content: "<USER_REQUEST>  \n </USER_REQUEST>" },
      {
        type: "USER_INPUT",
        content: `metadata<USER_REQUEST>  Fix\t\n ${"界".repeat(50)} </USER_REQUEST>tail`,
      },
      { type: "USER_INPUT", content: "Do not replace the title" },
      planner(),
    ]);
    expect(reader.read()).toMatchObject({
      hasUserInput: true,
      firstUserTitle: `Fix ${"界".repeat(43)}…`,
    });
  });

  it("records system-only transcripts and uses unwrapped slash commands as user titles", () => {
    const { path, reader } = readerFor([{ type: "SYSTEM_MESSAGE" }, planner()]);
    expect(reader.read()).toMatchObject({
      sawSystemMessage: true,
      hasUserInput: false,
      firstUserTitle: null,
    });
    appendFileSync(path, jsonLine({ type: "USER_INPUT", content: " /compact " }));
    expect(reader.read()).toMatchObject({
      sawSystemMessage: true,
      hasUserInput: true,
      firstUserTitle: "/compact",
    });
  });

  it("resets all cached state after truncation and after removal", () => {
    const { path, reader } = readerFor([
      { type: "USER_INPUT", content: "Old title" },
      { type: "CHECKPOINT" },
      { type: "ERROR_MESSAGE" },
      planner({
        model: "old-model",
        content: "Old response",
        tool_calls: [{ name: "read_file", args: { Path: "old.ts" } }],
      }),
      planner(),
    ]);
    appendFileSync(path, "{bad}\n{partial");
    expect(reader.read()).toMatchObject({
      hasCompaction: true,
      parseErrors: 1,
      remainder: "{partial",
      latestAssistantText: "Old response",
      recentFiles: ["old.ts"],
      touchedFiles: [{ path: "old.ts", reads: 1, writes: 0 }],
      ledger: { turnCount: 2, totalToolCalls: 1, errorStepCount: 1, compactionCount: 1 },
    });
    writeFileSync(path, jsonLine(planner({ step_index: 50 })));
    expect(reader.read()).toMatchObject({
      hasCompaction: false,
      pendingCompaction: false,
      parseErrors: 0,
      remainder: "",
      hasUserInput: false,
      firstUserTitle: null,
      latestAssistantText: null,
      recentFiles: [],
      touchedFiles: [],
      ledger: {
        turnCount: 1,
        totalInputAdded: 100,
        totalCacheRead: 900,
        totalOutputTokens: 25,
        totalToolCalls: 0,
        errorStepCount: 0,
        compactionCount: 0,
        byModel: [{ model: "gemini-4-neon-high", turnCount: 1 }],
      },
      turns: [{ stepIndex: 50, deltaKind: "initial" }],
    });
    unlinkSync(path);
    expect(reader.read()).toBeNull();
    writeFileSync(path, jsonLine(planner({ step_index: 51 })));
    expect(reader.read()?.turns).toMatchObject([{ stepIndex: 51, deltaKind: "initial" }]);
  });

  it("reparses a same-size rewrite even when the original header survives", () => {
    const header = { type: "GENERIC", content: "x".repeat(300) };
    const fileTurn = (step_index: number, Path: string) =>
      planner({ step_index, tool_calls: [{ name: "read_file", args: { Path } }] });
    const { path, reader } = readerFor([header, fileTurn(10, "old.ts")]);
    const originalTime = new Date("2026-12-07T10:00:00.000Z");
    utimesSync(path, originalTime, originalTime);
    const originalSize = reader.read()?.lastSize;
    writeFileSync(path, jsonLine(header) + jsonLine(fileTurn(20, "new.ts")));
    const rewrittenTime = new Date("2026-12-07T11:00:00.000Z");
    utimesSync(path, rewrittenTime, rewrittenTime);
    expect(reader.read()).toMatchObject({
      lastSize: originalSize,
      turns: [{ stepIndex: 20 }],
      touchedFiles: [{ path: "new.ts", reads: 1 }],
    });

    const changedHeader = { type: "GENERIC", content: "y".repeat(300) };
    writeFileSync(path, jsonLine(changedHeader) + jsonLine(fileTurn(30, "alt.ts")));
    utimesSync(path, rewrittenTime, rewrittenTime);
    expect(reader.read()?.turns).toMatchObject([{ stepIndex: 20 }]);
    expect(reader.read(true)?.turns).toMatchObject([{ stepIndex: 30 }]);
  });

  it("reparses a growing rewrite whose header changed", () => {
    const { path, reader } = readerFor([
      planner({ step_index: 1, tool_calls: [{ name: "read_file", args: { Path: "old.ts" } }] }),
    ]);
    reader.read();
    writeFileSync(
      path,
      jsonLine(
        planner({ step_index: 2, tool_calls: [{ name: "write_file", args: { Path: "new.ts" } }] }),
      ) + jsonLine(planner({ step_index: 3 })),
    );
    expect(reader.read()).toMatchObject({
      turns: [
        { stepIndex: 2, deltaKind: "initial" },
        { stepIndex: 3, deltaKind: "normal" },
      ],
      ledger: { turnCount: 2, totalToolCalls: 1 },
      recentFiles: ["new.ts"],
      touchedFiles: [{ path: "new.ts", reads: 0, writes: 1 }],
    });
  });
});
