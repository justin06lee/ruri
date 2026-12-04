/**
 * The design sheet, in ruri: mycelium's sheet of a project's components
 * (`myc play`'s /api/sheet) drawn by the window's own page, each item with
 * its verdict, its thread and, when it changed since it was approved, both
 * versions live. ruri holds none of it: the sheet is read from the
 * project's playground, and what the user says goes back to it — into the
 * review file gusteau keeps, so `gusteau review` hands it to the agent.
 *
 * The window asks through here rather than of the playground itself: a
 * page on another origin may frame the playground but not post to it.
 */
import type { DesignSheet, ServerMessage } from "../shared/protocol.js";
import type { ClientConn, ServerContext } from "./context.js";
import { projectPlay } from "./handlers/components.js";
import type { Handlers } from "./handlers/types.js";
import { warn } from "./log.js";

const ASK_MS = 15_000;

/** The sheet as the playground has it now, or why not. */
async function readSheet(url: string): Promise<{ sheet: DesignSheet } | { error: string }> {
  try {
    const res = await fetch(`${url}api/sheet`, { signal: AbortSignal.timeout(ASK_MS) });
    if (!res.ok) return { error: `The playground answered ${res.status}.` };
    return { sheet: (await res.json()) as DesignSheet };
  } catch (err) {
    return { error: `The playground didn't answer: ${(err as Error).message}` };
  }
}

/** POST to the playground; what it said when it didn't take it. */
async function tell(url: string, route: string, body: unknown): Promise<string | undefined> {
  try {
    const res = await fetch(`${url}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ASK_MS),
    });
    if (res.ok) return undefined;
    const said = (await res.json().catch(() => ({}))) as { error?: unknown };
    return typeof said.error === "string" ? said.error : `The playground answered ${res.status}.`;
  } catch (err) {
    warn("design", err, route);
    return `The playground didn't answer: ${(err as Error).message}`;
  }
}

/** The sheet, to one window or — after a change — every one. */
async function answer(
  ctx: ServerContext,
  projectId: string,
  to: ClientConn | "all",
  said?: string,
): Promise<void> {
  const play = await projectPlay(ctx, projectId);
  const read = "url" in play ? await readSheet(play.url) : play;
  const message: ServerMessage = {
    type: "design_sheet",
    projectId,
    ...("url" in play ? { url: play.url } : {}),
    ...read,
    ...(said ? { said } : {}),
  };
  if (to === "all") ctx.clients.broadcast(message);
  else to.send(JSON.stringify(message));
}

export const designSheetHandlers = {
  design_sheet_get: (ctx, ws, msg) => {
    void answer(ctx, msg.projectId, ws);
  },
  design_review: (ctx, ws, msg) => {
    void (async () => {
      const play = await projectPlay(ctx, msg.projectId);
      if (!("url" in play)) return answer(ctx, msg.projectId, ws);
      const said = await tell(play.url, "api/design/review", {
        id: msg.id,
        ...(msg.verdict !== undefined ? { verdict: msg.verdict } : {}),
        ...(msg.text ? { text: msg.text } : {}),
        ...(msg.images?.length ? { images: msg.images } : {}),
      });
      return answer(ctx, msg.projectId, "all", said);
    })();
  },
  design_keep: (ctx, ws, msg) => {
    void (async () => {
      const play = await projectPlay(ctx, msg.projectId);
      if (!("url" in play)) return answer(ctx, msg.projectId, ws);
      const said = await tell(play.url, "api/design/keep", { id: msg.id, keep: msg.keep });
      return answer(ctx, msg.projectId, "all", said);
    })();
  },
} satisfies Partial<Handlers>;
