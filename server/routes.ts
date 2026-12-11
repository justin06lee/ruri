/**
 * The HTTP side of the server: health, music, uploads, the bridge's
 * pictures and calls, talk, the `ruri` command, the files a chat may
 * show, and — when there is a built UI — the UI itself. Anything that
 * changes something is checked for its origin and token first
 * (server/auth.ts).
 */
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { originAllowed, presentedToken, tokenMatches } from "./auth.js";
import { bridgeDir, runBridge } from "./bridge.js";
import { ownerProject } from "./channel.js";
import { tasksText } from "./workers.js";
import type { ServerContext } from "./context.js";
import { libraryHost } from "./handlers/components.js";
import { askProject, httpWaitFor, listSeats, sendLetter, switchChat, waitAnswer } from "./handlers/talk.js";
import { accountsReport } from "./chatSwitch.js";
import { teamHost } from "./handlers/team.js";
import {
  answerCard,
  askTrusted,
  isTrusted,
  listCards,
  readChat,
  speaksOverHttp,
  stopChat,
} from "./handlers/trusted.js";
import { runLibrary } from "./library.js";
import { MEMORY_HELP, runMemoryCommand } from "./memoryCli.js";
import { errorMessage, isMissing, warn } from "./log.js";
import { HOME_ID } from "./manager.js";
import { MUSIC_CORS, scan as scanMusic, serveTrack } from "./music.js";
import { contextReport, noteFromCall, requestCompaction } from "./selfCompaction.js";
import { computerName, readScope } from "./sharing.js";
import { serveStatic } from "./staticFiles.js";
import { isPhoneChatPath, servePhoneChat } from "./phoneChat.js";
import { isStatusPath, serveStatus } from "./status.js";
import { readProject } from "./folderAgents.js";
import { serveUpload } from "./uploads.js";
import { isMovePath, serveMove } from "./moveProject.js";
import { isDeskPath, serveDeskCall } from "./deskMcp.js";
import { isRuriMcpPath, serveRuriMcp } from "./ruriMcp.js";
import { serveDeskView } from "./desks.js";
import { listAgentDesks } from "./deskHosts.js";
import type { DeskScreens } from "../shared/protocol.js";

