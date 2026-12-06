/**
 * What projects are serving on this computer's ports.
 *
 * A dev server an agent or a terminal started listens on this computer's
 * localhost — which, for a window on another device, is the wrong
 * computer's. So ruri looks: every few seconds while a window is open, the
 * TCP ports this user's programs are listening on, each put down to the
 * project whose folder the program was started in. A window shows the open
 * project's, and one on another device opens a port as its own localhost
 * through the tunnel (server/tunnel.ts, desktop/forwards.ts).
 *
 * The system is asked, not the processes ruri started: a server a terminal
 * outside ruri started in the project is the project's too. macOS answers
 * through lsof; Linux through ss, with each program's folder from /proc.
 */
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { OpenPort } from "../shared/protocol.js";
import { warn } from "./log.js";

/** How often the ports are looked at while a window is open. */
const LOOK_MS = 3_000;

/** How long the system is given to answer. */
const ASK_MS = 2_500;

/** A program listening: its pid, its name, the port. */
export interface Listener {
  pid: number;
  command: string;
  port: number;
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: ASK_MS, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      // lsof exits 1 when it found nothing, with nothing to say
      resolve(err && !stdout ? "" : stdout);
    });
  });
}

/** The port at the end of an address as lsof or ss writes it:
 *  `*:3000`, `127.0.0.1:5173`, `[::1]:5173`. */
export function portOf(address: string): number | undefined {
  const match = /:(\d+)$/.exec(address.trim());
  const port = match ? Number(match[1]) : NaN;
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
}

/** lsof's -F output (`p<pid>`, `c<command>`, `n<address>` lines), as
 *  listeners: one per pid and port. */
export function parseLsof(text: string): Listener[] {
  const out: Listener[] = [];
  const seen = new Set<string>();
  let pid = 0;
  let command = "";
  for (const line of text.split("\n")) {
    const tag = line[0];
    const value = line.slice(1);
    if (tag === "p") {
      pid = Number(value);
      command = "";
    } else if (tag === "c") command = value;
    else if (tag === "n" && pid) {
      const port = portOf(value);
      if (port === undefined || seen.has(`${pid}:${port}`)) continue;
      seen.add(`${pid}:${port}`);
      out.push({ pid, command, port });
    }
  }
  return out;
}

/** `ss -ltnpH` lines, as listeners: the local address is the fourth
 *  column, and each program on it is `("name",pid=N,fd=M)`. */
export function parseSs(text: string): Listener[] {
  const out: Listener[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const columns = line.trim().split(/\s+/);
    const port = columns[3] ? portOf(columns[3]) : undefined;
    if (port === undefined) continue;
    for (const m of line.matchAll(/\("([^"]*)",pid=(\d+)/g)) {
      const pid = Number(m[2]);
      if (seen.has(`${pid}:${port}`)) continue;
      seen.add(`${pid}:${port}`);
      out.push({ pid, command: m[1] ?? "", port });
    }
  }
  return out;
}

/** The folder each pid was started in, as lsof -d cwd -F tells it. */
export function parseCwds(text: string): Map<number, string> {
  const out = new Map<number, string>();
  let pid = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n") && pid) out.set(pid, line.slice(1));
  }
  return out;
}

/** This user's programs listening on TCP, with the folder each is in. */
async function listeners(): Promise<Array<Listener & { cwd?: string }>> {
  if (process.platform === "linux") {
    const found = parseSs(await run("ss", ["-ltnpH"]));
    return found.map((l) => {
      try {
        return { ...l, cwd: fs.readlinkSync(`/proc/${l.pid}/cwd`) };
      } catch {
        return l;
      }
    });
  }
  const uid = String(os.userInfo().uid);
  const found = parseLsof(await run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-a", "-u", uid, "-Fpcn"]));
  if (!found.length) return [];
  const pids = [...new Set(found.map((l) => l.pid))].join(",");
  const cwds = parseCwds(await run("lsof", ["-a", "-p", pids, "-d", "cwd", "-Fpn"]));
  return found.map((l) => ({ ...l, cwd: cwds.get(l.pid) }));
}

/** The project a folder is in: the deepest whose folder holds it. */
export function projectFor(
  cwd: string | undefined,
  projects: Array<{ id: string; path?: string }>,
): string | undefined {
  if (!cwd) return undefined;
  let best: { id: string; length: number } | undefined;
  for (const p of projects) {
    if (!p.path) continue;
    const root = path.resolve(p.path);
    if (cwd !== root && !cwd.startsWith(root + path.sep)) continue;
    if (!best || root.length > best.length) best = { id: p.id, length: root.length };
  }
  return best?.id;
}

/** Ports as windows see them: in projects, not ruri's own, each once. */
export function openPorts(
  found: Array<Listener & { cwd?: string }>,
  projects: Array<{ id: string; path?: string }>,
  ownPids: Set<number>,
  ownPorts: Set<number>,
): OpenPort[] {
  const out: OpenPort[] = [];
  const seen = new Set<number>();
  for (const l of found) {
    // below 1024 is the system's: nothing a project serves, and nothing a
    // device could take as its own localhost without being root
    if (l.port < 1024 || ownPids.has(l.pid) || ownPorts.has(l.port) || seen.has(l.port)) continue;
    const projectId = projectFor(l.cwd, projects);
    if (!projectId) continue;
    seen.add(l.port);
    out.push({ port: l.port, projectId, command: l.command });
  }
  return out.sort((a, b) => a.port - b.port);
}

export interface PortWatchHooks {
  projects(): Array<{ id: string; path?: string }>;
  /** Whether any window is open to show them to. */
  watched(): boolean;
  /** Ports and programs that are ruri's own, never shown. */
  own(): { pids: number[]; ports: number[] };
  changed(ports: OpenPort[]): void;
}

/** A folder as the system names it, links followed: what lsof and /proc
 *  report a program's folder as (/tmp is /private/tmp on macOS). The
 *  folder as given when it can't be read. */
export function realFolder(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}

export class PortWatch {
  private ports: OpenPort[] = [];
  /** Each project folder's real path, as last worked out. */
  private readonly real = new Map<string, string>();
  private timer: NodeJS.Timeout | undefined;
  private looking = false;

  constructor(private readonly hooks: PortWatchHooks) {}

  current(): OpenPort[] {
    return this.ports;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.look(), LOOK_MS);
    this.timer.unref();
    void this.look();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Look now; windows hear of it when something changed. */
  async look(): Promise<void> {
    if (this.looking || !this.hooks.watched()) return;
    this.looking = true;
    try {
      const own = this.hooks.own();
      const projects = this.hooks.projects().map((p) => {
        if (!p.path) return p;
        let real = this.real.get(p.path);
        if (real === undefined) {
          real = realFolder(p.path);
          this.real.set(p.path, real);
        }
        return { ...p, path: real };
      });
      const next = openPorts(
        await listeners(),
        projects,
        new Set([process.pid, ...own.pids]),
        new Set(own.ports),
      );
      if (JSON.stringify(next) !== JSON.stringify(this.ports)) {
        this.ports = next;
        this.hooks.changed(next);
      }
    } catch (err) {
      warn("ports", err, "looking at what is listening");
    } finally {
      this.looking = false;
    }
  }
}
