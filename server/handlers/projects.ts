/**
 * The projects: opened, closed, renamed, starred and hidden, put on a
 * Claude account, a member taken off a team, a terminal's chat brought
 * onto one — and the same moves as the Home agent makes them through its
 * tools.
 */
import { removeLibrarySkill } from "../library.js";
import { liveComponentsChanged } from "./components.js";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { WebSocket } from "ws";
import { harnessLabel, ideaDraftKey, type Project, type ServerMessage } from "../../shared/protocol.js";
import {
  adoptShared,
  pushSheet,
  rebuildCatchup,
  sheetMessage,
  touchProject,
  writeLayerSheets,
} from "../catchupBrief.js";
import { rebuildMemory } from "../memory.js";
import { withAnchors } from "../memoryCheck.js";
import type { MemoryChange } from "../memoryLog.js";
import { buildCompaction, removeTurnFiles } from "../compaction.js";
import type { ServerContext } from "../context.js";
import { busy } from "../channel.js";
import { dispatch } from "../dispatch.js";
import { findProjects } from "../finder.js";
import { openFolderAgent } from "../folderAgents.js";
import { errorMessage } from "../log.js";
import { HOME_ID, type ManagerHost } from "../manager.js";
import { expandPath } from "../projects.js";
import { importRecent, listRecent, titleOf } from "../recent.js";
import { talkChatsClosed } from "./talk.js";
import { pushTeam } from "./team.js";
import type { Handlers } from "./types.js";

/** Everything one chat accumulated, let go: its process, transcript,
 *  checkpoints, agents, queue, terminals and the rest. */
function forgetChat(ctx: ServerContext, sessionId: string, owner: Project | undefined): void {
  if (owner?.path) void ctx.checkpoints.forgetChannel(owner, sessionId).catch(() => undefined);
  ctx.manager.dispose(sessionId);
  ctx.archive.remove(sessionId);
  ctx.clients.forgetChannel(sessionId);
  removeTurnFiles(sessionId);
  for (const key of ctx.crew.remove(sessionId)) ctx.crewManager.dispose(key);
  ctx.agentLogs.remove(sessionId);
  ctx.drafts.remove(sessionId);
  ctx.tracker.removeProject(sessionId);
  ctx.turns.contexts.delete(sessionId);
  ctx.turns.progress.delete(sessionId);
  ctx.turns.sent.delete(sessionId);
  ctx.retries.cancelRetry(sessionId);
  ctx.queues.entries.delete(sessionId);
  ctx.queues.held.delete(sessionId);
  ctx.governor.unwait(sessionId);
  ctx.terminals.closeChannel(sessionId);
  ctx.bridge.closeBridge(sessionId);
}

/** Tear down one project: its lead, its team and everything they
 *  accumulated, and the project's own memory, sheets and library. */
export function closeProjectById(ctx: ServerContext, projectId: string): void {
  const closing = ctx.store.get(projectId);
  const chats = closing?.sessions.map((s) => s.id) ?? [];
  // messages between agents to and from its chats end with them
  talkChatsClosed(ctx, chats);
  for (const sessionId of chats) forgetChat(ctx, sessionId, closing);
  ctx.briefs.remove(projectId);
  ctx.memory.remove(projectId);
  ctx.ideas.removeProject(projectId);
  ctx.drafts.remove(ideaDraftKey(projectId));
  ctx.components.removeProject(projectId);
  removeLibrarySkill(projectId);
  ctx.ledger.removeProject(projectId);
  ctx.store.remove(projectId);
  ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
  ctx.clients.broadcast({ type: "sidebar", sidebar: ctx.store.sidebar() });
}

/** A member off its team for good — retired, or cleared for a fresh one
 *  in its place — and everything it accumulated with it. */
/** The sidebar's arrangement changed, or may have: every window gets it
 *  whole — the one that asked takes it as the word that its change landed
 *  (web store, sidebarChanges) — and the projects again when the order
 *  they are listed in moved with it. */
function arrange(ctx: ServerContext, change: () => void): void {
  const order = () =>
    ctx.store
      .list()
      .map((p) => p.id)
      .join("\n");
  const before = order();
  change();
  ctx.clients.broadcast({ type: "sidebar", sidebar: ctx.store.sidebar() });
  if (order() !== before) ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
}

export function closeMember(ctx: ServerContext, sessionId: string): void {
  const owner = ctx.store.findSession(sessionId)?.project;
  if (!owner || ctx.store.lead(owner.id)?.id === sessionId) return;
  talkChatsClosed(ctx, [sessionId]);
  forgetChat(ctx, sessionId, owner);
  ctx.store.removeMember(sessionId);
  ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
}

