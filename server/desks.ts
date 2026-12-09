/**
 * Screens: this computer's own, for a window on another device to see and
 * drive — and hollow's desks, for agents.
 *
 * The hands are bangboo's, built into ruri as a helper of its own
 * (desk/main.go, `ruri-desk`, carried in the app's resources): its gateway
 * streams a screen as JPEG frames over a WebSocket and takes the pointer
 * and keys back, with take over and hand back. ruri starts it the first
 * time a window asks for a screen, on a loopback port only it knows, with a
 * master token that never leaves this process, and stops it once nobody
 * has watched for a while.
 *
 * The window never talks to it directly. It asks for a screen on its own
 * socket (`desk_open`) and gets an embed token — good for that one desk —
 * then loads bangboo's <phaethon-desk> element and its stream from ruri's
 * own address, under /desk/. That is ruri's door like everything else: the
 * token on this computer's port, a paired device's key through sharing.
 * Only the element and the stream are passed through; the gateway's other
 * routes are not reachable from a window at all.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as path from "node:path";
import type { Duplex } from "node:stream";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { configPath } from "./configDir.js";
import { DESK_PHONE_SCRIPT, DESK_TOUCH_SCRIPT } from "./deskTouch.js";
import { errorMessage, warn } from "./log.js";
import { screenSession, screenTrouble, type ScreenSession } from "./screenSession.js";

/** How long the gateway stays up once the last screen stopped being watched. */
const IDLE_MS = 10 * 60_000;

/** How long an embed token is good for: a screen left open all day keeps it. */
const EMBED_TTL_S = 12 * 60 * 60;

/** How long the helper is given to start, or answer a question. */
const START_MS = 15_000;

/** One desk tool, as bangboo describes it (MCP's tool shape). */
export interface DeskTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

/** What a desk tool answered (MCP's result shape). */
export interface DeskResult {
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  isError?: boolean;
}

/** How long one desk tool may take: starting a desk boots a VM. */
const TOOL_MS = 5 * 60 * 1000;

/** The one desk that is this computer's own screen. */
export const LOCAL_DESK = "local/desktop";

/** What passes through to the gateway: the element, and a desk's stream
 *  (a plain GET of it is how the element asks why a stream was refused). */
const PASSED = [
  /^\/embed\/phaethon-desk\.js$/,
  // a host and a desk name, neither of them "." or ".."
  /^\/v1\/desks\/(?!\.\.?\/)[^/]+\/(?!\.\.?\/)[^/]+\/stream$/,
];

/** The helper: RURI_DESK (the desktop app sets it to the one in its
 *  resources), else the one `make desk` built beside the source. */
export function deskBinary(): string | undefined {
  const fromEnv = process.env.RURI_DESK;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const up of ["..", "../.."]) {
    const built = path.resolve(here, up, "desk/build/ruri-desk");
    if (fs.existsSync(built)) return built;
  }
  return undefined;
}

/** The path under /desk/ a request is for, if it is one the window may
 *  reach; undefined for anything else. */
export function passedPath(url: string | undefined): string | undefined {
  const raw = url ?? "/";
  if (!raw.startsWith("/desk/")) return undefined;
  const rest = raw.slice("/desk".length);
  const pathname = rest.split("?")[0] ?? "";
  return PASSED.some((p) => p.test(pathname)) ? rest : undefined;
}

export class Desks {
  private child: ChildProcess | undefined;
  private port: number | undefined;
  private starting: Promise<number> | undefined;
  private readonly token = randomBytes(32).toString("base64url");
  /** Desk tools running now: the helper stays up for them. */
  private busy = 0;
  private toolList: DeskTool[] | undefined;
  private idle: NodeJS.Timeout | undefined;
  /** Streams open through ruri right now. */
  private streams = 0;
  /** The screen the running gateway was started for (screenSession.ts). */
  private screenAt: string | undefined;

  /** Whether this ruri carries the helper at all. */
  available(): boolean {
    return deskBinary() !== undefined;
  }

  /** Whether the gateway is up — the screen it shows has been seen to work. */
  running(): boolean {
    return this.port !== undefined && this.child?.exitCode === null;
  }

  /** The helper's pid, while it runs: its own port is never a project's. */
  pids(): number[] {
    return this.child?.pid ? [this.child.pid] : [];
  }

  /** Whether this computer's screen can be seen and driven — and if not,
   *  what is missing, in the system's words. */
  async check(): Promise<{ ok: boolean; error?: string }> {
    const bin = deskBinary();
    if (!bin) return { ok: false, error: "This ruri was built without its screen helper." };
    // the screen as it is now: somebody may have logged in, or out, since
    const session = await screenSession();
    if (session.kind === "none") return { ok: false, error: screenTrouble(session, undefined) };
    const answer = await this.ask(bin, session);
    return answer.ok ? answer : { ok: false, error: screenTrouble(session, answer.error) };
  }

