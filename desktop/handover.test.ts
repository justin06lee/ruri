import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execSync } from "node:child_process";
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

  test("a --serve waits while another ruri holds the lock, and goes on when it has gone", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-lock-"));
    // no lock: nothing to wait for
    waitForOtherRuri(dir, () => {});
    // a lock held by a process that is alive, then isn't — not this
    // process's child, as a ruri on the screen isn't the service's
    const pid = Number(execSync("sh -c 'sleep 0.4 >/dev/null 2>&1 & echo $!'", { encoding: "utf8" }).trim());
    fs.symlinkSync(`${os.hostname()}-${pid}`, path.join(dir, "SingletonLock"));
    const said: string[] = [];
    const started = Date.now();
    waitForOtherRuri(dir, (line) => said.push(line), 50);
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(String(pid));
    // a lock left by one that is gone isn't waited on
    waitForOtherRuri(dir, () => {
      throw new Error("waited on a dead holder");
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