/** A request body, whole, or an error past `limit` bytes. */
function readBody(req: http.IncomingMessage, limit: number): Promise<string> {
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

/** GET /bridge/preview/<channelId> — the strip's picture, overwritten in
 *  place as the session works, so never cached. */
function serveBridgePreview(req: http.IncomingMessage, res: http.ServerResponse): void {
  const id = (req.url ?? "").slice("/bridge/preview/".length).split("?")[0] ?? "";
  const file = path.join(bridgeDir(id), "preview.png");
  try {
    const stat = fs.statSync(file);
    if (!id || !stat.isFile()) throw new Error("not a file");
    res.writeHead(200, {
      "content-type": "image/png",
      "content-length": stat.size,
      "cache-control": "no-cache",
    });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    if (!isMissing(err)) warn("server", err, "serveBridgePreview");
    res.writeHead(404);
    res.end();
  }
}

/**
 * POST /bridge/<channelId> — the bridge for a harness that cannot hold
 * tools: the same calls as JSON, answered as JSON, with pictures as
 * paths. The channel id is the capability; a session is told only its own.
 */
async function serveBridgeCall(
  ctx: ServerContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const reply = (status: number, body: Record<string, unknown>): void => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const id = (req.url ?? "").slice("/bridge/".length).split("?")[0] ?? "";
  if (!id || (id !== HOME_ID && !ctx.store.sessionIds().includes(id))) {
    reply(404, { ok: false, error: "no such session" });
    return;
  }
  let body: { tool?: unknown; args?: unknown };
  try {
    body = JSON.parse(await readBody(req, 1024 * 1024)) as typeof body;
  } catch (err) {
    reply(400, { ok: false, error: `bad request: ${errorMessage(err)}` });
    return;
  }
  if (!body || typeof body.tool !== "string") {
    reply(400, { ok: false, error: 'send {"tool": "<name>", "args": {...}}' });
    return;
  }
  const owner = ownerProject(ctx, id);
  const outcome = await runBridge(
    ctx.options.bridge,
    { channelId: id, projectId: owner?.id ?? id },
    body.tool,
    body.args,
  );
  if (!outcome.ok) {
    reply(200, { ok: false, error: outcome.error });
    return;
  }
  reply(200, {
    ok: true,
    text: outcome.result.text,
    ...(outcome.result.image ? { image: outcome.result.image.path } : {}),
  });
}

/**
 * POST /talk/<channelId> — talking to the other agents, for a harness that
 * cannot hold ruri's tools (server/talk.ts): {"do": "list"},
 * {"do": "send", "to", "message", "reply", "delivery"}, {"do": "project",
 * "project", "message", "reply"}, {"do": "wait", "letter"}, {"do":
 * "accounts"} or {"do": "switch", "to", "model", "account", "effort"} — and the
 * chat's own context, {"do": "context"} and {"do": "compact", "note" or
 * "file"} (server/selfCompaction.ts) — answered {"ok", "text"} — and,
 * about a message, its "letter" id and whether "answered". A wait is held
 * no longer than this chat's harness lets a shell command block
 * (httpWaitFor), and one whose curl goes away before it is answered lets
 * go of its answer, which then goes to the chat. As with the bridge, the
 * chat's id is the right to speak as that chat; the handles list_agents
 * hands out name the others without being theirs.
 */
async function serveTalkCall(
  ctx: ServerContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const reply = (status: number, body: Record<string, unknown>): void => {
    if (res.destroyed) return;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  // the caller gone before its answer — a harness's command timeout, a
  // stopped turn: the wait lets go, and nothing is written to nobody
  const gone = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) gone.abort();
  });
  const id = (req.url ?? "").slice("/talk/".length).split("?")[0] ?? "";
  if (!id || !ctx.store.sessionIds().includes(id)) {
    reply(404, { ok: false, error: "no such chat" });
    return;
  }
  // a chat's id is all this door asks for, and an id can be read off the
  // disk: a chat the user trusts to answer cards in their place is never
  // spoken for here when it holds ruri's tools itself, which no other
  // process can call
  if (isTrusted(ctx, id) && !speaksOverHttp(ctx, id)) {
    reply(403, { ok: false, error: "this chat holds ruri's tools itself: it is not spoken for over HTTP" });
    return;
  }
  let body: {
    do?: unknown;
    to?: unknown;
    message?: unknown;
    reply?: unknown;
    letter?: unknown;
    delivery?: unknown;
    project?: unknown;
    model?: unknown;
    who?: unknown;
    how?: unknown;
    name?: unknown;
    duty?: unknown;
    layers?: unknown;
    layer?: unknown;
    action?: unknown;
    note?: unknown;
    id?: unknown;
    hard?: unknown;
    file?: unknown;
    question?: unknown;
    options?: unknown;
    ask?: unknown;
    card?: unknown;
    allow?: unknown;
    always?: unknown;
    answers?: unknown;
    dismiss?: unknown;
    account?: unknown;
    effort?: unknown;
    chat?: unknown;
    last?: unknown;
    exchanges?: unknown;
  };
  try {
    body = JSON.parse(await readBody(req, 256 * 1024)) as typeof body;
  } catch (err) {
    reply(400, { ok: false, error: `bad request: ${errorMessage(err)}` });
    return;
  }
  if (body?.do === "list") {
    reply(200, { ok: true, text: listSeats(ctx, id) });
    return;
  }
  // the chat's own context: how full it is, and compacting itself
  // (server/selfCompaction.ts), the same as Claude's tools
  if (body?.do === "context") {
    reply(200, { ok: true, text: contextReport(ctx, id) });
    return;
  }
  if (body?.do === "compact") {
    reply(200, { ok: true, text: requestCompaction(ctx, id, noteFromCall(body)) });
    return;
  }
  // a lead's — or the liaison's — team (server/team.ts), the same calls
  // as its tools
  const team = teamHost(ctx);
  const str = (value: unknown) => (typeof value === "string" ? value : undefined);
  // a folder's agent reading one of its projects (server/folderAgents.ts)
  if (body?.do === "read_project" && str(body.to)) {
    const exchanges = typeof body.exchanges === "number" ? body.exchanges : 3;
    reply(200, { ok: true, text: readProject(ctx, id, str(body.to)!, exchanges) });
    return;
  }
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : undefined;
  if (body?.do === "team") {
    reply(200, { ok: true, text: team.roster(id) });
    return;
  }
  if (body?.do === "tasks") {
    const task = typeof body.id === "number" ? body.id : Number(body.id);
    reply(200, {
      ok: true,
      text: team.tasks(id, Number.isFinite(task) && body.id !== undefined ? task : undefined),
    });
    return;
  }
  if (body?.do === "update" && str(body.who)) {
    const name = str(body.name);
    const duty = str(body.duty);
    const layers = list(body.layers);
    reply(200, {
      ok: true,
      text: team.update(id, {
        who: str(body.who)!,
        ...(name ? { name } : {}),
        ...(duty ? { duty } : {}),
        ...(layers ? { layers } : {}),
      }),
    });
    return;
  }
  // "manage" with an action; "reset" with "how" is its old name
  if ((body?.do === "manage" || body?.do === "reset") && str(body.who)) {
    const asked = body.do === "manage" ? body.action : body.how;
    const action =
      asked === "stop" ||
      asked === "restart" ||
      asked === "refresh" ||
      asked === "clear" ||
      asked === "compact"
        ? asked
        : undefined;
    reply(200, {
      ok: true,
      text: action
        ? team.manage(id, str(body.who)!, action)
        : 'Say what to do: "action": "stop", "compact", "refresh" or "restart".',
    });
    return;
  }
  if (body?.do === "retire" && str(body.who)) {
    reply(200, { ok: true, text: team.retire(id, str(body.who)!) });
    return;
  }
  const waiting = { via: "http" as const, waitMs: httpWaitFor(ctx, id), signal: gone.signal };
  // whoever the user trusts to decide in their place (server/trusted.ts):
  // any chat asks, and a trusted chat sees and answers cards, reads a chat
  // and stops a turn — the same calls as the tools
  if (body?.do === "trusted") {
    const options = list(body.options);
    const question = str(body.question) ?? str(body.message);
    const ask = str(body.ask);
    reply(200, {
      ok: true,
      ...(await askTrusted(
        ctx,
        id,
        { ...(question ? { question } : {}), ...(options ? { options } : {}), ...(ask ? { ask } : {}) },
        waiting,
      )),
    });
    return;
  }
  if (body?.do === "cards") {
    reply(200, { ok: true, text: listCards(ctx, id) });
    return;
  }
  if (body?.do === "answer" && str(body.card)) {
    const answers = Array.isArray(body.answers)
      ? (body.answers as unknown[]).map((one) => {
          const { picked, other } = (one ?? {}) as Record<string, unknown>;
          const chosen = list(picked);
          return { ...(chosen ? { picked: chosen } : {}), ...(typeof other === "string" ? { other } : {}) };
        })
      : undefined;
    reply(200, {
      ok: true,
      text: answerCard(ctx, id, {
        card: str(body.card)!,
        ...(typeof body.allow === "boolean" ? { allow: body.allow } : {}),
        ...(body.always === true ? { always: true } : {}),
        ...(answers ? { answers } : {}),
        ...(body.dismiss === true ? { dismiss: true } : {}),
      }),
    });
    return;
  }
  if (body?.do === "read" && str(body.chat)) {
    const last = typeof body.last === "number" ? body.last : undefined;
    reply(200, { ok: true, text: readChat(ctx, id, { chat: str(body.chat)!, ...(last ? { last } : {}) }) });
    return;
  }
  if (body?.do === "stop" && str(body.chat)) {
    reply(200, { ok: true, text: stopChat(ctx, id, { chat: str(body.chat)! }) });
    return;
  }
  if (body?.do === "add") {
    const layers = list(body.layers);
    const model = str(body.model);
    const message = str(body.message);
    const layer = str(body.layer);
    const name = str(body.name);
    const duty = str(body.duty);
    const mode = body.reply === "wait" || body.reply === "none" ? body.reply : "later";
    reply(200, {
      ok: true,
      text: await team.add(
        id,
        {
          ...(layer ? { layer } : {}),
          ...(name ? { name } : {}),
          ...(duty ? { duty } : {}),
          ...(layers ? { layers } : {}),
          ...(model ? { model } : {}),
          ...(message ? { message, reply: mode } : {}),
        },
        waiting,
      ),
    });
    return;
  }
  if (body?.do === "wait" && typeof body.letter === "string") {
    reply(200, { ok: true, ...(await waitAnswer(ctx, id, body.letter, waiting)) });
    return;
  }
  // the accounts and their limits, and a chat put on another model or
  // account (server/chatSwitch.ts)
  if (body?.do === "accounts") {
    reply(200, { ok: true, text: accountsReport(ctx, id) });
    return;
  }
  if (body?.do === "switch") {
    const to = str(body.to);
    const model = str(body.model);
    const account = str(body.account);
    const effort = str(body.effort);
    reply(200, {
      ok: true,
      text: await switchChat(ctx, id, {
        ...(to ? { to } : {}),
        ...(model ? { model } : {}),
        ...(account ? { account } : {}),
        ...(effort ? { effort } : {}),
      }),
    });
    return;
  }
  // the answer comes back by default, the same as from the tool — held
  // for, or, for a lead, "later"
  const mode =
    body?.reply === "wait" || body?.reply === "later" || body?.reply === "none" ? body.reply : undefined;
  if (body?.do === "project" && typeof body.project === "string" && typeof body.message === "string") {
    reply(200, {
      ok: true,
      ...(await askProject(
        ctx,
        id,
        { project: body.project, message: body.message, ...(mode ? { reply: mode } : {}) },
        waiting,
      )),
    });
    return;
  }
  if (body?.do !== "send" || typeof body.to !== "string" || typeof body.message !== "string") {
    reply(400, {
      ok: false,
      error:
        'send {"do": "list"}, {"do": "send", "to": "<handle>", "message": "..."}, {"do": "project", "project": "<name or path>", "message": "..."}, {"do": "wait", "letter": "<id>"}, {"do": "accounts"} or {"do": "switch", "to"?, "model"?, "account"?, "effort"?} — and, for a lead or a liaison, {"do": "team"}, {"do": "add", ...}, {"do": "update", ...}, {"do": "manage", ...} or {"do": "retire", ...}',
    });
    return;
  }
  const delivery = body.delivery === "queue" ? "queue" : "interrupt";
  reply(200, {
    ok: true,
    ...(await sendLetter(
      ctx,
      id,
      {
        to: body.to,
        message: body.message,
        ...(mode ? { reply: mode } : {}),
        delivery,
        ...(body.hard === true ? { hard: true } : {}),
      },
      waiting,
    )),
  });
}

