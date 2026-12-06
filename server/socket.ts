/**
 * The socket every window talks over: turned away at the upgrade without
 * the page's own origin and the token (server/auth.ts), sent a snapshot of
 * everything the moment it connects, and from then on each message it
 * sends is checked against its schema and handed to its handler
 * (server/handlers).
 */
import { accountInfos } from "./accountStatus.js";
import type * as http from "node:http";
import type * as https from "node:https";
import * as os from "node:os";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import { clientMessageSchema, describeIssue } from "../shared/clientSchema.js";
import { TRANSCRIPT_TAIL, type ServerMessage } from "../shared/protocol.js";
import { originAllowed, presentedToken, tokenMatches } from "./auth.js";
import type { ServerContext } from "./context.js";
import { handleMessage } from "./handlers/index.js";
import { errorMessage, warn } from "./log.js";
import { HOME_ID } from "./manager.js";
import type { Seat } from "./sharing.js";
import { passedPath } from "./desks.js";
import { contextWindow } from "./turns.js";

/** Who a socket server lets in, and whose window each one is. */
export interface SocketDoor {
  /** 0 lets the upgrade through; anything else is the status it is
   *  refused with. */
  refusal(origin: string | undefined, req: http.IncomingMessage): number;
  /** The device a window that came in here belongs to — none for this
   *  computer's own. */
  seat?(req: http.IncomingMessage): Seat | undefined;
  /** Over the network: messages worth it go compressed (see below). */
  compress?: boolean;
  /** An upgrade that isn't the app's socket — a tunnel, a desk's stream —
   *  taken here, true when it was; anything else is the app's. */
  upgrade?(req: http.IncomingMessage, socket: Duplex, head: Buffer): boolean;
}

/**
 * Compression for a socket that crosses a network — per message, as the
 * window negotiates it (Chromium always offers it).
 *
 * What goes down the socket is JSON: a chat's transcript when it opens,
 * the snapshot on connecting, every event after. It shrinks five- to
 * tenfold, and on a link of a few megabits that is the difference between
 * a chat appearing as it is clicked and appearing a beat later. Small
 * messages (a status, a streamed paragraph, a pong) are left as they are:
 * under a kilobyte, compressing saves less than it costs. The window's own
 * socket on this computer is never compressed — loopback has bandwidth to
 * spare, and the time would be spent on every keystroke's worth of reply.
 */
const DEFLATE = {
  threshold: 1024,
  zlibDeflateOptions: { level: 6 },
} as const;

/** The local window's door: the page's own origin and the token. */
function localDoor(ctx: ServerContext): SocketDoor {
  return {
    refusal: (origin, req) => {
      if (!originAllowed(origin, ctx.listeningPort, !ctx.options.staticDir)) return 403;
      return tokenMatches(presentedToken(req), ctx.options.token) ? 0 : 401;
    },
    // a screen's stream: the page's own origin, and the embed token the
    // gateway checks — minted only for a window that asked on its socket
    upgrade: (req, socket, head) => {
      if (!passedPath(req.url)) return false;
      if (!originAllowed(req.headers.origin, ctx.listeningPort, !ctx.options.staticDir)) {
        refuseUpgrade(socket, 403);
        return true;
      }
      return ctx.desks.upgrade(req, socket, head);
    },
  };
}

/** Turn an upgrade away before it is one. */
export function refuseUpgrade(socket: Duplex, status: number): void {
  socket.end(`HTTP/1.1 ${status} ${REFUSED[status] ?? "Refused"}\r\nconnection: close\r\n\r\n`);
}

const REFUSED: Record<number, string> = { 401: "Unauthorized", 403: "Forbidden" };

