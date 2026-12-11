/**
 * Streamable HTTP MCP endpoints for ruri's own tools (`ruri` and `bridge`),
 * so every harness that supports session MCP (Antigravity, Codex, ACP agents)
 * gets the exact same typed tools, schemas, inline screenshot images, and
 * wait slices as Claude Code — without falling back to shell `curl` calls.
 *
 *   POST /ruri-mcp/<chatId>    ruri tools (talk, team, context/compact,
 *                              components, trusted, folder agent, or Home)
 *   POST /bridge-mcp/<chatId>  bridge tools (hidden browser & native apps)
 *
 * Security matches /desk-mcp/<chatId>: loopback-only (never through sharing),
 * refuses browser Origins, and scopes every call to a known chat id.
 */
import type * as http from "node:http";
import type { SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { leadOf } from "../shared/protocol.js";
import { bridgeToolList } from "./bridge.js";
import { ownerProject } from "./channel.js";
import { componentToolList } from "./components.js";
import type { ServerContext } from "./context.js";
import { folderAgentTools } from "./folderAgents.js";
import { talkHost } from "./handlers/talk.js";
import { teamHost } from "./handlers/team.js";
import { isTrusted, trustedHost } from "./handlers/trusted.js";
import { errorMessage } from "./log.js";
import { HOME_ID, managerToolList } from "./manager.js";
import { contextTools } from "./selfCompaction.js";
import { PLAIN_TALK_TOOLS, sessionsMode } from "./sessionsMode.js";
import { talkTools } from "./talk.js";
import { teamTools, type Head } from "./team.js";
import { trustedTools } from "./trusted.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mixed-schema tool list
type AnyTool = SdkMcpToolDefinition<any>;

function known(ctx: ServerContext, chatId: string): boolean {
  return chatId === HOME_ID || !!ctx.store.findSession(chatId) || !!ctx.store.get(chatId);
}

/** The `ruri` MCP tools for `chatId` — shared verbatim by Claude's in-process
 *  MCP server and the HTTP `/ruri-mcp/<chatId>` endpoint. */
export function buildRuriToolList(ctx: ServerContext, chatId: string): AnyTool[] {
  if (chatId === HOME_ID) return managerToolList(ctx.managerHost) as AnyTool[];
  const owner = ownerProject(ctx, chatId);
  const seat = owner?.sessions.find((session) => session.id === chatId);
  const folderAgent = owner?.folderAgent !== undefined;
  const plain = sessionsMode(ctx) || folderAgent;
  const head: Head | undefined =
    !owner || plain
      ? undefined
      : seat?.liaison
        ? "liaison"
        : leadOf(owner)?.id === chatId
          ? "lead"
          : undefined;
  const trusted = !!owner && isTrusted(ctx, chatId);
  return componentToolList(ctx.componentHost, chatId, [
    ...(plain
      ? talkTools(talkHost(ctx), chatId, false, true).filter(
          (t) =>
            PLAIN_TALK_TOOLS.includes(`mcp__ruri__${t.name}`) && !(folderAgent && t.name === "ask_project"),
        )
      : talkTools(talkHost(ctx), chatId, !!head)),
    ...(folderAgent ? folderAgentTools(ctx, chatId) : []),
    ...(owner ? contextTools(ctx, chatId) : []),
    ...(head ? teamTools(teamHost(ctx), chatId) : []),
    ...(owner ? trustedTools(trustedHost(ctx), chatId, trusted) : []),
  ]);
}

/** The `bridge` MCP tools for `chatId` — shared verbatim by Claude's in-process
 *  MCP server and the HTTP `/bridge-mcp/<chatId>` endpoint. */
export function buildBridgeToolList(ctx: ServerContext, chatId: string): AnyTool[] {
  const owner = ownerProject(ctx, chatId);
  return bridgeToolList(ctx.options.bridge, { channelId: chatId, projectId: owner?.id ?? chatId });
}

/** Convert an SDK tool's Zod raw shape into an MCP JSON Schema object. */
function toolSchema(def: AnyTool): Record<string, unknown> {
  try {
    const schema = z.toJSONSchema(z.object(def.inputSchema)) as Record<string, unknown>;
    const { $schema: _drop, ...rest } = schema;
    return rest;
  } catch {
    return { type: "object", properties: {} };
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
  if (res.destroyed) return;
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

async function answerRpc(serverName: "ruri" | "bridge", tools: AnyTool[], msg: RpcRequest): Promise<unknown> {
  if (msg.id === undefined || msg.id === null) return undefined;
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id, result });
  const error = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion:
          typeof msg.params?.["protocolVersion"] === "string" ? msg.params["protocolVersion"] : "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: serverName, version: "1.0.0" },
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: tools.map((def) => ({
          name: def.name,
          description: def.description,
          inputSchema: toolSchema(def),
        })),
      });
    case "tools/call": {
      const name = typeof msg.params?.["name"] === "string" ? msg.params["name"] : "";
      const def = tools.find((t) => t.name === name);
      if (!def) return error(-32602, `unknown tool: ${name}`);
      const parsed = z.object(def.inputSchema).safeParse(msg.params?.["arguments"] ?? {});
      if (!parsed.success) {
        const issues = parsed.error.issues
          .map((i) => `${i.path.join(".") || "args"}: ${i.message}`)
          .join("; ");
        return reply({
          content: [{ type: "text", text: `bad arguments for ${name}: ${issues}` }],
          isError: true,
        });
      }
      try {
        return reply(await def.handler(parsed.data, {}));
      } catch (err) {
        return reply({
          content: [{ type: "text", text: errorMessage(err) }],
          isError: true,
        });
      }
    }
    default:
      return error(-32601, `no such method: ${String(msg.method)}`);
  }
}

/** Whether a pathname targets ruri's or the bridge's HTTP MCP endpoint. */
export function isRuriMcpPath(pathname: string): boolean {
  return pathname.startsWith("/ruri-mcp/") || pathname.startsWith("/bridge-mcp/");
}

/** Serve POST /ruri-mcp/<chatId> and POST /bridge-mcp/<chatId>. */
export async function serveRuriMcp(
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
  const serverName = kind === "bridge-mcp" ? "bridge" : "ruri";
  const tools = serverName === "bridge" ? buildBridgeToolList(ctx, chatId) : buildRuriToolList(ctx, chatId);
  const batch = Array.isArray(body);
  const answers = (
    await Promise.all(
      (batch ? (body as RpcRequest[]) : [body as RpcRequest]).map((m) => answerRpc(serverName, tools, m)),
    )
  ).filter((a) => a !== undefined);
  if (!answers.length) {
    res.writeHead(202);
    res.end();
    return;
  }
  json(res, 200, batch ? answers : answers[0]);
}
