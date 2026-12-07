/**
 * Desks on this Mac: hollow run here, under Apple's Virtualization
 * framework, when the user has turned it on in Settings → Devices.
 *
 * It costs nothing while no agent needs a desk: hollow is started when an
 * agent asks for a desk here (wakeFor, from server/deskMcp.ts), and stopped
 * a few minutes after its last desk is gone. Desks themselves stop after
 * ten idle minutes (hollow's --idle). hollow lives as long as ruri holds its
 * stdin, so ruri going takes it and its desks along.
 *
 * It is a desk host like any other to the agents' tools: registered with
 * bangboo under this machine's name at a loopback address, which bangboo
 * takes only from a code naming this very machine.
 */
import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { configPath } from "./configDir.js";
import { addDeskHost, removeDeskHost } from "./deskHosts.js";
import { deskBinary } from "./desks.js";
import { errorMessage, warn } from "./log.js";

/** The pref that turns desks on this Mac on. */
export const LOCAL_DESKS_PREF = "ruri-desk-local";

/** Where this Mac's hollow listens: loopback only. */
const PORT = 7071;

/** How long hollow stays up once it has no desks, and how often it's asked. */
const IDLE_MS = 5 * 60_000;
const CHECK_MS = 60_000;

/** How long hollow is given to answer after it starts. */
const START_MS = 20_000;

interface Status {
  desks: number;
  images?: Array<{ os: string; state: string; progress?: string; error?: string }>;
}

/** This machine's name as bangboo knows it: its hostname, short. */
export function localHostName(): string {
  return os.hostname().split(".")[0] ?? os.hostname();
}

/** hollow for this Mac, beside the desk helper; Macs on Apple silicon only. */
export function hollowMacBinary(): string | undefined {
  if (process.platform !== "darwin" || process.arch !== "arm64") return undefined;
  const helper = deskBinary();
  if (!helper) return undefined;
  const beside = path.join(path.dirname(helper), "hollow");
  return fs.existsSync(beside) ? beside : undefined;
}

export class LocalDesks {
  private child: ChildProcess | undefined;
  private starting: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private idleSince: number | undefined;

  constructor(
    private readonly isOn: () => boolean,
    /** The hosts changed: the gateway reads them again (Desks.reload). */
    private readonly hostsChanged: () => void,
  ) {}

  available(): boolean {
    return hollowMacBinary() !== undefined;
  }

  on(): boolean {
    return this.available() && this.isOn();
  }

  running(): boolean {
    return this.child !== undefined && this.child.exitCode === null;
  }

  name(): string {
    return localHostName();
  }

  private dir(): string {
    return configPath("desk", "hollow");
  }

  /** Turned on: started, registered, its image built if it has none.
   *  Turned off: stopped and forgotten; its image stays for next time. */
  async set(on: boolean): Promise<void> {
    if (!on) {
      this.stop();
      await removeDeskHost(this.name()).catch(() => {});
      this.hostsChanged();
      return;
    }
    await this.ensure();
    const token = fs.readFileSync(path.join(this.dir(), "token"), "utf8").trim();
    const url = `http://127.0.0.1:${PORT}`;
    // a connect code as hollow writes them: loopback, naming this machine
    const code = `hollow1-${Buffer.from(JSON.stringify({ u: url, us: [url], t: token, n: this.name() })).toString("base64url")}`;
    await addDeskHost(code, this.name());
    this.hostsChanged();
    const status = await this.status();
    const linux = status.images?.find((i) => i.os === "linux");
    if (!linux || linux.state === "missing" || linux.state === "failed")
      await this.request("POST", "/v1/images/linux/pull").catch((err: unknown) =>
        warn("desks", err, "building this Mac's desk image"),
      );
  }

