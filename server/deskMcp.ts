/**
 * Desks for agents: a Linux computer of their own (a hollow VM, on a host
 * the user picks) to test what they build in, instead of the user's screen.
 *
 * The tools are bangboo's, run by the screen helper's gateway
 * (server/desks.ts), which sleeps until a tool is called and again ten
 * minutes after the last; a desk itself stops on its host after a quiet
 * spell (hollow's --idle). Nothing runs per chat: every chat reaches the
 * same gateway through ruri's own server.
 *
 *   POST /desk-mcp/<chatId>   MCP over HTTP, for Claude (mcpServers.desk)
 *   POST /desk-call/<chatId>  {"tool", "args"} → {ok, text, images}, for
 *                             every other harness, as the bridge's is
 *
 * The chat's id is the capability, as it is for the bridge and talk: these
 * refuse a browser's Origin, and a chat ruri doesn't know.
 *
 * The user's own desktop is not an agent's: a desk on host "local" is
 * refused here whatever bangboo would allow.
 */
import * as fs from "node:fs";
import type * as http from "node:http";
import * as path from "node:path";
import { bridgeDir } from "./configDir.js";
import type { ServerContext } from "./context.js";
import type { DeskResult, DeskTool } from "./desks.js";
import { errorMessage, warn } from "./log.js";
import { HOME_ID } from "./manager.js";

/** The pref naming the host desks start on when an agent names none. */
export const DESK_HOST_PREF = "ruri-desk-host";

/** Tools that are the user's business, not an agent's: a live-view link
 *  is for a person to open. */
const HIDDEN = new Set(["desk_view"]);

/** The desk tools as Claude names them, for auto-allow. */
export function deskToolNames(tools: DeskTool[]): string[] {
  return tools.filter((t) => !HIDDEN.has(t.name)).map((t) => `mcp__desk__${t.name}`);
}

/** Why a call is refused, if it is: anything aimed at the user's own
 *  screen. */
export function refusedCall(name: string, args: unknown): string | undefined {
  if (HIDDEN.has(name)) return `${name} is the user's, not an agent's.`;
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const aims = [a["host"], a["desk"]].filter((v): v is string => typeof v === "string");
  if (aims.some((v) => v === "local" || v.startsWith("local/"))) {
    return "The user's own screen is theirs: start a desk of your own with desk_new instead.";
  }
  return undefined;
}

/** A call's arguments with the user's chosen host filled in, when the
 *  agent named none for a new desk. */
export function withHost(name: string, args: unknown, host: string | undefined): unknown {
  if (name !== "desk_new" || !host) return args;
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  return typeof a["host"] === "string" && a["host"] ? a : { ...a, host };
}

/** The tools a chat is offered, with what it may not do left out. */
export function offered(tools: DeskTool[]): DeskTool[] {
  return tools.filter((t) => !HIDDEN.has(t.name));
}

/** Whether a chat is one ruri runs. */
function known(ctx: ServerContext, chatId: string): boolean {
  return chatId === HOME_ID || !!ctx.store.findSession(chatId) || !!ctx.store.get(chatId);
}

/** Run one tool for a chat, refusals and the chosen host applied. */
export async function runDeskTool(
  ctx: ServerContext,
  chatId: string,
  name: string,
  args: unknown,
): Promise<DeskResult> {
  const refused = refusedCall(name, args);
  if (refused) return { content: [{ type: "text", text: refused }], isError: true };
  const host = ctx.prefs.all()[DESK_HOST_PREF];
  try {
    // this Mac's own desk host sleeps until a call may want it
    await ctx.localDesks.wakeFor(name, args, typeof host === "string" ? host : undefined);
    const result = await ctx.desks.callTool(
      chatId,
      name,
      withHost(name, args, typeof host === "string" ? host : undefined),
    );
    if (!Array.isArray(result?.content)) {
      const said = (result as unknown as { error?: string })?.error;
      return { content: [{ type: "text", text: said ?? "The desk helper gave no answer." }], isError: true };
    }
    return result;
  } catch (err) {
    return { content: [{ type: "text", text: `The desk helper: ${errorMessage(err)}` }], isError: true };
  }
}

function readBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    req.on("error", reject);
  });
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

/** One JSON-RPC message of MCP's, answered; undefined for a notification. */
async function answerRpc(ctx: ServerContext, chatId: string, msg: RpcRequest): Promise<unknown> {
  if (msg.id === undefined || msg.id === null) return undefined;
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id, result });
  const error = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion:
          typeof msg.params?.["protocolVersion"] === "string" ? msg.params["protocolVersion"] : "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "desk", version: "1.0.0" },
      });
    case "ping":
      return reply({});
    case "tools/list":
      try {
        return reply({ tools: offered(await ctx.desks.tools()) });
      } catch (err) {
        return error(-32000, errorMessage(err));
      }
    case "tools/call": {
      const name = typeof msg.params?.["name"] === "string" ? msg.params["name"] : "";
      if (!name) return error(-32602, "no tool named");
      return reply(await runDeskTool(ctx, chatId, name, msg.params?.["arguments"] ?? {}));
    }
    default:
      return error(-32601, `no such method: ${String(msg.method)}`);
  }
}