  /** The helper's own `check`, run with the screen's environment. */
  private ask(bin: string, session: ScreenSession): Promise<{ ok: boolean; error?: string }> {
    // its answer is its first line: the process is ended once it has
    // said it, since the screen's frameworks can hold it open after
    return new Promise((resolve) => {
      const child = spawn(bin, ["check"], { env: this.env(session), stdio: ["ignore", "pipe", "pipe"] });
      let said = "";
      const done = (answer: { ok: boolean; error?: string }) => {
        clearTimeout(timer);
        child.kill();
        resolve(answer);
      };
      const timer = setTimeout(
        () => done({ ok: false, error: said || "The screen helper didn't answer." }),
        START_MS,
      );
      child.stderr?.on("data", (chunk: Buffer) => {
        said = chunk.toString("utf8").trim() || said;
      });
      createInterface({ input: child.stdout! }).once("line", (line) => {
        try {
          const answer = JSON.parse(line) as { ok?: boolean; error?: string };
          done({ ok: answer.ok === true, ...(answer.error ? { error: answer.error } : {}) });
        } catch {
          done({ ok: false, error: line });
        }
      });
      child.on("error", (err) => done({ ok: false, error: errorMessage(err) }));
    });
  }

  /** An embed token for one desk — this computer's screen unless said. */
  async embed(desk = LOCAL_DESK): Promise<{ desk: string; token: string }> {
    // a gateway started for another screen (before a login, or for the
    // hosts' desks alone) is started again for this one
    if (
      desk === LOCAL_DESK &&
      this.running() &&
      this.screenAt !== JSON.stringify((await screenSession()).env)
    )
      this.stop();
    const port = await this.ensure();
    const answer = await this.call<{ token?: string; error?: string }>(port, "POST", "/v1/embed", {
      desk,
      ttl_s: EMBED_TTL_S,
    });
    if (!answer.token) throw new Error(answer.error ?? "The screen helper gave no token.");
    this.touch();
    return { desk, token: answer.token };
  }

  /** A request under /desk/: passed to the gateway if it is one the window
   *  may make, refused otherwise. */
  serve(req: http.IncomingMessage, res: http.ServerResponse): void {
    const rest = passedPath(req.url);
    if (!rest || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(404);
      res.end();
      return;
    }
    this.ensure().then(
      (port) => {
        const upstream = http.request(
          { host: "127.0.0.1", port, method: req.method, path: rest, headers: this.headers(req, port) },
          (answer) => {
            // always the whole answer, never kept: a framed screen in the
            // desktop app revalidated its kept copy of the element's script,
            // and the 304 reached the page with no type — refused, the
            // screen stayed blank
            const headers = { ...answer.headers, "cache-control": "no-store" };
            delete headers.etag;
            delete headers["last-modified"];
            res.writeHead(answer.statusCode ?? 502, headers);
            answer.pipe(res);
          },
        );
        upstream.on("error", (err) => {
          if (!res.headersSent) res.writeHead(502);
          res.end(errorMessage(err));
        });
        upstream.end();
      },
      (err: unknown) => {
        res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
        res.end(errorMessage(err));
      },
    );
  }

