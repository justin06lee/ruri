import { describe, expect, test } from "bun:test";
import * as http from "node:http";
import type { BridgeHost } from "./bridge.js";
import type { ServerContext } from "./context.js";
import { HOME_ID } from "./manager.js";
import { isRuriMcpPath, serveRuriMcp } from "./ruriMcp.js";
import { createRequestHandler } from "./routes.js";

function makeCtx(bridge?: BridgeHost): ServerContext {
  const session = { id: "chat-1", title: "Lead", model: "antigravity:gemini-4-neon" };
  const project = { id: "proj-1", name: "demo", path: "/tmp/demo", sessions: [session] };
  return {
    options: { bridge },
    store: {
      findSession: (id: string) => (id === "chat-1" ? { project, session } : undefined),
      get: (id: string) => (id === "proj-1" ? project : undefined),
      defaultModel: () => "antigravity:gemini-4-neon",
      isMember: () => false,
    },
    prefs: { all: () => ({}) },
    turns: { contexts: new Map([["chat-1", { tokens: 12_000, window: 1_048_576 }]]) },
    archive: {
      contextTokens: () => 12_000,
      contextWindowOf: () => 1_048_576,
    },
    models: {
      windows: new Map([["antigravity:gemini-4-neon", 1_048_576]]),
      registry: {
        parse: () => ({ providerId: "antigravity", model: "gemini-4-neon" }),
        supportsSessionMcp: () => true,
      },
    },
    manager: {
      harnessFor: () => "antigravity",
      backgroundWork: () => ({ agents: 0, scripts: 0 }),
    },
    componentHost: {
      propose: async () => null,
      list: () => [],
    },
    managerHost: {
      openProject: () => "opened",
      newProject: () => "created",
      hideProject: () => "hidden",
      unhideProject: () => "unhidden",
      closeProject: () => "closed",
      listProjects: () => [project],
      findProjects: () => [],
    },
    trusted: { has: () => false },
    talk: { policy: () => ({ everyone: { to: "anyone", projects: [] }, projects: {} }) },
  } as unknown as ServerContext;
}

async function withServer(ctx: ServerContext, run: (base: string) => Promise<void>): Promise<void> {
  const server = http.createServer((req, res) => {
    void serveRuriMcp(ctx, req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Streamable HTTP MCP endpoints (/ruri-mcp and /bridge-mcp)", () => {
  test("matches ruri-mcp and bridge-mcp paths", () => {
    expect(isRuriMcpPath("/ruri-mcp/chat-1")).toBe(true);
    expect(isRuriMcpPath("/bridge-mcp/chat-1")).toBe(true);
    expect(isRuriMcpPath("/talk/chat-1")).toBe(false);
  });

  test("serves ruri tools (including Home and context) over JSON-RPC MCP", async () => {
    await withServer(makeCtx(), async (base) => {
      const init = await fetch(`${base}/ruri-mcp/chat-1`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      });
      expect(init.status).toBe(200);
      expect(
        ((await init.json()) as { result: { serverInfo: { name: string } } }).result.serverInfo.name,
      ).toBe("ruri");

      const list = await fetch(`${base}/ruri-mcp/chat-1`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      });
      const tools = ((await list.json()) as { result: { tools: Array<{ name: string }> } }).result.tools;
      expect(tools.map((t) => t.name)).toContain("context");
      expect(tools.map((t) => t.name)).toContain("compact");
      expect(tools.map((t) => t.name)).toContain("name_component");

      // Notifications (no id) get 202 Accepted
      const notify = await fetch(`${base}/ruri-mcp/chat-1`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      });
      expect(notify.status).toBe(202);

      // Home serves manager tools (list_projects, open_project, ...)
      const homeCall = await fetch(`${base}/ruri-mcp/${HOME_ID}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "list_projects", arguments: {} },
        }),
      });
      const homeBody = (await homeCall.json()) as { result: { content: Array<{ text: string }> } };
      expect(homeBody.result.content[0]?.text).toContain("demo (/tmp/demo)");
    });
  });

  test("serves bridge tools with inline PNG image blocks (parity with Claude)", async () => {
    const png = Buffer.from("fake-png-bytes");
    const bridge: BridgeHost = {
      run: async () => ({ text: "Loaded example", image: { png, path: "/tmp/shot.png" } }),
      close: async () => {},
      takeover: async () => {},
      release: async () => {},
      states: () => ({}),
      onState: () => {},
      closeAll: async () => {},
    };
    await withServer(makeCtx(bridge), async (base) => {
      const res = await fetch(`${base}/bridge-mcp/chat-1`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "web_open", arguments: { url: "http://localhost:5173" } },
        }),
      });
      const body = (await res.json()) as {
        result: { content: Array<{ type: string; text?: string; data?: string; mimeType?: string }> };
      };
      expect(body.result.content).toEqual([
        { type: "text", text: "Loaded example" },
        { type: "image", data: png.toString("base64"), mimeType: "image/png" },
      ]);
    });
  });

  test("refuses browser origins and unknown chat ids", async () => {
    await withServer(makeCtx(), async (base) => {
      const badOrigin = await fetch(`${base}/ruri-mcp/chat-1`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://evil.test" },
        body: "{}",
      });
      expect(badOrigin.status).toBe(403);

      const badChat = await fetch(`${base}/ruri-mcp/nope`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect(badChat.status).toBe(403);
    });
  });

  test("createRequestHandler exempts /ruri-mcp and /bridge-mcp from the UI bearer token (keyed by chat id)", async () => {
    const ctx = makeCtx();
    (ctx as unknown as { listeningPort: number }).listeningPort = 0;
    (ctx.options as unknown as { token?: string }).token = "secret-ui-token";
    const handle = createRequestHandler(ctx);
    const server = http.createServer((req, res) => handle(req, res));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    (ctx as unknown as { listeningPort: number }).listeningPort = port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/ruri-mcp/chat-1`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      });
      expect(res.status).toBe(200);
      expect(
        ((await res.json()) as { result: { serverInfo: { name: string } } }).result.serverInfo.name,
      ).toBe("ruri");

      // Browser origins are still refused with 403
      const browser = await fetch(`http://127.0.0.1:${port}/ruri-mcp/chat-1`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://evil.test" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }),
      });
      expect(browser.status).toBe(403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
