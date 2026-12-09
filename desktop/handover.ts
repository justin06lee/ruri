/**
 * A Linux computer serving with no screen (`ruri --serve`, a systemd user
 * service) and the ruri somebody then opens on its screen.
 *
 * Only one ruri runs at a time. The one opened on the screen finds the
 * service holding the lock and hands it its screen; the service starts
 * itself again with that screen and steps aside (desktop/main.ts,
 * second-instance). Two things went wrong there:
 *
 * - The new one was started with the service's own arguments, the
 *   `--ozone-platform=headless` it had added to itself among them. Given a
 *   screen but told to draw nowhere, it made a framed window, whose frame
 *   needs GTK, which headless never loads: SIGSEGV at address 0.
 * - The service stepped aside with a clean exit, so systemd's
 *   Restart=on-failure never brought it back, and when the ruri on the
 *   screen went (closed, crashed, a logout) nothing served the computer.
 *
 * So the handover starts the new one without `--serve` or any ozone
 * platform, the service steps aside with HANDOVER_EXIT (systemd starts it
 * again), and a `--serve` that finds another ruri holding the lock waits
 * for it to go and then serves, rather than quitting.
 */
import * as fs from "node:fs";
import * as path from "node:path";

/** The service's exit when it hands the computer to a ruri on its screen:
 *  not 0, so that Restart=on-failure starts it again to wait its turn. */
export const HANDOVER_EXIT = 75;

/** The arguments the ruri taking over is started with: the service's, less
 *  what made it a service with no screen. */
export function handoverArgs(argv: readonly string[]): string[] {
  return argv.filter((a) => a !== "--serve" && !a.startsWith("--ozone-platform"));
}

/** The pid holding Chromium's single-instance lock, from where its
 *  SingletonLock link points ("<hostname>-<pid>"), or 0 when it is none. */
export function lockHolder(target: string): number {
  const pid = Number(target.slice(target.lastIndexOf("-") + 1));
  return Number.isInteger(pid) && pid > 0 ? pid : 0;
}

/** Whether a process is alive: one of another user's is (EPERM). */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Wait while another ruri holds this computer's lock (one opened on its
 * screen), checking every few seconds, and return once it has gone. Read
 * from the lock's link rather than by asking for the lock, which would tell
 * that ruri each time that another had started.
 *
 * Synchronous on purpose, sleeping without spinning (Atomics.wait): it runs
 * before Electron is ready, and an await would let Electron become ready
 * underneath it — after which what must come before ready (turning the GPU
 * off, for one) throws, and the ruri that waited serves nothing. Held here,
 * a waiting ruri is a sleeping process and no more.
 */
export function waitForOtherRuri(userData: string, said: (line: string) => void, every = 3000): void {
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  let told = false;
  for (;;) {
    let target: string;
    try {
      target = fs.readlinkSync(path.join(userData, "SingletonLock"));
    } catch {
      return;
    }
    const pid = lockHolder(target);
    if (!pid || pid === process.pid || !alive(pid)) return;
    if (!told) {
      said(`ruri is open on this computer's screen (pid ${pid}); serving again when it closes`);
      told = true;
    }
    Atomics.wait(sleeper, 0, 0, every);
  }
}