  /** A desk's stream, already let in at ruri's door: carried to the
   *  gateway as it came, its Host and Origin made the gateway's own. */
  upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const rest = passedPath(req.url);
    if (!rest) return false;
    this.ensure().then(
      (port) => {
        const upstream = net.connect({ host: "127.0.0.1", port }, () => {
          const headers = this.headers(req, port);
          const lines = [`GET ${rest} HTTP/1.1`];
          for (const [name, value] of Object.entries(headers)) {
            for (const v of Array.isArray(value) ? value : [value])
              if (v !== undefined) lines.push(`${name}: ${v}`);
          }
          upstream.write(lines.join("\r\n") + "\r\n\r\n");
          if (head.length) upstream.write(head);
          socket.pipe(upstream);
          upstream.pipe(socket);
        });
        this.streams += 1;
        this.touch();
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          this.streams -= 1;
          this.touch();
          upstream.destroy();
          socket.destroy();
        };
        upstream.on("error", close);
        socket.on("error", close);
        upstream.on("close", close);
        socket.on("close", close);
      },
      (err: unknown) => {
        socket.end(`HTTP/1.1 503 Service Unavailable\r\nconnection: close\r\n\r\n${errorMessage(err)}`);
      },
    );
    return true;
  }

  /** The hosts changed: the gateway read them as it started, so it goes,
   *  and the next screen or tool starts it with the new list. */
  reload(): void {
    if (this.child) this.stop();
  }

  /** Stop the helper — for the server's own close. */
  stop(): void {
    clearTimeout(this.idle);
    this.idle = undefined;
    this.child?.stdin?.end();
    this.child?.kill();
    this.child = undefined;
    this.port = undefined;
    this.starting = undefined;
  }

  /* ── underneath ───────────────────────────────────────────────────── */

  private env(session: ScreenSession): NodeJS.ProcessEnv {
    // hosts and the screen's share live in a folder of ruri's own, not in
    // a bangboo that may or may not be installed beside it; the screen is
    // the one somebody is logged in to (screenSession.ts)
    return {
      ...process.env,
      ...session.env,
      BANGBOO_HOME: configPath("desk"),
      RURI_DESK_TOKEN: this.token,
    };
  }

  /** What goes upstream: the request's own headers, as the gateway's own
   *  page would send them — ruri's key and cookie left behind. */
  private headers(req: http.IncomingMessage, port: number): http.OutgoingHttpHeaders {
    const out: http.OutgoingHttpHeaders = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (
        [
          "host",
          "origin",
          "cookie",
          "x-ruri-token",
          "authorization",
          "referer",
          "if-none-match",
          "if-modified-since",
        ].includes(name)
      )
        continue;
      out[name] = value;
    }
    out.host = `127.0.0.1:${port}`;
    if (req.headers.origin) out.origin = `http://127.0.0.1:${port}`;
    return out;
  }

  /** Once nobody is watching and no tool is running, the helper goes
   *  after a while. */
  private touch(): void {
    clearTimeout(this.idle);
    this.idle = undefined;
    if (this.streams > 0 || this.busy > 0 || !this.child) return;
    this.idle = setTimeout(() => this.stop(), IDLE_MS);
    this.idle.unref();
  }

  /** The gateway's port, starting it if it isn't up. */
  private ensure(): Promise<number> {
    if (this.port !== undefined && this.child && this.child.exitCode === null)
      return Promise.resolve(this.port);
    this.starting ??= this.start().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async start(): Promise<number> {
    const bin = deskBinary();
    if (!bin) throw new Error("This ruri was built without its screen helper.");
    fs.mkdirSync(configPath("desk"), { recursive: true, mode: 0o700 });
    const session = await screenSession();
    return new Promise((resolve, reject) => {
      const child = spawn(bin, ["gateway"], { env: this.env(session), stdio: ["pipe", "pipe", "pipe"] });
      this.screenAt = JSON.stringify(session.env);
      this.child = child;
      const timer = setTimeout(() => {
        reject(new Error("The screen helper didn't start."));
        child.kill();
      }, START_MS);
      const said: string[] = [];
      child.stderr?.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8").trim();
        if (!text) return;
        said.push(text);
        if (said.length > 20) said.shift();
        console.log(`ruri desk: ${text}`);
      });
      const lines = createInterface({ input: child.stdout! });
      lines.once("line", (line) => {
        clearTimeout(timer);
        try {
          const port = (JSON.parse(line) as { port?: number }).port;
          if (!port) throw new Error(line);
          this.port = port;
          resolve(port);
          this.touch();
        } catch (err) {
          reject(new Error(`The screen helper said: ${errorMessage(err)}`));
        }
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (this.child === child) {
          this.child = undefined;
          this.port = undefined;
        }
        if (code) {
          warn("desk", said.at(-1) ?? `exit ${code}`, "the screen helper stopped");
          reject(new Error(said.at(-1) ?? `The screen helper stopped (${code}).`));
        }
      });
    });
  }

  /** Whether agents have anywhere to start a desk: a host registered
   *  (configPath("desk", "hosts.json")) and the helper to reach it. */
  hasHosts(): boolean {
    if (!this.available()) return false;
    try {
      // bangboo's registry: { "hosts": [...] }
      const file = JSON.parse(fs.readFileSync(configPath("desk", "hosts.json"), "utf8")) as {
        hosts?: unknown;
      };
      return Array.isArray(file.hosts) && file.hosts.length > 0;
    } catch {
      return false;
    }
  }

  /** The tools as last read, without waking anything: what a chat starting
   *  is offered. Empty until they have been read once (tools). */
  cachedTools(): DeskTool[] {
    if (this.toolList) return this.toolList;
    try {
      this.toolList = JSON.parse(fs.readFileSync(configPath("desk", "tools.json"), "utf8")) as DeskTool[];
    } catch {
      return [];
    }
    return this.toolList;
  }

  /**
   * The tools an agent drives desks with, as bangboo serves them (MCP's
   * shape). Kept on disk once read, so a chat starting does not wake the
   * helper only to learn what it offers; read again whenever it is up.
   */
  async tools(): Promise<DeskTool[]> {
    if (this.toolList) return this.toolList;
    const file = configPath("desk", "tools.json");
    try {
      this.toolList = JSON.parse(fs.readFileSync(file, "utf8")) as DeskTool[];
      return this.toolList;
    } catch {
      // never read yet: from the helper, below
    }
    const port = await this.ensure();
    const answer = await this.call<DeskTool[] | { tools?: DeskTool[] }>(port, "GET", "/v1/tools");
    const list = Array.isArray(answer) ? answer : (answer.tools ?? []);
    this.toolList = list;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify(list));
    this.touch();
    return list;
  }

  /** Run one desk tool for a chat (`session`: its id, which bangboo keeps
   *  a current desk for). Starts the helper if it is asleep. */
  async callTool(session: string, name: string, args: unknown): Promise<DeskResult> {
    const port = await this.ensure();
    this.busy += 1;
    try {
      return await this.call<DeskResult>(port, "POST", `/v1/call/${encodeURIComponent(name)}`, args ?? {}, {
        headers: { "x-bangboo-session": session },
        timeoutMs: TOOL_MS,
      });
    } finally {
      this.busy -= 1;
      this.touch();
    }
  }

  private call<T>(
    port: number,
    method: string,
    route: string,
    body?: unknown,
    options: { headers?: Record<string, string>; timeoutMs?: number } = {},
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          method,
          path: route,
          timeout: options.timeoutMs ?? START_MS,
          headers: {
            ...options.headers,
            host: `127.0.0.1:${port}`,
            authorization: `Bearer ${this.token}`,
            ...(data
              ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) }
              : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as T);
            } catch (err) {
              reject(err);
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error("The screen helper didn't answer.")));
      req.on("error", reject);
      req.end(data);
    });
  }
}

