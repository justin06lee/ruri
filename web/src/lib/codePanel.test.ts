import { describe, expect, test } from "bun:test";
import type { FileDiff, TranscriptEvent } from "../../../shared/protocol";
import { changedFiles } from "./codePanel";
import { railLabel } from "./railLabel";

const diff = (path: string, added: number, removed: number, created = false): FileDiff => ({
  path,
  added,
  removed,
  hunks: [],
  ...(created ? { created: true } : {}),
});
const tool = (id: string, d?: FileDiff): TranscriptEvent => ({
  kind: "tool",
  id,
  name: "Edit",
  summary: "",
  ts: 0,
  ...(d ? { diff: d } : {}),
});

describe("changedFiles", () => {
  test("a file edited twice is one row, its patches in order and its counts summed", () => {
    const first = diff("a.ts", 3, 1);
    const second = diff("a.ts", 2, 2);
    const files = changedFiles([tool("1", first), tool("2", diff("b.ts", 9, 0, true)), tool("3", second)]);
    expect(files.map((f) => f.path)).toEqual(["a.ts", "b.ts"]);
    expect(files[0]).toMatchObject({ added: 5, removed: 3, created: false });
    expect(files[0]!.diffs).toEqual([first, second]);
    expect(files[1]).toMatchObject({ added: 9, removed: 0, created: true });
  });

  test("tools that changed nothing, and what isn't a tool, count for nothing", () => {
    expect(changedFiles([tool("1"), { kind: "assistant", id: "2", text: "hi", ts: 0 }])).toEqual([]);
  });
});

describe("railLabel", () => {
  test("a prompt is flattened to one line and stripped of <ruri:*> tags", () => {
    expect(railLabel("fix\n\n  the   thing ")).toBe("fix the thing");
    expect(
      railLabel("<ruri:context>160k of 1M tokens used (16%).</ruri:context>\nmake the tooltip crisp"),
    ).toBe("make the tooltip crisp");
  });
  test("a long one is cut cleanly with an ellipsis, an empty one named", () => {
    expect(railLabel("x".repeat(300))).toHaveLength(160);
    expect(railLabel("x".repeat(300)).endsWith("…")).toBe(true);
    expect(railLabel("  ")).toBe("Prompt");
    expect(railLabel("<ruri:context>160k</ruri:context>")).toBe("Prompt");
  });
});
