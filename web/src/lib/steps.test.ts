import { describe, expect, test } from "bun:test";
import type { TranscriptEvent } from "../../../shared/protocol";
import { hiddenSteps, pieces, RUN_TAIL, RUN_WHOLE } from "./steps";

const tool = (id: string, extra = {}) =>
  ({ kind: "tool", id, name: "Edit", summary: "", ts: 1, ...extra }) as TranscriptEvent;
const said = (id: string) => ({ kind: "assistant", id, text: id, ts: 1 }) as TranscriptEvent;
const tools = (n: number, name: string) => Array.from({ length: n }, (_, i) => tool(`${name}${i}`));

describe("a turn's steps", () => {
  test("an ordinary turn is shown whole, in order", () => {
    const events = [...tools(RUN_WHOLE, "a"), said("x"), ...tools(3, "b"), said("y")];
    const got = pieces(events, false);
    expect(got.every((piece) => piece.kind === "event")).toBe(true);
    expect(got.flatMap((piece) => (piece.kind === "event" ? [piece.event] : piece.events))).toEqual(events);
  });

  test("a turn of fifteen thousand draws a handful, and everything said in it", () => {
    const events = [...tools(9_000, "a"), said("x"), ...tools(6_000, "b"), said("y")];
    const got = pieces(events, false);
    expect(got.map((piece) => piece.kind)).toEqual(["run", "event", "run", "event"]);
    const drawn = got.reduce(
      (n, piece) =>
        n + (piece.kind === "event" ? 1 : piece.events.length - hiddenSteps(piece.events.length, false, 0)),
      0,
    );
    expect(drawn).toBe(2 * RUN_TAIL + 2);
  });

  test("an agent's card is never put away with the steps around it", () => {
    const card = tool("agent", { agent: { key: "k", status: "running" } });
    const got = pieces([...tools(100, "a"), card, ...tools(100, "b")], true);
    expect(got.map((piece) => piece.kind)).toEqual(["run", "event", "run"]);
    // only the run at the end of a turn still going is still going
    expect(got.map((piece) => piece.kind === "run" && piece.live)).toEqual([false, false, true]);
  });

  test("steps arriving fold the older ones away a block at a time", () => {
    const hidden = Array.from({ length: 200 }, (_, i) => hiddenSteps(41 + i, true, 0));
    expect(new Set(hidden)).toEqual(new Set([0, 50, 100, 150, 200]));
  });

  test("opened, they come back, and no further than there are", () => {
    expect(hiddenSteps(300, false, 0)).toBe(290);
    expect(hiddenSteps(300, false, 100)).toBe(190);
    expect(hiddenSteps(300, false, 500)).toBe(0);
  });
});
