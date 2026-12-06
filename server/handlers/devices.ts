/**
 * A screen, for a window: this computer's own, or a desk (server/desks.ts).
 * What comes back is a token good for that one desk; the window loads the
 * element and the stream from this server under /desk/.
 */
import type { ServerMessage } from "../../shared/protocol.js";
import { errorMessage } from "../log.js";
import { LOCAL_DESK } from "../desks.js";
import type { Handlers } from "./types.js";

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
} satisfies Partial<Handlers>;
