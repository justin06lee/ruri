import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";
import { handoverArgs, lockHolder, waitForOtherRuri } from "./handover.js";

describe("handing a screenless ruri over to one on the screen", () => {
  test("the ruri taking over is not told to serve, nor to draw nowhere", () => {
    expect(handoverArgs(["--serve", "--ozone-platform=headless"])).toEqual([]);
    expect(handoverArgs(["--ozone-platform=x11", "--enable-logging"])).toEqual(["--enable-logging"]);
    expect(handoverArgs(["--enable-logging"])).toEqual(["--enable-logging"]);
  });

  test("the lock's holder is read from where its link points", () => {
    expect(lockHolder("tenet-3561712")).toBe(3561712);
    expect(lockHolder("my-host-name-42")).toBe(42);
    expect(lockHolder("tenet-")).toBe(0);
    expect(lockHolder("nonsense")).toBe(0);
  });

  test("a --serve waits while another ruri holds the lock, and goes on when it has gone", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-lock-"));
    // no lock: nothing to wait for
    await waitForOtherRuri(dir, () => {});
    // a lock held by a process that is alive, then isn't
    const other = spawn("sleep", ["0.4"]);
    fs.symlinkSync(`${os.hostname()}-${other.pid}`, path.join(dir, "SingletonLock"));
    const said: string[] = [];
    const started = Date.now();
    const exited = new Promise((resolve) => other.on("exit", resolve));
    await waitForOtherRuri(dir, (line) => said.push(line), 50);
    await exited;
    expect(Date.now() - started).toBeGreaterThanOrEqual(300);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(String(other.pid));
    // a lock left by one that is gone isn't waited on
    await waitForOtherRuri(dir, () => {
      throw new Error("waited on a dead holder");
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