// What the Home agent's MCP tools may do to the app: open projects (and
// optionally hand their lead a first prompt), close them again, and see
// what's open.
export function createManagerHost(ctx: ServerContext): ManagerHost {
  const host: ManagerHost = {
    openProject: ({ path: projectPath, name, folder, kickoffPrompt }) => {
      // a relative path is the workspace root's — Home's own working directory
      const dir = expandPath(projectPath, ctx.store.workspaceDir());
      // Home opens a project once. The same folder by another spelling of
      // its path (a symlink, another letter case) is the project already
      // open, and so is another folder answering to an open project's name —
      // a backup, a worktree, a second clone: the one open is the one meant.
      const atPath = ctx.store.findByPath(dir);
      const named = atPath ? undefined : ctx.store.findByName(name ?? "", path.basename(dir));
      let project = atPath ?? named;
      let opened = false;
      if (!project) {
        try {
          project = ctx.store.add(name ?? "", dir, folder);
          opened = true;
        } catch (err) {
          return `failed: ${errorMessage(err)}`;
        }
        ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
        ctx.clients.broadcast({ type: "sidebar", sidebar: ctx.store.sidebar() });
        // the sheet its clone brought, if any; its repo is read when someone
        // works in it — Home opening a workspace of projects is not that
        adoptShared(ctx, project.id);
      }
      const lead = ctx.store.lead(project.id)?.id;
      if (kickoffPrompt && lead) {
        // Through the same door as a prompt typed into the lead's chat: on
        // its own model, behind its queue when it is busy, told whatever
        // the session it lands in has missed — a project already open may
        // hand this to a lead with a long history on another harness.
        if (busy(ctx, lead)) {
          const queue = ctx.queues.entries.get(lead) ?? [];
          queue.push({ id: randomUUID(), text: kickoffPrompt, uploads: [], silent: false });
          ctx.queues.entries.set(lead, queue);
          ctx.queues.broadcastQueue(lead);
        } else dispatch(ctx, lead, kickoffPrompt, []);
      }
      return `${opened ? "opened" : "already open"}: ${project.name} (${project.path})${
        named ? ` — a project of that name is open, so ${dir} was not opened as another` : ""
      }${kickoffPrompt ? " — its lead has the kickoff prompt" : ""}`;
    },
    newProject: (name) => {
      const clean = name.trim().replace(/\/+$/, "");
      if (!clean || clean.includes("/") || clean.startsWith(".")) return `not a folder name: "${name}"`;
      const dir = path.join(ctx.store.workspaceDir(), clean);
      const open = ctx.store.findByPath(dir) ?? ctx.store.findByName(clean);
      if (open) return `already open: ${open.name} (${open.path}) — nothing new made`;
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (err) {
        return `failed: ${errorMessage(err)}`;
      }
      return host.openProject({ path: dir, name: clean }).replace(/^opened/, "created and opened");
    },
    hideProject: (query) => {
      const project = ctx.store.findByQuery(query);
      if (!project) return `no open project matches "${query}"`;
      if (project.hidden) return `already hidden: ${project.name}`;
      ctx.store.update(project.id, { hidden: true });
      ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
      return `hidden: ${project.name} (${project.path}) — still open, tucked under "hidden" at the bottom of the sidebar`;
    },
    unhideProject: (query) => {
      const project = ctx.store.findByQuery(query);
      if (!project) return `no open project matches "${query}"`;
      if (!project.hidden) return `not hidden: ${project.name}`;
      ctx.store.update(project.id, { hidden: undefined });
      ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
      return `unhidden: ${project.name} (${project.path})`;
    },
    closeProject: (query) => {
      const project = ctx.store.findByQuery(query);
      if (!project) return `no open project matches "${query}"`;
      closeProjectById(ctx, project.id);
      return `closed: ${project.name} (${project.path}) — files untouched`;
    },
    listProjects: () =>
      // a folder's agent is the folder's, not a project of the user's
      ctx.store.list().flatMap((project) => {
        if (project.folderAgent) return [];
        const folder = ctx.store.folderName(project.id);
        return [folder ? { ...project, folder } : project];
      }),
    // only the workspace root from Settings — that is where projects live
    findProjects: (query) => findProjects([ctx.store.workspaceDir()], query),
  };
  return host;
}

