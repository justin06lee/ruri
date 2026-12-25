import { describe, expect, test } from "bun:test";
import { writable } from "./clients.js";
import type { ClientConn } from "./context.js";

const MB = 1024 * 1024;

function socket() {
  const it = { readyState: 1, bufferedAmount: 0, closed: false, terminate: () => void (it.closed = true) };
  return { it, conn: it as unknown as ClientConn };
}

/**
 * A chat's transcript can be bigger than what marks a window as gone. The
 * next word sent to anybody closed the window that had just opened one; it
 * came back, asked again, and was closed again.
 */
describe("a window with a lot queued on it", () => {
  test("opening a 26 MB chat does not close it", () => {
    const { it, conn } = socket();
    it.bufferedAmount = 26 * MB;
    for (let i = 0; i < 50; i++) {
      it.bufferedAmount += 200;
      expect(writable(conn, 1_000 + i * 50)).toBe(true);
    }
    it.bufferedAmount = 0;
    expect(writable(conn, 60_000)).toBe(true);
    expect(it.closed).toBe(false);
  });

  test("one that takes nothing for half a minute is gone", () => {
    const { it, conn } = socket();
    it.bufferedAmount = 26 * MB;
    expect(writable(conn, 0)).toBe(true);
    expect(writable(conn, 29_000)).toBe(true);
    expect(writable(conn, 31_000)).toBe(false);
    expect(it.closed).toBe(true);
  });

  test("a slow one that keeps taking some is left alone", () => {
    const { it, conn } = socket();
    for (let i = 0; i < 9; i++) {
      it.bufferedAmount = (26 - 2 * i) * MB;
      expect(writable(conn, i * 20_000)).toBe(true);
    }
    expect(it.closed).toBe(false);
  });

  test("one that only piles up is closed before it takes the process with it", () => {
    const { it, conn } = socket();
    it.bufferedAmount = 9 * MB;
    expect(writable(conn, 0)).toBe(true);
    it.bufferedAmount = 80 * MB;
    expect(writable(conn, 1_000)).toBe(false);
    expect(it.closed).toBe(true);
  });
});