/** The element's stream attributes from a view's query — fps (1–30, 30
 *  unless asked), max_w and quality, each only as a whole number in range. */
export function streamSettings(query: URLSearchParams): string {
  const pick = (name: string, min: number, max: number, fallback?: number): number | undefined => {
    const raw = query.get(name);
    const n = raw !== null && /^\d+$/.test(raw) ? Number(raw) : undefined;
    return n !== undefined && n >= min && n <= max ? n : fallback;
  };
  const fps = pick("fps", 1, 30, 30);
  const maxW = pick("max_w", 320, 7680);
  const quality = pick("quality", 10, 95);
  return (
    ` fps="${fps}"` +
    (maxW !== undefined ? ` max-w="${maxW}"` : "") +
    (quality !== undefined ? ` quality="${quality}"` : "")
  );
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A screen as a page of its own, for a window on another device showing
 * this computer's in itself (Screen.tsx, through its shell, which adds the
 * device's key to these requests alone): the element, full bleed, with a
 * token minted for it here. Let in only with a key or the token.
 */
export function serveDeskView(desks: Desks, req: http.IncomingMessage, res: http.ServerResponse): void {
  const query = new URL(req.url ?? "/", "http://ruri").searchParams;
  const desk = query.get("desk") || LOCAL_DESK;
  // the stream as the viewer asks for it (a phone: its own width), else at
  // the most frames a second the gateway gives
  const settings = streamSettings(query);
  const page = (body: string, status = 200) => {
    res.writeHead(status, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    });
    res.end(
      `<!doctype html><meta charset="utf-8"><title>${escapeHtml(desk)}</title>` +
        // a phone draws it at its own width, and zooms it itself (deskTouch.ts)
        `<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">` +
        `<style>html,body{margin:0;height:100%;overflow:hidden;background:#000;color:#c9c9cf;font:14px -apple-system,system-ui,sans-serif}` +
        `body{display:grid;place-items:center}phaethon-desk{position:fixed;inset:0;width:100%;height:100%}p{margin:0 24px;text-align:center}</style>` +
        body,
    );
  };
  void (async () => {
    if (desk === LOCAL_DESK && !desks.running()) {
      const check = await desks.check();
      if (!check.ok) return page(`<p>${escapeHtml(check.error ?? "This screen can't be shown.")}</p>`);
    }
    const { token } = await desks.embed(desk);
    page(
      // the element is given its address before its script defines it: one
      // defined first connects at once, without it, to the wrong path
      `<phaethon-desk desk="${escapeHtml(desk)}" token="${escapeHtml(token)}"${settings} controls></phaethon-desk>` +
        `<script>document.querySelector("phaethon-desk").setAttribute("src", location.origin + "/desk")</script>` +
        `<script src="/desk/embed/phaethon-desk.js"></script>` +
        `<script>${DESK_TOUCH_SCRIPT}</script>` +
        `<script>${DESK_PHONE_SCRIPT}</script>`,
    );
  })().catch((err: unknown) => page(`<p>${escapeHtml(errorMessage(err))}</p>`, 503));
}