  /**
   * Before a desk tool runs: hollow woken if this call may want a desk on
   * this Mac — a new desk with no host named (or this one named, or this
   * one the user's choice), or a desk of this Mac's.
   */
  async wakeFor(tool: string, args: unknown, preferred: string | undefined): Promise<void> {
    if (!this.on()) return;
    if (this.running()) {
      this.idleSince = undefined;
      return;
    }
    const a = (args ?? {}) as { host?: unknown; desk?: unknown };
    const host = typeof a.host === "string" && a.host ? a.host : preferred;
    const mine =
      (tool === "desk_new" && (!host || host === this.name())) ||
      (typeof a.desk === "string" && a.desk.startsWith(`${this.name()}/`));
    if (mine) await this.ensure();
  }

  /** hollow up and answering, started if it isn't. */
  ensure(): Promise<void> {
    if (this.running()) return Promise.resolve();
    this.starting ??= this.start().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.idleSince = undefined;
    const child = this.child;
    this.child = undefined;
    if (child) {
      // stdin closing is hollow's word to stop its desks and go
      child.stdin?.end();
      setTimeout(() => child.exitCode === null && child.kill(), 15_000).unref();
    }
  }

  private async start(): Promise<void> {
    const bin = hollowMacBinary();
    if (!bin) throw new Error("This ruri has no hollow for this Mac.");
    fs.mkdirSync(this.dir(), { recursive: true, mode: 0o700 });
    console.log("ruri desks: starting this Mac's desk host");
    const child = spawn(
      bin,
      [
        "serve",
        "--addr",
        `127.0.0.1:${PORT}`,
        "--state",
        this.dir(),
        "--idle",
        "10m",
        "--quiet",
        "--with-stdin",
      ],
      { stdio: ["pipe", "ignore", "pipe"] },
    );
    this.child = child;
    let said = "";
    child.stderr?.on("data", (c: Buffer) => {
      said = c.toString("utf8").trim() || said;
      if (said) console.log(`ruri desks: hollow: ${said}`);
    });
    child.on("exit", (code) => {
      if (this.child === child) {
        this.child = undefined;
        clearInterval(this.timer);
        this.timer = undefined;
      }
      if (code) warn("desks", said || `exit ${code}`, "this Mac's desk host stopped");
    });
    const deadline = Date.now() + START_MS;
    for (;;) {
      if (child.exitCode !== null) throw new Error(said || "This Mac's desk host didn't start.");
      try {
        await this.status();
        break;
      } catch {
        if (Date.now() > deadline) {
          this.stop();
          throw new Error("This Mac's desk host didn't answer.");
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    // asked now and then while it runs; gone once it has had nothing to do
    this.timer = setInterval(() => void this.check(), CHECK_MS);
    this.timer.unref();
  }

  private async check(): Promise<void> {
    try {
      const status = await this.status();
      const building = status.images?.some((i) => i.state === "pulling" || i.state === "provisioning");
      if (status.desks > 0 || building) {
        this.idleSince = undefined;
        return;
      }
      this.idleSince ??= Date.now();
      if (Date.now() - this.idleSince >= IDLE_MS) {
        console.log("ruri desks: this Mac's desk host has nothing to do; stopping it");
        this.stop();
      }
    } catch (err) {
      warn("desks", errorMessage(err), "asking this Mac's desk host");
    }
  }

  status(): Promise<Status> {
    return this.request("GET", "/v1/status") as Promise<Status>;
  }

  private request(method: string, route: string): Promise<unknown> {
    let token = "";
    try {
      token = fs.readFileSync(path.join(this.dir(), "token"), "utf8").trim();
    } catch {
      return Promise.reject(new Error("no token yet"));
    }
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: PORT,
          method,
          path: route,
          timeout: 5000,
          headers: { authorization: `Bearer ${token}` },
        },
        (res) => {
          let body = "";
          res.on("data", (c: Buffer) => (body += c.toString("utf8")));
          res.on("end", () => {
            if ((res.statusCode ?? 500) >= 400) return reject(new Error(body || `HTTP ${res.statusCode}`));
            try {
              resolve(JSON.parse(body || "{}"));
            } catch (err) {
              reject(err as Error);
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error("timed out")));
      req.on("error", reject);
      req.end();
    });
  }
}
