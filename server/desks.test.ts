import { describe, expect, test } from "bun:test";
import { streamSettings } from "./desks.js";

describe("a screen's stream settings", () => {
  const of = (q: string) => streamSettings(new URLSearchParams(q));

  test("30 frames a second unless asked, nothing else unless asked", () => {
    expect(of("")).toBe(' fps="30"');
  });

  test("a phone's own width and quality", () => {
    expect(of("fps=24&max_w=1600&quality=60")).toBe(' fps="24" max-w="1600" quality="60"');
  });

  test("anything out of range, or not a whole number, is left to the default", () => {
    expect(of("fps=90&max_w=10&quality=abc")).toBe(' fps="30"');
    expect(of('fps=1"><script>')).toBe(' fps="30"');
  });
});
