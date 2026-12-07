/**
 * A screen, for a window: this computer's own, or a desk (server/desks.ts).
 * What comes back is a token good for that one desk; the window loads the
 * element and the stream from this server under /desk/.
 *
 * And the computers desks run on (server/deskHosts.ts): which there are,
 * how each is, one more made from a computer on the tailnet, one forgotten.
 */
import type { DeskHostCandidate, ServerMessage } from "../../shared/protocol.js";
import { errorMessage } from "../log.js";
import { LOCAL_DESK } from "../desks.js";
import { listAgentDesks, listDeskHosts, makeDeskHost, removeDeskHost } from "../deskHosts.js";
import { readTailnet } from "../tailnet.js";
import { LOCAL_DESKS_PREF } from "../localDesks.js";
import type { ServerContext } from "../context.js";
import type { Handlers } from "./types.js";

/** One answer at a time, in the order asked: a slow one never lands after
 *  the one that followed a change. */
let answering: Promise<void> = Promise.resolve();
function sendHosts(ctx: ServerContext): Promise<void> {
  answering = answering.then(() => answerHosts(ctx)).catch(() => {});
  return answering;
}

/** Hosts and the tailnet's Linux computers that aren't one yet, to everyone. */
async function answerHosts(ctx: ServerContext): Promise<void> {
  const [hosts, tailnet] = await Promise.all([
    listDeskHosts().catch((err: unknown) => errorMessage(err)),
    readTailnet().catch(() => ({ devices: [] })),
  ]);
  const list = typeof hosts === "string" ? [] : hosts;
  const taken = new Set(
    list.flatMap((h) => [h.name.toLowerCase(), ...h.urls.map((u) => new URL(u).hostname)]),
  );
  const candidates: DeskHostCandidate[] = tailnet.devices
    .filter((d) => !d.self && !d.shared && /linux/i.test(d.os ?? "") && d.addresses[0])
    .filter((d) => !taken.has(d.name.toLowerCase()) && !d.addresses.some((a) => taken.has(a)))
    .map((d) => ({
      name: d.name,
      address: d.addresses[0]!,
      ...(d.os ? { os: d.os } : {}),
      online: d.online,
    }));
  const local = ctx.localDesks;
  // this Mac's, while it sleeps, isn't away: it wakes when an agent asks
  const asleep = local.on() && !local.running();
  ctx.clients.broadcast({
    type: "desk_hosts",
    hosts: list.map((h) =>
      asleep && h.name === local.name() ? { name: h.name, urls: h.urls, online: false, asleep: true } : h,
    ),
    ...(local.available() ? { local: { name: local.name(), on: local.on() } } : {}),
    candidates,
    ...(typeof hosts === "string" ? { error: hosts } : {}),
  });
}

export const deviceHandlers = {
  desk_open: (ctx, ws, msg) => {
    const reply = (message: ServerMessage) => ws.send(JSON.stringify(message));
    void (async () => {
      const desk = msg.desk ?? LOCAL_DESK;
      // this computer's screen needs macOS's grants: said plainly, rather
      // than as a stream that never draws. Asked only before the gateway is
      // up — a second process asking while it streams can wait on a frame a
      // still screen never sends, and a running gateway has the answer.
      if (desk === LOCAL_DESK && !ctx.desks.running()) {
        const check = await ctx.desks.check();
        if (!check.ok)
          return reply({ type: "desk", desk, error: check.error ?? "This screen can't be shown." });
      }
      try {
        reply({ type: "desk", ...(await ctx.desks.embed(desk)) });
      } catch (err) {
        reply({ type: "desk", desk, error: errorMessage(err) });
      }
    })();
  },
  desk_hosts_get: (ctx) => {
    void sendHosts(ctx);
  },
  desk_local_set: (ctx, ws, msg) => {
    ctx.prefs.set(LOCAL_DESKS_PREF, msg.on ? "on" : "");
    ctx.clients.broadcast({ type: "prefs", prefs: ctx.prefs.all() });
    void ctx.localDesks
      .set(msg.on)
      .catch((err: unknown) => {
        // it couldn't start: off again, and said why
        ctx.prefs.set(LOCAL_DESKS_PREF, "");
        ws.send(JSON.stringify({ type: "error", message: `Desks on this Mac: ${errorMessage(err)}` }));
      })
      .then(() => sendHosts(ctx));
  },
  desk_host_rm: (ctx, _ws, msg) => {
    void removeDeskHost(msg.name)
      .catch((err: unknown) => console.log(`ruri desk: forgetting ${msg.name}: ${errorMessage(err)}`))
      .then(() => {
        ctx.desks.reload();
        return sendHosts(ctx);
      });
  },
  desk_host_make: (ctx, ws, msg) => {
    const reply = (message: ServerMessage) => ws.send(JSON.stringify(message));
    void makeDeskHost(
      {
        name: msg.name,
        user: msg.user,
        address: msg.address,
        ...(msg.password ? { password: msg.password } : {}),
      },
      (step) => reply({ type: "desk_host_step", address: msg.address, step }),
    ).then(async (made) => {
      if (made.ok) ctx.desks.reload();
      reply({ type: "desk_host_made", address: msg.address, ...made });
      await sendHosts(ctx);
    });
  },
  agent_desks_get: (ctx, ws) => {
    void listAgentDesks().then((desks) => ws.send(JSON.stringify({ type: "agent_desks", desks })));
  },
} satisfies Partial<Handlers>;