export const projectHandlers = {
  add_project: (ctx, _ws, msg) => {
    if (ctx.store.findByPath(msg.path)) return;
    const project = ctx.store.add(msg.name, msg.path, msg.folder);
    ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    ctx.clients.broadcast({ type: "sidebar", sidebar: ctx.store.sidebar() });
    adoptShared(ctx, project.id);
  },
  // the sidebar rearranged: something carried, a folder made, renamed,
  // folded or taken away (shared/sidebar.ts)
  sidebar_move: (ctx, _ws, msg) => {
    arrange(ctx, () =>
      ctx.store.moveInSidebar(msg.id, {
        ...(msg.folderId ? { folderId: msg.folderId } : {}),
        ...(msg.beforeId ? { beforeId: msg.beforeId } : {}),
      }),
    );
  },
  folder_add: (ctx, _ws, msg) => {
    arrange(ctx, () => ctx.store.addFolder(msg.folderId, msg.name, msg.projectId, msg.insideId));
  },
  folder_set: (ctx, _ws, msg) => {
    arrange(ctx, () =>
      ctx.store.setFolder(msg.folderId, {
        ...(msg.name !== undefined ? { name: msg.name } : {}),
        ...(msg.collapsed !== undefined ? { collapsed: msg.collapsed } : {}),
      }),
    );
  },
  folder_remove: (ctx, _ws, msg) => {
    // its agent goes with it: a folder's chat with no folder minds nothing
    const agent = ctx.store.folderAgentOf(msg.folderId);
    arrange(ctx, () => ctx.store.removeFolder(msg.folderId));
    if (agent) closeProjectById(ctx, agent.id);
  },
  // a folder's agent: made the first time it is opened (server/folderAgents.ts)
  folder_agent: (ctx, _ws, msg) => {
    openFolderAgent(ctx, msg.folderId);
  },
  folder_agent_watch: (ctx, _ws, msg) => {
    ctx.store.setFolderWatch(msg.folderId, msg.watch);
    ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
  },
  catchup_rebuild: (ctx, _ws, msg) => {
    void rebuildCatchup(ctx, msg.projectId);
  },
  layer_sheet_write: (ctx, _ws, msg) => {
    void writeLayerSheets(ctx, msg.projectId, [msg.slug]);
  },
  memory_rebuild: (ctx, _ws, msg) => {
    rebuildMemory(ctx, msg.projectId);
  },
  /** The architecture page opening on a project. */
  sheet_get: (ctx, ws, msg) => {
    if (!ctx.store.get(msg.projectId)) return;
    touchProject(ctx, msg.projectId);
    void sheetMessage(ctx, msg.projectId)
      .then((message) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
      })
      .catch(() => {});
  },
  /** The user pinning a memory line, unpinning it, striking it, or
   *  bringing back one that left the memory. */
  memory_line: (ctx, _ws, msg) => {
    if (!ctx.store.get(msg.projectId)) return;
    const line = msg.lineId;
    const { events } = ctx.memory.apply(
      msg.projectId,
      [
        msg.action === "remove"
          ? { op: "retire", line, reason: "struck by the user" }
          : msg.action === "restore"
            ? { op: "restore", line, reason: "brought back by the user" }
            : msg.action === "confirm"
              ? { op: "confirm", line }
              : { op: msg.action, line },
      ],
      { by: "user" },
    );
    if (events.length) pushSheet(ctx, msg.projectId);
  },
  /** The user's own line, or their correction of one — theirs, and pinned.
   *  A correction keeps the line's id; the log keeps what it said before. */
  memory_write: (ctx, _ws, msg) => {
    if (!ctx.store.get(msg.projectId)) return;
    const text = msg.text.trim();
    const why = msg.why?.trim();
    if (!text) return;
    const change: MemoryChange = msg.lineId
      ? { op: "edit", line: msg.lineId, text, why: why || null, claim: true, pinned: true }
      : { op: "add", part: msg.part, text, ...(why ? { why } : {}), pinned: true };
    void withAnchors(ctx, msg.projectId, [change]).then((changes) => {
      const { events } = ctx.memory.apply(msg.projectId, changes, { by: "user" });
      if (events.length) pushSheet(ctx, msg.projectId);
    });
  },
  /** The user correcting a line of the shape, or striking it. */
  sheet_line: (ctx, _ws, msg) => {
    if (ctx.briefs.correct(msg.projectId, msg.section, msg.index, msg.text)) pushSheet(ctx, msg.projectId);
  },
  layer_line: (ctx, _ws, msg) => {
    if (ctx.briefs.correctLayer(msg.projectId, msg.slug, msg.section, msg.index, msg.text)) {
      pushSheet(ctx, msg.projectId);
    }
  },
  remove_project: (ctx, _ws, msg) => {
    closeProjectById(ctx, msg.projectId);
  },
  new_session: (ctx, ws, msg) => {
    const made = ctx.store.newSession(msg.projectId);
    ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    if (made && ws.readyState === WebSocket.OPEN)
      ws.send(JSON.stringify({ type: "open_session", projectId: made.id } satisfies ServerMessage));
  },
  rename_session: (ctx, _ws, msg) => {
    const title = msg.title.trim();
    if (title && ctx.store.findSession(msg.sessionId)) {
      ctx.store.setSessionTitle(msg.sessionId, title);
      ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    }
  },
  archive_session: (ctx, _ws, msg) => {
    if (!ctx.store.findSession(msg.sessionId)) return;
    ctx.store.setSessionArchived(msg.sessionId, msg.archived);
    ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
  },
  // midna's to set: which chats' ends it hears of (server/projectHooks.ts)
  set_chat_watch: (ctx, _ws, msg) => {
    if (!ctx.store.findSession(msg.chatId)) return;
    ctx.store.setSessionWatched(msg.chatId, msg.watch);
    ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
  },
  toggle_star: (ctx, _ws, msg) => {
    const project = ctx.store.get(msg.projectId);
    if (project) {
      ctx.store.update(msg.projectId, { starred: project.starred ? undefined : true });
      ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    }
  },
  toggle_hidden: (ctx, _ws, msg) => {
    const project = ctx.store.get(msg.projectId);
    if (project) {
      ctx.store.update(msg.projectId, { hidden: project.hidden ? undefined : true });
      ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    }
  },
  // live components for this project, over the setting: a chat's id names
  // its project. Every chat in it is told of mycelium, or not, from its
  // next start (server/chats.ts) — nothing running is stopped
  set_mycelium: (ctx, _ws, msg) => {
    const project = ctx.store.get(msg.projectId) ?? ctx.store.findSession(msg.projectId)?.project;
    const next = msg.mycelium === "default" ? undefined : msg.mycelium;
    if (!project || project.mycelium === next) return;
    ctx.store.update(project.id, { mycelium: next });
    ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    liveComponentsChanged(ctx, project.id);
  },
  rename_project: (ctx, _ws, msg) => {
    const name = msg.name.trim();
    if (name && ctx.store.update(msg.projectId, { name })) {
      ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    }
  },
  recent_list: (ctx, ws, msg) => {
    // what the harnesses hold for this project that ruri did not make:
    // every id ruri's own chats have ever run on is left out
    const project = ctx.store.get(msg.projectId);
    if (!project) return;
    const taken = ctx.archive.ownedSessionIds([...ctx.store.sessionIds(), HOME_ID]);
    void listRecent(project, taken)
      .then((items) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "recent", projectId: project.id, items } satisfies ServerMessage));
        }
      })
      .catch(() => {});
  },
  recent_import: (ctx, ws, msg) => {
    // A chat that happened in a terminal joins the project's team: a new
    // member holding its conversation, for the lead to hand the rest of
    // that work to. The next prompt resumes the real thing when the
    // project runs on the harness it ran on; otherwise it continues from
    // a brief of it, the way a rewind across harnesses does.
    const project = ctx.store.get(msg.projectId);
    if (!project) throw new Error("unknown project");
    const imported = importRecent(project, msg.id);
    if (!imported) throw new Error("that session's file is gone");
    const harness = imported.provider === "claude" ? "Claude Code" : harnessLabel(imported.provider);
    const opening = imported.events.find((e) => e.kind === "user");
    const began = opening?.kind === "user" ? titleOf(opening.text) : "";
    const fresh = ctx.store.addMember(project.id, {
      name: began.length > 0 && began.length <= 40 ? began : `${harness} chat`,
      duty: `carry on the ${harness} chat it was brought in from${began ? `, which began "${began}"` : ""}`,
    });
    if (!fresh) throw new Error("unknown project");
    ctx.archive.seed(fresh.id, imported.events);
    const providerId = ctx.models.registry.parse(project.model).providerId;
    const sameHarness =
      imported.provider === "claude" ? providerId === undefined : providerId === imported.provider;
    // the imported session is the chat's on its own harness either way: a
    // project on another harness starts there from a brief of it, and a
    // switch to the imported one's harness resumes the real thing
    const newest = imported.events.findLast((e) => e.kind === "user")?.id;
    ctx.archive.adoptSession(fresh.id, imported.resume, newest);
    if (!sameHarness) {
      const built = buildCompaction(fresh.id, imported.events, {});
      if (built) ctx.archive.setPendingBrief(fresh.id, built.brief);
    }
    ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
    pushTeam(ctx, project.id);
    if (ws.readyState === WebSocket.OPEN) {
      if (!sameHarness) {
        ws.send(
          JSON.stringify({
            type: "error",
            message: `brought the ${harnessLabel(imported.provider)} chat in — this project runs on a different harness, so the next prompt continues from a brief of it rather than resuming it`,
          } satisfies ServerMessage),
        );
      }
    }
  },
} satisfies Partial<Handlers>;
