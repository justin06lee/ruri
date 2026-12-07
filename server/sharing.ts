/**
 * Other devices, using this computer.
 *
 * ruri's own window talks to the server on 127.0.0.1, and nothing else may.
 * Sharing opens a second door, on every network this computer is on — a
 * LAN, a tailnet, whatever carries packets — so a laptop or a small
 * board can run its chats here, on this machine's processor and memory, and
 * be nothing but a window itself.
 *
 * That door is TLS with a certificate of ruri's own (server/tlsCert.ts),
 * which a paired device pins, so the line is private on any network and
 * nothing in the middle can pass for this computer. Behind it, every
 * request and every socket shows a device key — kept here only as a hash,
 * taken back without touching anyone else's. A device gets its key one of
 * three ways: by proving the six words of an invite (server/invite.ts says
 * how, without the words ever crossing the wire); over SSH, where the
 * login is the proof and the device's shell asks this computer's own port
 * for a key directly (pairDirect, desktop/sshSetup.ts); or, a phone, by
 * scanning a QR code whose certificate fingerprint it pins before it hands
 * back the code's one-time ticket (phoneCode, pairTicket) — for a key that
 * reads the status alone (scope "status"). Devices on the same
 * LAN find it by a broadcast it answers; ones on the tailnet, from
 * Tailscale's own list of machines (server/tailnet.ts).
 *
 * What comes in through it is served exactly as the local window is — the
 * same routes (server/routes.ts), the same socket (server/socket.ts) — with
 * the window marked as another device's (Clients.seats), so the things that
 * only make sense in front of this screen (its folder dialog, macOS's
 * grants, carrying its window) are not offered to it.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import * as dgram from "node:dgram";
import * as fs from "node:fs";
import type * as http from "node:http";
import * as https from "node:https";
import * as os from "node:os";
import { renderSVG } from "uqr";
import type { WebSocketServer } from "ws";
import type { DeviceScope, SharedDevice, SharingInfo } from "../shared/protocol.js";
import { writeJsonAtomic, writeTextAtomic } from "./atomic.js";
import { passedPath } from "./desks.js";
import { configPath } from "./configDir.js";
import { macsMatch, makeWords, nonce, pairMac, wordsKey } from "./invite.js";
import { errorMessage, isMissing, warn } from "./log.js";
import { fingerprint, identityHolds, makeIdentity, type TlsIdentity } from "./tlsCert.js";

/** The port sharing asks for first. Once it has one it keeps it — every
 *  paired device knows this computer by it. */
export const SHARING_PORT = 7775;

/** The UDP port a device's broadcast asks "is ruri here?" on, and what it
 *  asks — the same on every computer, whatever port sharing has. */
export const DISCOVERY_PORT = 7775;
export const DISCOVERY_ASK = "ruri?1";

/** How long an invite lets a device in for. */
const INVITE_MS = 15 * 60_000;

/** Invites open at once; the oldest goes when another is made. */
const OPEN_INVITES = 5;

/** How long a phone's code lets it in for, and how many are open at once
 *  — the oldest goes when another is made. */
const TICKET_MS = 15 * 60_000;
const OPEN_TICKETS = 5;

/** Wrong proofs an invite takes before it is put away. */
const INVITE_MISSES = 5;

/** How long a device has between hello and proof. */
const HELLO_MS = 2 * 60_000;

/** Wrong proofs allowed a minute before pairing is turned away for a while. */
const PAIR_FAILURES_PER_MINUTE = 20;

/** The cookie a device's key rides in, for what a page loads by itself
 *  (images, audio, the PDF viewer) that cannot carry a header. */
const COOKIE = "ruri_device";

interface StoredDevice {
  id: string;
  name: string;
  pairedAt: number;
  lastSeen?: number;
  /** sha256 of its key, hex: the key itself is only ever on the device. */
  keyHash: string;
  /** What its key may reach, when that is less than everything. */
  scope?: DeviceScope;
}

interface Stored {
  on: boolean;
  port?: number;
  devices: StoredDevice[];
}

