/**
 * A port of this computer, carried to another device.
 *
 * A window on a laptop is onto this computer, but a page it opens at
 * localhost is the laptop's own. So the laptop's shell (desktop/forwards.ts)
 * listens on its own localhost and, for every connection made there, opens
 * one of these: a WebSocket at sharing's door, `/tunnel?port=N`, carrying
 * the connection's bytes both ways to this computer's localhost:N. It is
 * the door's TLS and the device's key like everything else that comes in
 * there, and a key scoped to less (a phone's) never opens one.
 */
import type * as http from "node:http";
import * as net from "node:net";
import type { Duplex } from "node:stream";
import { createWebSocketStream, WebSocketServer } from "ws";
import { warn } from "./log.js";

const tunnels = new WebSocketServer({ noServer: true, perMessageDeflate: false });

/** How long the port is given to take the connection. */
const CONNECT_MS = 5_000;

/** The port a tunnel asks for, if it is one. */
export function tunnelPort(url: string | undefined): number | undefined {
  const raw = new URL(url ?? "/", "https://ruri").searchParams.get("port") ?? "";
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN;
  return port > 0 && port < 65536 ? port : undefined;
}

/** This computer's localhost:port — IPv4 first, then IPv6, since a dev
 *  server that listens on "localhost" may have taken either. */
export function connectLocal(port: number): Promise<net.Socket> {
  const attempt = (host: string) =>
    new Promise<net.Socket>((resolve, reject) => {
      const tcp = net.connect({ host, port });
      const timer = setTimeout(() => tcp.destroy(new Error("timed out")), CONNECT_MS);
      tcp.once("connect", () => {
        clearTimeout(timer);
        tcp.off("error", reject);
        resolve(tcp);
      });
      tcp.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  return attempt("127.0.0.1").catch(() => attempt("::1"));
}

function refuse(socket: Duplex, status: number, why: string): void {
  socket.end(
    `HTTP/1.1 ${status} ${status === 502 ? "Bad Gateway" : "Bad Request"}\r\n` +
      `content-type: text/plain; charset=utf-8\r\nconnection: close\r\n\r\n${why}`,
  );
}

/** An upgrade at `/tunnel`, already let in: the port is reached first, so
 *  a port nothing is listening on is said as such rather than opened. */
export function serveTunnel(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
  const port = tunnelPort(req.url);
  if (port === undefined) {
    refuse(socket, 400, "no port");
    return;
  }
  connectLocal(port).then(
    (tcp) => {
      // an upgrade turned down after all leaves no connection behind it
      socket.once("close", () => tcp.destroy());
      tunnels.handleUpgrade(req, socket, head, (ws) => {
        const stream = createWebSocketStream(ws);
        const close = () => {
          tcp.destroy();
          stream.destroy();
        };
        stream.on("error", close);
        tcp.on("error", close);
        stream.on("close", close);
        tcp.on("close", close);
        stream.pipe(tcp);
        tcp.pipe(stream);
      });
    },
    (err: unknown) => {
      warn("tunnel", err, `port ${port}`);
      refuse(socket, 502, `Nothing is listening on port ${port}.`);
    },
  );
}
