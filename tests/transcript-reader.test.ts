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
      },
      {
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalInputTokens: 0,
        cacheRatioPct: 0,
        model: "unknown",
        createdAt: state?.lastFileMtimeIso,
      },
    ]);
    expect(state?.parseErrors).toBe(0);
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
      planner(),
      planner(),
    ]);
    appendFileSync(path, "{bad}\n{partial");
    expect(reader.read()).toMatchObject({
      hasCompaction: true,
      parseErrors: 1,
      remainder: "{partial",
    });
    writeFileSync(path, jsonLine(planner({ step_index: 50 })));
    expect(reader.read()).toMatchObject({
      hasCompaction: false,
      pendingCompaction: false,
      parseErrors: 0,
      remainder: "",
      hasUserInput: false,
      firstUserTitle: null,
      turns: [{ stepIndex: 50, deltaKind: "initial" }],
    });
    unlinkSync(path);
    expect(reader.read()).toBeNull();
    writeFileSync(path, jsonLine(planner({ step_index: 51 })));
    expect(reader.read()?.turns).toMatchObject([{ stepIndex: 51, deltaKind: "initial" }]);
  });

  it("reparses a same-size rewrite even when the original header survives", () => {
    const header = { type: "GENERIC", content: "x".repeat(300) };
    const { path, reader } = readerFor([header, planner({ step_index: 10 })]);
    const originalTime = new Date("2026-12-07T10:00:00.000Z");
    utimesSync(path, originalTime, originalTime);
    const originalSize = reader.read()?.lastSize;
    writeFileSync(path, jsonLine(header) + jsonLine(planner({ step_index: 20 })));
    const rewrittenTime = new Date("2026-12-07T11:00:00.000Z");
    utimesSync(path, rewrittenTime, rewrittenTime);
    expect(reader.read()).toMatchObject({ lastSize: originalSize, turns: [{ stepIndex: 20 }] });

    const changedHeader = { type: "GENERIC", content: "y".repeat(300) };
    writeFileSync(path, jsonLine(changedHeader) + jsonLine(planner({ step_index: 30 })));
    utimesSync(path, rewrittenTime, rewrittenTime);
    expect(reader.read()?.turns).toMatchObject([{ stepIndex: 20 }]);
    expect(reader.read(true)?.turns).toMatchObject([{ stepIndex: 30 }]);
  });

  it("reparses a growing rewrite whose header changed", () => {
    const { path, reader } = readerFor([planner({ step_index: 1 })]);
    reader.read();
    writeFileSync(
      path,
      jsonLine(planner({ step_index: 2 })) + jsonLine(planner({ step_index: 3 })),
    );
    expect(reader.read()?.turns).toMatchObject([
      { stepIndex: 2, deltaKind: "initial" },
      { stepIndex: 3, deltaKind: "normal" },
    ]);
  });
});