/** What a newly paired device is given: its key, and how to find and
 *  trust this computer from now on. */
export interface Pairing {
  ok: true;
  deviceId: string;
  key: string;
  name: string;
  addresses: string[];
  port: number;
  fingerprint: string;
}

/** An open invite: its words' key (never the words), until when, and how
 *  many wrong proofs it has had. */
interface OpenInvite {
  key: Buffer;
  expires: number;
  misses: number;
}

/** An open phone code: its ticket's hash (never the ticket), until when. */
interface OpenTicket {
  hash: Buffer;
  expires: number;
}

/** What "Pair a phone" shows: the code's link, drawn as a QR code (SVG),
 *  and until when it lets a phone in. */
export interface PhoneCode {
  link: string;
  qr: string;
  expires: number;
  name: string;
}

/** A tailnet's address (100.64.0.0/10): the one that reaches this
 *  computer from anywhere. */
function tailnet(address: string): boolean {
  const [a, b] = address.split(".").map(Number);
  return a === 100 && b !== undefined && b >= 64 && b <= 127;
}

/**
 * What a phone's QR code says (agreed with the iPhone app, ios/): a ruri://
 * link, so the Camera opens the app — the Mac's name, the door's port, its
 * certificate's fingerprint to pin, the one-time ticket and when it runs
 * out (epoch seconds), and where to look for it: tailnet addresses first,
 * then the LAN's, then names. The phone tries them all, keeps the first
 * whose certificate is the one pinned, and only then sends the ticket
 * (POST /pair/ticket).
 */