export function createSocketServer(
  ctx: ServerContext,
  server: http.Server | https.Server,
  door: SocketDoor = localDoor(ctx),
): WebSocketServer {
  // Upgrades are taken here rather than by ws itself, which would turn
  // away any path it doesn't serve: a tunnel (server/tunnel.ts) and a
  // desk's stream (server/desks.ts) come in at the same door.
  const wss = new WebSocketServer({
    noServer: true,
    ...(door.compress ? { perMessageDeflate: DEFLATE } : {}),
    // the socket is the whole app: a page from anywhere else, or one
    // without the key, is turned away at the upgrade
    verifyClient: ({ origin, req }, done) => {
      const status = door.refusal(origin || undefined, req);
      if (status) done(false, status, REFUSED[status] ?? "Refused");
      else done(true);
    },
  });

  // An "error" event with nobody listening is an uncaught exception. Bound
  // to the http server, ws used to re-emit its errors here, and a port
  // already in use took the whole app down instead of falling back the way
  // the listen handler in server.ts intends; with no server of its own it
  // no longer does, and this stays so nothing it emits can.
  wss.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") return;
    console.error("ruri websocket server error:", error);
  });

  const onUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    if (door.upgrade?.(req, socket, head)) return;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  };
  server.on("upgrade", onUpgrade);
  wss.on("close", () => server.off("upgrade", onUpgrade));

  wss.on("connection", (ws, req) => {
    ctx.clients.sockets.add(ws);
    // a window on another device, come in through sharing (server/sharing.ts)
    const seat = door.seat?.(req);
    if (seat) ctx.clients.seats.set(ws, seat);
    const projectIds = [...ctx.store.sessionIds(), HOME_ID];
    // what a window can show: Home and each project's lead — a team's
    // members are the lead's to talk to, and their transcripts stay here
    const shown = [...ctx.store.leadIds(), HOME_ID];
    // the boards are the one thing keyed by project rather than by session
    const boardIds = ctx.store.list().map((p) => p.id);
    const snapshot: ServerMessage = {
      type: "snapshot",
      projects: ctx.store.list(),
      sidebar: ctx.store.sidebar(),
      transcripts: ctx.readable.allowArchived(ctx.archive.tails(shown, TRANSCRIPT_TAIL)),
      statuses: ctx.manager.statuses(),
      work: Object.fromEntries(ctx.turns.work),
      permissions: [...ctx.permissions.values()],
      models: ctx.models.allModels(),
      summaries: ctx.archive.allSummaries(shown),
      tracker: ctx.tracker.all(projectIds),
      ideas: ctx.ideas.all(boardIds),
      components: ctx.components.all(boardIds),
      componentDirs: ctx.components.allDirs(boardIds),
      secrets: ctx.secrets.meta(),
      vault: ctx.vault.view(),
      accounts: accountInfos(),
      queued: Object.fromEntries(projectIds.map((id) => [id, ctx.queues.visibleQueue(id)])),
      queuesHeld: Object.fromEntries(
        projectIds.flatMap((id) => {
          const hold = ctx.queues.held.get(id);
          return hold ? [[id, hold]] : [];
        }),
      ),
      usage: ctx.usage.limits,
      // live figures first; anything not yet seen this run falls back to the
      // last one the archive recorded, so a relaunch shows real occupancy
      contexts: Object.fromEntries(
        projectIds.flatMap((id) => {
          const live = ctx.turns.contexts.get(id);
          if (live) return [[id, live] as const];
          const tokens = ctx.archive.contextTokens(id);
          return tokens === undefined ? [] : [[id, { tokens, window: contextWindow(ctx, id) }] as const];
        }),
      ),
      turns: ctx.turns.snapshot(),
      stats: ctx.ledger.all([...boardIds, HOME_ID]),
      catchups: Object.fromEntries(
        boardIds.map((id) => [id, ctx.briefs.get(id).built ? { built: ctx.briefs.get(id).built } : {}]),
      ),
      // this computer's folder dialog and macOS's grants are for someone
      // in front of its screen, which a window on another device is not
      canPickFolder: !seat && ctx.options.pickFolder !== undefined,
      canPermissions: !seat && ctx.options.permissions !== undefined,
      platform: process.platform,
      workspaceDir: ctx.store.workspaceDir(),
      musicDir: ctx.musicRoot(),
      home: ctx.store.homeSettings(),
      starredModels: ctx.store.starredModels(),
      smallModel: ctx.store.smallModel() ?? "",
      memoryModel: ctx.store.memoryModel(),
      defaultModel: ctx.store.defaultModel(),
      defaultEffort: ctx.store.defaultEffort(),
      user: os.userInfo().username,
      harnesses: ctx.updater.list(),
      ...(ctx.updater.checking() ? { harnessesChecking: true } : {}),
      prefs: ctx.prefs.all(),
      composerDrafts: ctx.drafts.all(),
      bridges: ctx.options.bridge?.states() ?? {},
      crew: ctx.crew.all(projectIds),
      sharing: ctx.sharing.info(),
      ports: ctx.ports?.current() ?? [],
      ...(seat ? { remoteDevice: { id: seat.deviceId, name: seat.name } } : {}),
    };
    ws.send(JSON.stringify(snapshot));
    // after the snapshot: the news that it is online goes to every window,
    // this one too, and a window's first message is its snapshot
    if (seat) ctx.sharing.arrived(seat.deviceId);

    ws.on("message", (raw) => {
      try {
        // checked before anything trusts its shape (shared/clientSchema.ts);
        // a message that does not fit is answered and dropped
        const parsed = clientMessageSchema.safeParse(JSON.parse(String(raw)));
        if (!parsed.success) {
          const reason = describeIssue(parsed.error);
          warn("server", reason, "bad client message");
          ws.send(
            JSON.stringify({ type: "error", message: `bad message: ${reason}` } satisfies ServerMessage),
          );
          return;
        }
        handleMessage(ctx, ws, parsed.data);
      } catch (err) {
        ws.send(
          JSON.stringify({
            type: "error",
            message: errorMessage(err),
          } satisfies ServerMessage),
        );
      }
    });
    ws.on("close", () => {
      ctx.clients.sockets.delete(ws);
      if (seat) ctx.sharing.left(seat.deviceId);
      ctx.clients.onGone?.(ws);
      const view = ctx.clients.views.get(ws);
      ctx.clients.views.delete(ws);
      // and the meters go with it, if it was the one watching them
      ctx.meters.watch([...ctx.clients.views.values()].some((v) => v.meters && v.awake));
      // a window gone is every chat it had open, left
      for (const id of view?.channels ?? []) ctx.manager.settle(id);
    });
  });

  return wss;
}