/**
 * POST /library/<channelId> — the `ruri` command a session runs in its
 * shell (server/library.ts): the arguments as repeated `a` fields and the
 * shell's directory as `cwd`, form-encoded, answered as plain text for
 * the command to print — 200 when it did what was asked, 400 when not.
 * The chat's id is the right to change its project's library, as with
 * the bridge and talk.
 */
async function serveLibraryCall(
  ctx: ServerContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const reply = (status: number, text: string): void => {
    res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
    // the command prints it with a newline of its own
    res.end(text.replace(/\n+$/, ""));
  };
  const id = (req.url ?? "").slice("/library/".length).split("?")[0] ?? "";
  const host = id && ctx.store.sessionIds().includes(id) ? libraryHost(ctx, id) : undefined;
  if (!host) {
    reply(404, "ruri: this session's chat is gone");
    return;
  }
  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await readBody(req, 1024 * 1024));
  } catch (err) {
    reply(400, `ruri: bad request: ${errorMessage(err)}`);
    return;
  }
  const argv = form.getAll("a");
  // the project's task list (server/workers.ts), for any of its chats
  if (argv[0]?.toLowerCase() === "tasks") {
    const project = ownerProject(ctx, id);
    const task = argv[1] !== undefined ? Number(argv[1]) : undefined;
    reply(
      project ? 200 : 400,
      project
        ? tasksText(ctx, project.id, task !== undefined && Number.isFinite(task) ? task : undefined)
        : "ruri: this chat belongs to no project, so it has no task list",
    );
    return;
  }
  // the memory's commands first (server/memoryCli.ts); the rest are the
  // library's, and help is both
  const memory = await runMemoryCommand(ctx, id, argv).catch((err: unknown) => {
    warn("memory", err, "runMemoryCommand");
    return { ok: false, text: `ruri ${argv[0] ?? ""} failed: ${errorMessage(err)}` };
  });
  if (memory) {
    reply(memory.ok ? 200 : 400, memory.text);
    return;
  }
  const answer = await runLibrary(host, argv, form.get("cwd") ?? undefined);
  const help =
    ["help", "-h", undefined].includes(argv[0]?.toLowerCase()) ||
    (!answer.ok && answer.text.startsWith("ruri: no command"));
  reply(answer.ok ? 200 : 400, help ? `${answer.text}\n\n${MEMORY_HELP}` : answer.text);
}