export function pairLink(code: {
  name: string;
  port: number;
  fingerprint: string;
  ticket: string;
  expires: number;
  addresses: string[];
}): string {
  const ip = (a: string) => /^\d+\.\d+\.\d+\.\d+$/.test(a);
  const rank = (a: string) => (tailnet(a) ? 0 : ip(a) ? 1 : 2);
  const addresses = [...code.addresses].sort((a, b) => rank(a) - rank(b));
  const pairs: Array<[string, string]> = [
    ["v", "1"],
    ["name", code.name],
    ["port", String(code.port)],
    ["fp", code.fingerprint],
    ["ticket", code.ticket],
    ["exp", String(Math.floor(code.expires / 1000))],
    ...addresses.map((a): [string, string] => ["addr", a]),
  ];
  // %20, never "+": Foundation reads a "+" in a query as itself
  return `ruri://pair?${pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** Which device a window that came in through sharing belongs to. */
export interface Seat {
  deviceId: string;
  name: string;
  scope?: DeviceScope;
}

/** What a key scoped to the status may reach — nothing else, the socket
 *  included (docs/mobile-app.md). */
const STATUS_PATHS = new Set(["/status", "/status/live"]);
/** A phone's: the status, and its chats' conversations and sending into
 *  them (server/phoneChat.ts). */
const PHONE_PATHS = new Set([
  ...STATUS_PATHS,
  "/chat",
  "/chat/live",
  "/chat/send",
  "/chat/queue",
  "/chat/stop",
  "/chat/draft",
  "/chat/earlier",
  "/chat/running",
  "/chat/answer",
  "/sidebar",
  "/project/account",
  "/chat/account",
  "/chat/model",
  "/phone/push",
  "/phone/push/settings",
]);
const SCOPE_PATHS: Record<DeviceScope, Set<string>> = { status: STATUS_PATHS, phone: PHONE_PATHS };

/** What a phone reads of this computer's screens (server/desks.ts): which
 *  there are, one as a page, and that page's element and stream — seen
 *  and driven, as the window on another computer does. */
export function phoneScreenPath(pathname: string): boolean {
  return pathname === "/desk/screens" || pathname === "/desk/view" || passedPath(pathname) !== undefined;
}

/** A scope as a request names it: none, or one ruri knows — or undefined
 *  for one it doesn't, which is refused rather than taken as everything. */
export function readScope(raw: unknown): { scope?: DeviceScope } | undefined {
  if (raw === undefined || raw === null || raw === "") return {};
  return raw === "status" || raw === "phone" ? { scope: raw } : undefined;
}

/** What sharing needs of the rest of the server. */
export interface SharingHooks {
  /** Serve a request the door has let in, as the local window's would be. */
  serve(req: http.IncomingMessage, res: http.ServerResponse): void;
  /** The socket server on this door (server/socket.ts). */
  sockets(server: https.Server): WebSocketServer;
  /** Close every window this device has open. */
  closeDevice(deviceId: string): void;
  /** Sharing changed. */
  changed(info: SharingInfo): void;
  /** A phone's notifications: its token and settings (server/phonePush.ts). */
  push?(req: http.IncomingMessage, res: http.ServerResponse, deviceId: string): void;
}

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");
const hashTicket = (ticket: string) => createHash("sha256").update(ticket).digest();

/** A device's name, as it gave it: one line, not too long. */
function cleanName(raw: unknown): string {
  const text = typeof raw === "string" ? raw.replace(/\p{Cc}/gu, " ").trim() : "";
  return text.slice(0, 64) || "a device";
}

/** This computer's name, as a person would say it. */
export function computerName(): string {
  return os.hostname().replace(/\.local$/i, "") || "this computer";
}

/** Interfaces that lead nowhere another device is: containers' bridges and
 *  the like. */
const INNER_INTERFACE = /^(lo|docker|br-|veth|virbr|vmnet|vboxnet|lxc|lxd|cni|flannel|kube|podman)/i;

/**
 * Where another device might reach this computer: its IPv4 address on
 * every network it is on — the LAN's, the tailnet's — and then its
 * name, which Tailscale's MagicDNS or the LAN's mDNS may answer for. The
 * device tries them all at once and keeps the first that answers.
 */
export function reachableAddresses(): string[] {
  const ips: string[] = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    if (INNER_INTERFACE.test(name)) continue;
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== "IPv4") continue;
      if (entry.address.startsWith("169.254.")) continue;
      if (!ips.includes(entry.address)) ips.push(entry.address);
    }
  }
  const host = os.hostname();
  const names = host && host !== "localhost" ? [host] : [];
  if (host && !host.includes(".")) names.push(`${host}.local`);
  return [...ips, ...names];
}

/** The key a request shows: the header, the URL, or the cookie. */
function presentedKey(req: http.IncomingMessage): { key: string; from: "header" | "query" | "cookie" } {
  const header = req.headers["x-ruri-token"];
  if (typeof header === "string" && header) return { key: header, from: "header" };
  const query = new URL(req.url ?? "/", "https://ruri").searchParams.get("token");
  if (query) return { key: query, from: "query" };
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === COOKIE) return { key: decodeURIComponent(value.join("=")), from: "cookie" };
  }
  return { key: "", from: "header" };
}

/** A page's Origin, if it sent one, must be the door itself. */
function originOk(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  return origin === undefined || origin === `https://${req.headers.host ?? ""}`;
}