/** Whether a path is one of the desk endpoints. */
export function isDeskPath(pathname: string): boolean {
  return pathname.startsWith("/desk-mcp/") || pathname.startsWith("/desk-call/");
}

/** Serve /desk-mcp/<chat> and /desk-call/<chat>. */
export async function serveDeskCall(
  ctx: ServerContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const pathname = (req.url ?? "/").split("?")[0] ?? "/";
  const [, kind, chatId = ""] = pathname.split("/");
  if (req.headers.origin !== undefined || !known(ctx, chatId)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (req.method !== "POST") {
    // no stream of server-sent events: every answer comes in its reply
    res.writeHead(405, { allow: "POST" });
    res.end();
    return;
  }
  let body: unknown;
  try {
    body = await readBody(req);
  } catch (err) {
    json(res, 400, { ok: false, error: errorMessage(err) });
    return;
  }
  if (kind === "desk-mcp") {
    const batch = Array.isArray(body);
    const answers = (
      await Promise.all(
        (batch ? (body as RpcRequest[]) : [body as RpcRequest]).map((m) => answerRpc(ctx, chatId, m)),
      )
    ).filter((a) => a !== undefined);
    if (!answers.length) {
      res.writeHead(202);
      res.end();
      return;
    }
    json(res, 200, batch ? answers : answers[0]);
    return;
  }
  const ask = (body ?? {}) as { tool?: unknown; args?: unknown };
  if (typeof ask.tool !== "string") {
    json(res, 400, { ok: false, error: 'Say which tool: {"tool": "<name>", "args": {...}}' });
    return;
  }
  const result = await runDeskTool(ctx, chatId, ask.tool, ask.args ?? {});
  json(res, 200, plainAnswer(chatId, result));
}

/** A tool's answer for a harness reading JSON: its words, and each
 *  picture as a file it can read. */
export function plainAnswer(
  chatId: string,
  result: DeskResult,
): { ok: boolean; text: string; images: string[]; error?: string } {
  const text = result.content
    .filter((c) => c.type === "text")
    .map((c) => c.text ?? "")
    .join("\n");
  const images: string[] = [];
  const dir = bridgeDir(chatId);
  for (const [i, c] of result.content.entries()) {
    if (c.type !== "image" || !c.data) continue;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const ext = c.mimeType === "image/jpeg" ? "jpg" : "png";
      const file = path.join(dir, `desk-${Date.now()}-${i}.${ext}`);
      fs.writeFileSync(file, Buffer.from(c.data, "base64"));
      images.push(file);
    } catch (err) {
      warn("desk", err, "saving a desk picture");
    }
  }
  return result.isError ? { ok: false, text, images, error: text } : { ok: true, text, images };
}

/* ── what a session is told ─────────────────────────────────────── */

const WHY =
  "Test what you build there, not on the user's computer: they are working on it, and a desk is yours alone. A desk boots in about twenty seconds the first time and stays up while you use it; it stops by itself after a quiet spell, so desk_new again in a later turn (the same name reattaches while it runs).";

const HOW =
  "To test a project there: push or copy it in (shell with git clone, or file_upload), start it with shell (background for servers and GUI apps), then open it in the desk's Chromium (browser_open) or drive the screen (computer). Every action answers with a picture.";

/** Said ahead of the bridge's own words when a chat has a desk. */
export function bridgeAsFallback(): string {
  return "Test in your desk first. The bridge below runs on the user's own computer: use it only for what a Linux desk can't run (a macOS app, the iOS simulator, ruri's own window), and for app_launch ask the user first.";
}

/** For a Claude session, which holds the tools (mcp__desk__*). */
export function deskToolBriefing(): string {
  return [
    "<ruri:desk>",
    "You have a computer of your own for testing: the mcp__desk__* tools. desk_new starts a desk, a Linux VM with a screen, Chromium, a terminal, python3 and git, on a host the user has given ruri.",
    WHY,
    HOW,
    "</ruri:desk>",
  ].join("\n");
}

/** For every other harness: the same over HTTP. */
export function deskHttpBriefing(endpoint: string, tools: DeskTool[]): string {
  return [
    "<ruri:desk>",
    `You have a computer of your own for testing: a desk, a Linux VM with a screen, Chromium, a terminal, python3 and git, on a host the user has given ruri. POST JSON to ${endpoint} as {"tool": "<name>", "args": {...}}; it answers {"ok": true, "text": "...", "images": ["<png path>"]} or {"ok": false, "error": "..."}. Read an image path to look at it. For example:`,
    `  curl -s -X POST ${endpoint} -H 'content-type: application/json' -d '{"tool":"desk_new","args":{"name":"test"}}'`,
    `Tools: ${offered(tools)
      .map((t) => t.name)
      .join(
        " · ",
      )}. Their arguments are as bangboo describes them; desk_new {name?, host?, mem_mb?}, shell {command, background?}, browser_open {url}, computer {action, …}.`,
    WHY,
    HOW,
    "Keep the endpoint to yourself.",
    "</ruri:desk>",
  ].join("\n");
}