/**
 * The routes, as one handler. `admitted` is for a request another door has
 * already checked — sharing's (server/sharing.ts), which has seen a paired
 * device's key — so the local window's origin and token rules are not
 * asked of it a second time.
 */
export function createRequestHandler(
  ctx: ServerContext,
): (req: http.IncomingMessage, res: http.ServerResponse, admitted?: boolean) => void {
  const { options } = ctx;
  return (req, res, admitted = false) => {
    const method = req.method ?? "GET";
    if (!admitted && method !== "GET" && method !== "HEAD") {
      // Anything that changes something needs the page's own origin (or
      // none) and the token. The exceptions are the bridge, talk and
      // library calls, whose session id is their capability — harnesses
      // curl them from shells with no token in hand — but they still
      // refuse a browser's Origin.
      const pathname = (req.url ?? "/").split("?")[0] ?? "/";
      const bridgeCall =
        (pathname.startsWith("/bridge/") && !pathname.startsWith("/bridge/preview/")) ||
        pathname.startsWith("/talk/") ||
        pathname.startsWith("/library/") ||
        isDeskPath(pathname) ||
        isRuriMcpPath(pathname);
      if (!originAllowed(req.headers.origin, ctx.listeningPort, !options.staticDir)) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (!bridgeCall && !tokenMatches(presentedToken(req), options.token)) {
        res.writeHead(401);
        res.end();
        return;
      }
    }
    if (req.url === "/healthz") {
      res.writeHead(200, { "content-type": "application/json" });
      // the pid is how the next launch tells a ruri that outlived its app
      // from some other program on the port — see server/port.ts
      res.end(JSON.stringify({ ok: true, service: "ruri", pid: options.appPid ?? process.pid }));
      return;
    }
    // every project's state, for the phone: never open, as other GETs are
    // here — the token on this port, a paired device's key through sharing
    if (isStatusPath((req.url ?? "/").split("?")[0] ?? "/")) {
      if (
        !admitted &&
        (!originAllowed(req.headers.origin, ctx.listeningPort, !options.staticDir) ||
          !tokenMatches(presentedToken(req), options.token))
      ) {
        res.writeHead(401);
        res.end();
        return;
      }
      serveStatus(ctx, req, res);
      return;
    }
    // a chat's conversation and prompts into it, for the phone: the same
    // door as the status
    if (isPhoneChatPath((req.url ?? "/").split("?")[0] ?? "/")) {
      if (
        !admitted &&
        (!originAllowed(req.headers.origin, ctx.listeningPort, !options.staticDir) ||
          !tokenMatches(presentedToken(req), options.token))
      ) {
        res.writeHead(401);
        res.end();
        return;
      }
      void servePhoneChat(ctx, req, res).catch((err: unknown) => {
        warn("phone", err, "chat request");
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return;
    }
    if (req.url === "/music/playlists") {
      res.writeHead(200, { ...MUSIC_CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ playlists: scanMusic(ctx.musicRoot()) }));
      return;
    }
    if (req.url?.startsWith("/music/track?")) {
      serveTrack(req, res, ctx.musicRoot());
      return;
    }
    if (req.url?.startsWith("/uploads/")) {
      serveUpload(req, res, admitted);
      return;
    }
    if (req.url?.startsWith("/bridge/preview/")) {
      serveBridgePreview(req, res);
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/bridge/")) {
      void serveBridgeCall(ctx, req, res);
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/talk/")) {
      void serveTalkCall(ctx, req, res);
      return;
    }
    // an agent's desk tools (server/deskMcp.ts): the chat's id is the key,
    // as the bridge's is, and only on this computer's own door
    if (!admitted && isDeskPath((req.url ?? "/").split("?")[0] ?? "/")) {
      void serveDeskCall(ctx, req, res).catch((err: unknown) => {
        warn("desk", err, "a desk call");
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return;
    }
    // ruri's and the bridge's Streamable HTTP MCP endpoints (server/ruriMcp.ts),
    // for every harness that connects to session MCP (Antigravity, Codex, ACP)
    if (!admitted && isRuriMcpPath((req.url ?? "/").split("?")[0] ?? "/")) {
      void serveRuriMcp(ctx, req, res).catch((err: unknown) => {
        warn("mcp", err, "a ruri mcp call");
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/library/")) {
      void serveLibraryCall(ctx, req, res);
      return;
    }
    if (req.url?.startsWith("/readfile?")) {
      ctx.readable.serveReadFile(req, res);
      return;
    }
    // an invite's words, for `ruri --invite` on a computer nobody is
    // sitting at — and, for a device signed in here over SSH, a key with no
    // invite at all (server/sharing.ts pairDirect), or a phone's, scoped to
    // the status ({"scope": "status"}): this computer's own door only,
    // token and all, never one come in through sharing
    if (
      req.method === "POST" &&
      (req.url === "/sharing/invite" || req.url === "/sharing/phone" || req.url === "/sharing/pair-local")
    ) {
      const answer = (made: Promise<unknown>) =>
        made.then(
          (value) => {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify(value));
          },
          (err: unknown) => {
            res.writeHead(500, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: errorMessage(err) }));
          },
        );
      if (req.url === "/sharing/invite") {
        void answer(ctx.sharing.invite());
        return;
      }
      // a phone's QR code — its link opens the app on a simulator too
      // (xcrun simctl openurl booted '<link>')
      if (req.url === "/sharing/phone") {
        void answer(ctx.sharing.phoneCode());
        return;
      }
      if (admitted) {
        res.writeHead(403);
        res.end();
        return;
      }
      void readBody(req, 4096)
        .then((text) => JSON.parse(text || "{}") as { name?: unknown; scope?: unknown })
        .then((body) => {
          const scoped = readScope(body.scope);
          if (!scoped) throw new Error(`no such scope: ${String(body.scope)} — "status", or none`);
          return answer(ctx.sharing.pairDirect(body.name, scoped.scope));
        })
        .catch((err: unknown) => {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: `bad request: ${errorMessage(err)}` }));
        });
      return;
    }
    // a project handed to or from another computer (server/moveProject.ts):
    // the token on this port, a paired computer's own key through sharing —
    // its reads as much as its writes, since they are the whole project
    if (isMovePath((req.url ?? "/").split("?")[0] ?? "/")) {
      if (
        !admitted &&
        (!originAllowed(req.headers.origin, ctx.listeningPort, !options.staticDir) ||
          !tokenMatches(presentedToken(req), options.token))
      ) {
        res.writeHead(401);
        res.end();
        return;
      }
      serveMove(ctx, req, res);
      return;
    }
    // the screens there are to open here, for the phone: this computer's
    // own and agents' desks — the token on this port, a key through sharing
    if ((req.url ?? "/").split("?")[0] === "/desk/screens" && req.method === "GET") {
      if (!admitted && !tokenMatches(presentedToken(req), options.token)) {
        res.writeHead(401);
        res.end();
        return;
      }
      void listAgentDesks().then((desks) => {
        const screens: DeskScreens = { computer: computerName(), screen: ctx.desks.available(), desks };
        res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(JSON.stringify(screens));
      });
      return;
    }
    // this computer's screen as a page, for another device's window to
    // show in itself (server/desks.ts): it mints a token, so it takes a key
    if ((req.url ?? "/").split("?")[0] === "/desk/view" && req.method === "GET") {
      if (!admitted && !tokenMatches(presentedToken(req), options.token)) {
        res.writeHead(401);
        res.end();
        return;
      }
      serveDeskView(ctx.desks, req, res);
      return;
    }
    // a screen's element and stream, passed to the screen helper
    // (server/desks.ts) — only those, and the stream needs its own token
    if (req.url?.startsWith("/desk/")) {
      ctx.desks.serve(req, res);
      return;
    }
    if (options.staticDir && (req.method === "GET" || req.method === "HEAD")) {
      serveStatic(options.staticDir, req, res, admitted);
      return;
    }
    res.writeHead(404);
    res.end();
  };
}

export function createHttpServer(ctx: ServerContext): http.Server {
  const handle = createRequestHandler(ctx);
  return http.createServer((req, res) => handle(req, res));
}