export function readBody(req: http.IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

export class Sharing {
  private stored: Stored;
  private server: https.Server | undefined;
  private wss: WebSocketServer | undefined;
  private error: string | undefined;
  /** The invites not yet used, newest last. */
  private invites: OpenInvite[] = [];
  /** The phone codes not yet used, newest last. */
  private tickets: OpenTicket[] = [];
  /** Each hello's number, and until when a proof may follow it. */
  private readonly hellos = new Map<string, number>();
  /** What answers a LAN's "is ruri here?". */
  private beacon: dgram.Socket | undefined;
  /** Open windows per device. */
  private readonly windows = new Map<string, number>();
  /** When the recent wrong codes came. */
  private failures: number[] = [];
  private hooks: SharingHooks | undefined;

  constructor() {
    this.stored = this.read();
  }

  /** Wire it to the server, and open the door if it was left open. */
  start(hooks: SharingHooks): void {
    this.hooks = hooks;
    if (this.stored.on) void this.open();
  }

  /** What the settings page shows. */
  info(): SharingInfo {
    return {
      on: this.stored.on,
      name: computerName(),
      port: this.port(),
      addresses: this.stored.on ? reachableAddresses() : [],
      devices: this.stored.devices.map((d): SharedDevice => ({
        id: d.id,
        name: d.name,
        ...(d.scope ? { scope: d.scope } : {}),
        pairedAt: d.pairedAt,
        ...(d.lastSeen ? { lastSeen: d.lastSeen } : {}),
        online: (this.windows.get(d.id) ?? 0) > 0,
      })),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  /** Whether the door is open and listening. */
  listening(): boolean {
    return this.server?.listening === true;
  }

  /** Turn sharing on or off; resolves once the door is open or shut. */
  async set(on: boolean): Promise<void> {
    if (on === this.stored.on && (on ? this.listening() : !this.server)) return;
    this.stored.on = on;
    this.save();
    if (on) await this.open();
    else await this.shut();
  }

  /** Six words that let one more device in — sharing on first, if it was
   *  off. The words go to whoever asked and are not kept here. */
  async invite(): Promise<{ words: string[]; expires: number; name: string }> {
    await this.ensureOpen();
    const words = makeWords();
    const key = await wordsKey(words);
    const expires = Date.now() + INVITE_MS;
    this.invites = [...this.live().slice(-(OPEN_INVITES - 1)), { key, expires, misses: 0 }];
    return { words, expires, name: computerName() };
  }

  /**
   * A QR code that lets one phone in, once, for fifteen minutes — with a
   * key that reads the status alone (docs/mobile-app.md). Sharing on first,
   * if it was off. The ticket goes to whoever asked; only its hash is kept.
   */
  async phoneCode(): Promise<PhoneCode> {
    await this.ensureOpen();
    const ticket = randomBytes(32).toString("base64url");
    const expires = Date.now() + TICKET_MS;
    this.tickets = [...this.liveTickets().slice(-(OPEN_TICKETS - 1)), { hash: hashTicket(ticket), expires }];
    const link = pairLink({
      name: computerName(),
      port: this.port(),
      fingerprint: fingerprint(this.identity().cert),
      ticket,
      expires,
      addresses: reachableAddresses(),
    });
    return { link, qr: renderSVG(link, { ecc: "M", border: 2 }), expires, name: computerName() };
  }

  /**
   * A key for a device, with no invite: for the device's own shell, signed
   * in here over SSH and asking on this computer's local port with its
   * token (desktop/sshSetup.ts) — or a phone's key, scoped to the status,
   * made here for it. Sharing on first, if it was off.
   */
  async pairDirect(name: unknown, scope?: DeviceScope): Promise<Pairing> {
    await this.ensureOpen();
    return this.admit(name, scope);
  }

  /** What a paired device's key may reach: its scope, "all" for
   *  everything, undefined for a device not paired. */
  scopeOf(deviceId: string): DeviceScope | "all" | undefined {
    const device = this.stored.devices.find((d) => d.id === deviceId);
    return device ? (device.scope ?? "all") : undefined;
  }

  /** A phone paired to read the status only may see and send chats too,
   *  with the key it has: nothing to pair again. Only a "status" key
   *  widens, and only to "phone"; a full key is left as it is. */
  allowSend(deviceId: string): boolean {
    const device = this.stored.devices.find((d) => d.id === deviceId);
    if (device?.scope !== "status") return false;
    device.scope = "phone";
    this.save();
    this.changed();
    console.log(`ruri: ${device.name} may send now`);
    return true;
  }

  /** Unpair a device: its key stops working, its windows close. */
  forget(deviceId: string): void {
    const before = this.stored.devices.length;
    this.stored.devices = this.stored.devices.filter((d) => d.id !== deviceId);
    if (this.stored.devices.length === before) return;
    this.save();
    this.windows.delete(deviceId);
    this.hooks?.closeDevice(deviceId);
    this.changed();
  }

  /** A window of this device connected. */
  arrived(deviceId: string): void {
    this.windows.set(deviceId, (this.windows.get(deviceId) ?? 0) + 1);
    this.seen(deviceId);
  }

  /** A window of this device went. */
  left(deviceId: string): void {
    const open = (this.windows.get(deviceId) ?? 1) - 1;
    if (open > 0) this.windows.set(deviceId, open);
    else this.windows.delete(deviceId);
    this.seen(deviceId);
  }

  /** The device a request or a socket upgrade shows the key of, if any. */
  deviceFor(req: http.IncomingMessage): Seat | undefined {
    const { key } = presentedKey(req);
    if (!key) return undefined;
    const hash = Buffer.from(hashKey(key), "hex");
    const device = this.stored.devices.find((d) => {
      const stored = Buffer.from(d.keyHash, "hex");
      return stored.length === hash.length && timingSafeEqual(stored, hash);
    });
    return device
      ? { deviceId: device.id, name: device.name, ...(device.scope ? { scope: device.scope } : {}) }
      : undefined;
  }

  /** What a socket upgrade at this door is refused with — 0 lets it in.
   *  The socket is the whole app: a key scoped to less never opens it —
   *  `also` lets one scope through, for a socket that is not the app. */
  refusal(origin: string | undefined, req: http.IncomingMessage, also?: DeviceScope): number {
    if (origin !== undefined && origin !== `https://${req.headers.host ?? ""}`) return 403;
    const seat = this.deviceFor(req);
    if (!seat) return 401;
    return seat.scope && seat.scope !== also ? 403 : 0;
  }

  /** Shut the door, for the server's own close. */
  close(): Promise<void> {
    return this.shut(false);
  }

  /* ── the door ─────────────────────────────────────────────────────── */

  private port(): number {
    return this.stored.port ?? SHARING_PORT;
  }

  private async ensureOpen(): Promise<void> {
    if (!this.listening()) await this.set(true);
    if (!this.listening()) throw new Error(this.error ?? "sharing could not be turned on");
  }

  /** The phone codes still open, the run-out ones put away. */
  private liveTickets(): OpenTicket[] {
    const now = Date.now();
    this.tickets = this.tickets.filter((t) => t.expires > now);
    return this.tickets;
  }

  /** The invites still open, the run-out ones put away. */
  private live(): OpenInvite[] {
    const now = Date.now();
    this.invites = this.invites.filter((i) => i.expires > now && i.misses < INVITE_MISSES);
    return this.invites;
  }

  /** A new device, its key made and handed back with everything it needs
   *  to find and trust this computer. */
  private admit(rawName: unknown, scope?: DeviceScope): Pairing {
    const key = randomBytes(32).toString("base64url");
    const device: StoredDevice = {
      id: randomBytes(6).toString("hex"),
      name: cleanName(rawName),
      pairedAt: Date.now(),
      keyHash: hashKey(key),
      ...(scope ? { scope } : {}),
    };
    this.stored.devices.push(device);
    this.save();
    this.changed();
    console.log(`ruri: paired ${device.name}`);
    return {
      ok: true,
      deviceId: device.id,
      key,
      name: computerName(),
      addresses: reachableAddresses(),
      port: this.port(),
      fingerprint: fingerprint(this.identity().cert),
    };
  }

  /** Answer a LAN's broadcast "is ruri here?" — so a device on the same
   *  network finds this computer without being told where it is. The
   *  answer is only a hint: what pairs is the words, or SSH. */
  private listenForAsks(): void {
    if (this.beacon) return;
    const beacon = dgram.createSocket({ type: "udp4", reuseAddr: true });
    beacon.on("message", (msg, from) => {
      if (msg.toString("utf8") !== DISCOVERY_ASK) return;
      const answer = JSON.stringify({ service: "ruri", name: computerName(), port: this.port() });
      beacon.send(answer, from.port, from.address);
    });
    beacon.on("error", (err) => {
      warn("sharing", err, "answering the LAN's asks");
      beacon.close();
      if (this.beacon === beacon) this.beacon = undefined;
    });
    beacon.bind(DISCOVERY_PORT);
    this.beacon = beacon;
  }

  private async open(): Promise<void> {
    if (this.server || !this.hooks) return;
    const hooks = this.hooks;
    let identity: TlsIdentity;
    try {
      identity = this.identity();
    } catch (err) {
      this.error = `ruri could not make its certificate: ${errorMessage(err)}`;
      this.changed();
      return;
    }
    const server = https.createServer({ key: identity.key, cert: identity.cert }, (req, res) =>
      this.handle(req, res),
    );
    this.server = server;
    this.wss = hooks.sockets(server);
    // the port this computer is known by: the first time, 7775 or any the
    // system has free; after that, only the one the devices were given
    const wanted = this.stored.port;
    const listen = (port: number, host: string) =>
      new Promise<void>((resolve, reject) => {
        const fail = (err: Error) => {
          server.off("listening", ok);
          reject(err);
        };
        const ok = () => {
          server.off("error", fail);
          resolve();
        };
        server.once("error", fail);
        server.once("listening", ok);
        server.listen(port, host);
      });
    const attempt = async (port: number): Promise<void> => {
      try {
        // "::" takes IPv4 as well wherever IPv6 is on; where it is off,
        // 0.0.0.0
        await listen(port, "::");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EAFNOSUPPORT") throw err;
        await listen(port, "0.0.0.0");
      }
    };
    try {
      try {
        await attempt(wanted ?? SHARING_PORT);
      } catch (err) {
        if (wanted !== undefined || (err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
        await attempt(0);
      }
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : SHARING_PORT;
      if (this.stored.port !== port) {
        this.stored.port = port;
        this.save();
      }
      this.error = undefined;
      server.on("error", (err) => warn("sharing", err, "the door"));
      this.listenForAsks();
      console.log(`ruri: other devices can use this computer — port ${port}`);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      this.error =
        code === "EADDRINUSE"
          ? `Port ${this.port()} is taken by another program, and your devices know this computer by it. Free it and turn sharing on again.`
          : `Sharing could not start: ${errorMessage(err)}`;
      warn("sharing", err, "opening the door");
      this.wss?.close();
      this.wss = undefined;
      this.server = undefined;
    }
    this.changed();
  }

  private shut(announce = true): Promise<void> {
    const server = this.server;
    const wss = this.wss;
    this.server = undefined;
    this.wss = undefined;
    this.invites = [];
    this.tickets = [];
    this.hellos.clear();
    this.beacon?.close();
    this.beacon = undefined;
    if (!server) return Promise.resolve();
    return new Promise((resolve) => {
      for (const client of wss?.clients ?? []) client.close(4001, "sharing turned off");
      wss?.close();
      server.closeAllConnections();
      server.close(() => {
        if (announce) this.changed();
        resolve();
      });
    });
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const pathname = (req.url ?? "/").split("?")[0] ?? "/";
    // whether this is a ruri at all, before a device has a key — and with
    // one, where else it might reach this computer next time
    if (pathname === "/remote/hello" && req.method === "GET") {
      const seat = this.deviceFor(req);
      json(res, 200, {
        service: "ruri",
        ...(seat
          ? {
              name: computerName(),
              addresses: reachableAddresses(),
              port: this.port(),
              platform: process.platform,
            }
          : {}),
        paired: Boolean(seat),
      });
      return;
    }
    if (pathname === "/pair/hello" && req.method === "POST") {
      void this.pairHello(req, res);
      return;
    }
    if (pathname === "/pair/prove" && req.method === "POST") {
      void this.pairProve(req, res);
      return;
    }
    if (pathname === "/pair/ticket" && req.method === "POST") {
      void this.pairTicket(req, res);
      return;
    }
    if (!originOk(req)) {
      res.writeHead(403);
      res.end();
      return;
    }
    const { from } = presentedKey(req);
    const seat = this.deviceFor(req);
    if (!seat) {
      res.writeHead(401, { "content-type": "text/plain; charset=utf-8" });
      res.end(`This device is not paired with ${computerName()}.`);
      return;
    }
    // a phone is shown what its chats' prompts came with (server/uploads.ts),
    // and the pictures their replies and tools showed (server/readable.ts,
    // which serves only those), and this computer's screens
    const upload =
      seat.scope === "phone" &&
      req.method === "GET" &&
      (pathname.startsWith("/uploads/") || pathname === "/readfile" || phoneScreenPath(pathname));
    if (seat.scope && !upload && !SCOPE_PATHS[seat.scope].has(pathname)) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end(
        seat.scope === "status"
          ? `This device's key reads ${computerName()}'s status only (/status, /status/live) — pair it again to see and send chats.`
          : `This device's key reaches ${computerName()}'s status, chats and screens only.`,
      );
      return;
    }
    // a phone has no window: watching the live status is it being here,
    // and a look at the status is it having been
    if (seat.scope && (pathname === "/status/live" || pathname === "/chat/live")) {
      this.arrived(seat.deviceId);
      res.on("close", () => this.left(seat.deviceId));
    } else if (seat.scope) this.glimpsed(seat.deviceId);
    if (seat.scope === "phone" && (pathname === "/phone/push" || pathname === "/phone/push/settings")) {
      if (this.hooks?.push) this.hooks.push(req, res, seat.deviceId);
      else {
        res.writeHead(404);
        res.end();
      }
      return;
    }
    // the page came with its key in the URL: everything it loads by
    // itself after that carries it as a cookie
    if (from === "query" && req.method === "GET") {
      res.setHeader(
        "set-cookie",
        `${COOKIE}=${encodeURIComponent(presentedKey(req).key)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`,
      );
    }
    this.hooks?.serve(req, res);
  }

  /** A body as JSON, or a 400 said and undefined. */
  private async body(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<Record<string, unknown> | undefined> {
    try {
      const parsed = JSON.parse(await readBody(req, 4096)) as unknown;
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
      throw new Error("not an object");
    } catch (err) {
      json(res, 400, { ok: false, error: `bad request: ${errorMessage(err)}` });
      return undefined;
    }
  }

  /** Whether pairing is being hammered; said if so. */
  private hammered(res: http.ServerResponse): boolean {
    const now = Date.now();
    this.failures = this.failures.filter((t) => now - t < 60_000);
    if (this.failures.length < PAIR_FAILURES_PER_MINUTE) return false;
    json(res, 429, { ok: false, error: "Too many wrong words — wait a minute." });
    return true;
  }

  /**
   * The first half of pairing by words: the device's number in, this
   * computer's number and its proof of each open invite's words out —
   * MACs over this computer's certificate, which the device checks against
   * the certificate it sees (server/invite.ts).
   */
  private async pairHello(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (this.hammered(res)) return;
    const body = await this.body(req, res);
    if (!body) return;
    const deviceNonce = typeof body["nonce"] === "string" ? body["nonce"].slice(0, 64) : "";
    const invites = this.live();
    if (!deviceNonce || !invites.length) {
      json(res, 404, {
        ok: false,
        error: `No invite is open on ${computerName()} — make one there (Settings, Devices, Invite a device).`,
      });
      return;
    }
    const now = Date.now();
    for (const [n, until] of this.hellos) if (until <= now) this.hellos.delete(n);
    const hostNonce = nonce();
    this.hellos.set(hostNonce, now + HELLO_MS);
    const print = fingerprint(this.identity().cert);
    json(res, 200, {
      ok: true,
      name: computerName(),
      nonce: hostNonce,
      macs: invites.map((i) => pairMac(i.key, "host", print, deviceNonce, hostNonce)),
    });
  }

  /** The second half: the device's proof of the words, and if it holds,
   *  the device's key. One proof per hello. */
  private async pairProve(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (this.hammered(res)) return;
    const body = await this.body(req, res);
    if (!body) return;
    const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
    const hostNonce = str("hostNonce");
    const until = this.hellos.get(hostNonce);
    this.hellos.delete(hostNonce);
    if (!until || until <= Date.now()) {
      json(res, 403, { ok: false, error: "That pairing took too long — try again." });
      return;
    }
    const print = fingerprint(this.identity().cert);
    const invites = this.live();
    const matched = invites.find((i) =>
      macsMatch(pairMac(i.key, "device", print, str("nonce"), hostNonce), str("mac")),
    );
    if (!matched) {
      this.failures.push(Date.now());
      for (const i of invites) i.misses += 1;
      json(res, 403, { ok: false, error: "Those aren't the words — check them on the other computer." });
      return;
    }
    this.invites = this.invites.filter((i) => i !== matched);
    json(res, 200, this.admit(body["name"]));
  }

  /** A phone redeeming its QR code's ticket: once, while it lasts, for a
   *  key that reads the status alone. The phone has pinned the certificate
   *  the code named before it sends the ticket. */
  private async pairTicket(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (this.hammered(res)) return;
    const body = await this.body(req, res);
    if (!body) return;
    const ticket = typeof body["ticket"] === "string" ? body["ticket"] : "";
    const hash = hashTicket(ticket);
    const matched = ticket ? this.liveTickets().find((t) => timingSafeEqual(t.hash, hash)) : undefined;
    if (!matched) {
      this.failures.push(Date.now());
      json(res, 403, {
        ok: false,
        error: `That code has run out or was used already — make a new one on ${computerName()} (Settings, Devices, Pair a phone).`,
      });
      return;
    }
    this.tickets = this.tickets.filter((t) => t !== matched);
    json(res, 200, this.admit(body["name"], "phone"));
  }

  /* ── what is kept ─────────────────────────────────────────────────── */

  /** A device seen in passing: kept at most once a minute. */
  private glimpsed(deviceId: string): void {
    const device = this.stored.devices.find((d) => d.id === deviceId);
    if (device && Date.now() - (device.lastSeen ?? 0) >= 60_000) this.seen(deviceId);
  }

  private seen(deviceId: string): void {
    const device = this.stored.devices.find((d) => d.id === deviceId);
    if (device) {
      device.lastSeen = Date.now();
      this.save();
    }
    this.changed();
  }

  private changed(): void {
    this.hooks?.changed(this.info());
  }

  private read(): Stored {
    try {
      const raw = JSON.parse(fs.readFileSync(configPath("sharing.json"), "utf8")) as Partial<Stored>;
      return {
        on: raw.on === true,
        ...(typeof raw.port === "number" ? { port: raw.port } : {}),
        devices: Array.isArray(raw.devices)
          ? raw.devices.filter(
              (d): d is StoredDevice =>
                typeof d?.id === "string" && typeof d.keyHash === "string" && typeof d.name === "string",
            )
          : [],
      };
    } catch (err) {
      if (!isMissing(err)) warn("sharing", err, "reading sharing.json");
      return { on: false, devices: [] };
    }
  }

  private save(): void {
    try {
      writeJsonAtomic(configPath("sharing.json"), this.stored, 2, 0o600);
    } catch (err) {
      warn("sharing", err, "writing sharing.json");
    }
  }

  private cached: TlsIdentity | undefined;

  /** The door's key and certificate: made once and kept, since every
   *  paired device has pinned this certificate. */
  private identity(): TlsIdentity {
    if (this.cached) return this.cached;
    const keyFile = configPath("sharing", "key.pem");
    const certFile = configPath("sharing", "cert.pem");
    try {
      const kept = { key: fs.readFileSync(keyFile, "utf8"), cert: fs.readFileSync(certFile, "utf8") };
      if (identityHolds(kept)) return (this.cached = kept);
      warn("sharing", "key and certificate do not match", "making new ones");
    } catch (err) {
      if (!isMissing(err)) warn("sharing", err, "reading the certificate");
    }
    const made = makeIdentity();
    writeTextAtomic(keyFile, made.key, 0o600);
    writeTextAtomic(certFile, made.cert, 0o600);
    return (this.cached = made);
  }
}
