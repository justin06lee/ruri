/**
 * Another computer's ports, as this device's own localhost.
 *
 * With the window onto another computer, a dev server a chat started there
 * listens on its localhost, not this one's. Opening it here takes a port of
 * this device's own: the same number when it is free (a page's cookies and
 * its OAuth redirects name the port), another when it is not. Every
 * connection made to it is carried to the other computer's localhost
 * through a tunnel at its sharing door (server/tunnel.ts): TLS whose
 * certificate must be the one pinned at pairing, checked before this
 * device's key is sent, and the key like everything else there.
 *
 * Forwards last while the window is onto that computer; moving it to
 * another, or quitting, closes them.
 */
import { createHash } from "node:crypto";
import * as net from "node:net";
import * as tls from "node:tls";
import WebSocket, { createWebSocketStream } from "ws";
import { urlHost } from "../server/invite.js";
import { warn } from "../server/log.js";
import type { Host } from "./remote.js";

interface Open {
  servers: net.Server[];
  local: number;
}

/** How long the other computer is given to answer a connection. */
const REACH_MS = 8_000;

/** The pinned computer's TLS, or an error: the certificate it shows must
 *  be the one this device paired with, before anything secret is sent. */
export function pinnedSocket(host: Host, address: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const sock = tls.connect({
      host: address,
      port: host.port,
      ...(net.isIP(address) ? {} : { servername: address }),
      // its certificate is its own, not an authority's: what makes it this
      // computer is the fingerprint, checked below
      rejectUnauthorized: false,
      ALPNProtocols: ["http/1.1"],
    });
    const timer = setTimeout(() => sock.destroy(new Error(`${host.name} didn't answer`)), REACH_MS);
    sock.once("secureConnect", () => {
      clearTimeout(timer);
      const raw = sock.getPeerCertificate().raw;
      const shown = raw ? createHash("sha256").update(raw).digest("base64url") : "";
      if (shown !== host.id) {
        sock.destroy();
        reject(new Error(`${address} is not ${host.name}`));
        return;
      }
      sock.off("error", reject);
      resolve(sock);
    });
    sock.once("error", (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

/** Listen on this device's localhost: `port` if it is free, any if not —
 *  IPv4 always, IPv6's ::1 too where it can, since a browser tries both. */
async function listenLocal(port: number, onConnection: (conn: net.Socket) => void): Promise<Open> {
  const listen = (p: number, host: string) =>
    new Promise<net.Server>((resolve, reject) => {
      const server = net.createServer(onConnection);
      server.once("error", reject);
      server.listen(p, host, () => {
        server.off("error", reject);
        resolve(server);
      });
    });
  let first: net.Server;
  try {
    first = await listen(port, "127.0.0.1");
  } catch {
    first = await listen(0, "127.0.0.1");
  }
  const local = (first.address() as net.AddressInfo).port;
  const servers = [first];
  try {
    servers.push(await listen(local, "::1"));
  } catch {
    // no IPv6 here, or ::1 taken by something else: IPv4 is enough
  }
  return { servers, local };
}

export class Forwards {
  private readonly open = new Map<string, Promise<Open>>();

  /** The port on this device that is `port` on `host`, opened if it isn't. */
  async forward(host: Host, address: string, port: number): Promise<number> {
    const key = `${host.id}:${port}`;
    let opening = this.open.get(key);
    if (!opening) {
      opening = listenLocal(port, (conn) => this.carry(host, address, port, conn));
      this.open.set(key, opening);
      opening.catch(() => this.open.delete(key));
    }
    return (await opening).local;
  }

  /** Close every forward — the window moved, or ruri is quitting. */
  closeAll(): void {
    const all = [...this.open.values()];
    this.open.clear();
    for (const opening of all) {
      void opening.then(
        ({ servers }) => servers.forEach((s) => s.close()),
        () => {},
      );
    }
  }

  /** One connection made here, carried there. */
  private carry(host: Host, address: string, port: number, conn: net.Socket): void {
    conn.pause();
    pinnedSocket(host, address).then(
      (sock) => {
        const ws = new WebSocket(`wss://${urlHost(address)}:${host.port}/tunnel?port=${port}`, {
          headers: { "x-ruri-token": host.key },
          createConnection: () => sock,
          perMessageDeflate: false,
        });
        const stream = createWebSocketStream(ws);
        const close = () => {
          conn.destroy();
          stream.destroy();
        };
        ws.on("unexpected-response", (_req, res) => {
          warn("forwards", `${res.statusCode}`, `${host.name} port ${port}`);
          close();
        });
        stream.on("error", close);
        conn.on("error", close);
        stream.on("close", close);
        conn.on("close", close);
        conn.pipe(stream);
        stream.pipe(conn);
        conn.resume();
      },
      (err: unknown) => {
        warn("forwards", err, `${host.name} port ${port}`);
        conn.destroy();
      },
    );
  }
}
