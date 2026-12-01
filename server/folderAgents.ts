/**
 * A sidebar folder's agent: one chat per folder that minds every project
 * in it — the folders inside it too — the way midna minds them all.
 *
 * It is a project of its own in the store (Project.folderAgent, the
 * folder's id), hidden and never in the sidebar's layout, working in a
 * folder of ruri's (~/.config/ruri/folders/<folderId>), not in any
 * project's repo. So it is an ordinary chat in every other way: its
 * transcript, queue, model, account, compaction and talk tools are the
 * ones every chat has. What is its own is here:
 *
 * - who it can reach: the projects in its folder, at any depth, and no one
 *   else (handlers/talk.ts seats) — and no one but it reaches it;
 * - what it is told it is (folderAgentBriefing);
 * - read_project, to read what one of them has said lately;
 * - a notice when one of them finishes or gets stuck (tellFolderAgents,
 *   from fireProjectEvent) — only once the user turns it on for the
 *   folder: each one is a turn the agent runs.
 *
 * Made the first time the folder's agent is opened, so a folder that
 * never asks for one costs nothing.
 */
import { randomUUID } from "node:crypto";
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { leadOf, type LetterFrom, type Project, type TranscriptEvent } from "../shared/protocol.js";
import { pathTo, projectsIn } from "../shared/sidebar.js";
import { configPath } from "./configDir.js";
import type { ServerContext } from "./context.js";
import { foldName } from "./finder.js";
import { deliver } from "./handlers/talk.js";

/** The tools only a folder's agent holds. */
export const FOLDER_AGENT_TOOLS = ["mcp__ruri__read_project"];

/** The folder a chat is the agent of, if it is one. */
export function agentFolder(ctx: ServerContext, chatId: string): string | undefined {
  return ctx.store.findSession(chatId)?.project.folderAgent;
}

/** The projects in a folder, at any depth, in the order the sidebar
 *  stands them. */
export function folderMembers(ctx: ServerContext, folderId: string): Project[] {
  const store = ctx.store as Partial<Pick<ServerContext["store"], "sidebar">>;
  if (typeof store.sidebar !== "function") return [];
  return projectsIn(store.sidebar(), folderId).flatMap((id) => {
    const project = ctx.store.get(id);
    return project && !project.folderAgent ? [project] : [];
  });
}

/** A folder's agent, made the first time it is asked for. Undefined for a
 *  folder that isn't there. */
export function openFolderAgent(ctx: ServerContext, folderId: string): Project | undefined {
  const had = ctx.store.folderAgentOf(folderId);
  if (had) return had;
  const made = ctx.store.makeFolderAgent(folderId, configPath("folders", folderId));
  if (made) ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
  return made;
}

/** What a folder's agent is told it is, in place of a project chat's
 *  briefing. */
export function folderAgentBriefing(folder: string, claude: boolean, endpoint: string): string {
  const tools = claude
    ? "mcp__ruri__list_agents lists them, each with what it is doing right now; mcp__ruri__message_agent sends one a message — it lands in that project's own chat, where the user sees it — and brings its answer back; mcp__ruri__wait_for_answer keeps waiting on one that is taking long; mcp__ruri__read_project reads what one of them has said lately, without disturbing it."
    : `The same over HTTP: POST ${endpoint} with {"do": "list"}, {"do": "send", "to": "<project>", "message": "…"}, {"do": "wait", "letter": "<id>"}, and {"do": "read_project", "to": "<project>"} to read what one has said lately.`;
  return [
    "<ruri:folder-agent>",
    `You are the agent of the folder "${folder}" in the user's ruri sidebar: the one chat that minds every project kept in that folder, and in the folders inside it. You are not any of those projects' chats and you don't work in their code yourself — each has its own chat for that. You keep track of them, see how they are getting on, hand them work, carry what one needs from another, and tell the user where things stand.`,
    `Your projects are whatever is in the folder right now; the user moves projects in and out. ${tools} You can reach only the projects in your folder.`,
    'A message interrupts a chat at work by default; send it with delivery "queue" when it can wait.',
    "If the user has turned it on for this folder: when a project in the folder finishes its work (its chat has gone quiet) or gets stuck (it asks the user something, waits on a card, or stops on an error), ruri tells you in a <ruri:folder-event> prompt. Decide whether anything should happen: often nothing does — then say so in a line and end your turn. Don't message a project only to acknowledge it.",
    "Your own working folder is a scratch folder of ruri's, not a repo.",
    "</ruri:folder-agent>",
  ].join("\n");
}

/** The project a folder's agent names in a call: by name, in any script
 *  or case, or by its chat's handle. */
export function memberNamed(ctx: ServerContext, folderId: string, to: string): Project | undefined {
  const want = foldName(to.trim().replace(/^@/, ""));
  return folderMembers(ctx, folderId).find((project) => {
    const lead = leadOf(project)?.id;
    return foldName(project.name) === want || (lead !== undefined && foldName(ctx.talk.handleOf(lead)) === want);
  });
}

const EACH_MAX = 2_000;
const READ_MAX = 24_000;

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** One event as a line of the read: who said it, and what. */
function lineOf(event: TranscriptEvent): string | undefined {
  if (event.kind === "user") {
    const who = event.from ? `message from ${event.from.project}` : "the user";
    return `[${who}] ${clip(event.text, EACH_MAX)}`;
  }
  if (event.kind === "assistant") return event.text.trim() ? `[it] ${clip(event.text, EACH_MAX)}` : undefined;
  if (event.kind === "tool") return `  (${event.name}${event.summary ? `: ${clip(event.summary, 160)}` : ""})`;
  return undefined;
}

/**
 * What a project in the folder has said lately: its own chat's last
 * `exchanges` prompts and everything after each, oldest first, tools as
 * one line each. For a folder's agent only, and only its own projects.
 */
export function readProject(ctx: ServerContext, self: string, to: string, exchanges = 3): string {
  const folderId = agentFolder(ctx, self);
  if (!folderId) return "read_project is for a folder's agent: it reads the projects in its folder.";
  const project = memberNamed(ctx, folderId, to);
  if (!project) {
    const names = folderMembers(ctx, folderId).map((p) => p.name);
    return `No project called "${to}" is in your folder.${names.length ? ` In it: ${names.join(", ")}.` : " It is empty."}`;
  }
  const lead = leadOf(project);
  if (!lead) return `${project.name} has no chat yet.`;
  const events = ctx.archive.events(lead.id);
  const count = Math.max(1, Math.min(20, Math.floor(exchanges)));
  const starts = events.flatMap((event, i) => (event.kind === "user" ? [i] : []));
  const from = starts.length > count ? starts[starts.length - count]! : 0;
  const lines = events.slice(from).flatMap((event) => lineOf(event) ?? []);
  if (!lines.length) return `${project.name}'s chat has said nothing yet.`;
  let text = lines.join("\n");
  if (text.length > READ_MAX) text = `…\n${text.slice(text.length - READ_MAX)}`;
  return `${project.name}'s chat, its last ${Math.min(count, starts.length)} exchange(s), oldest first:\n\n${text}`;
}

/** read_project, for the `ruri` MCP server a folder's agent gets. */
export function folderAgentTools(ctx: ServerContext, channelId: string) {
  return [
    tool(
      "read_project",
      "Read what one of the projects in your folder has said lately — its own chat's last few exchanges: the prompts it got, its replies, and the tools it ran, one line each — without sending it anything or interrupting it.",
      {
        project: z.string().describe("The project's name, or its handle from list_agents"),
        exchanges: z
          .number()
          .optional()
          .describe("How many of its latest prompts to read back from, with everything after each (default 3, at most 20)"),
      },
      async (args) => ({
        content: [{ type: "text", text: readProject(ctx, channelId, args.project, args.exchanges ?? 3) }],
      }),
    ),
  ];
}

/** What fireProjectEvent hands on: the event, as projectWatch saw it. */
export interface FolderEvent {
  kind: "project.idle" | "project.blocked";
  /** For blocked: why, as the chat runs saw it. */
  reason?: string;
  text?: string;
  /** Its chat's last words, or what it is waiting on. */
  summary: string;
}

/** The prompt a folder's agent gets about one of its projects. */
export function folderEventText(project: string, path: string, event: FolderEvent): string {
  const said = event.summary ? `\nIts last words: ${event.summary}` : "";
  const why =
    event.kind === "project.idle"
      ? `${project} has finished: its chat has gone quiet with nothing left running.`
      : `${project} is stuck: ${
          event.reason === "card"
            ? "it is waiting on the user to allow something"
            : event.reason === "error"
              ? "it stopped on an error"
              : "it is asking the user something"
        }${event.text ? ` — ${clip(event.text, 400)}` : ""}.`;
  return `<ruri:folder-event project="${project}" path="${path}">\n${why}${said}\n</ruri:folder-event>`;
}

/**
 * A project finished or got stuck: every folder's agent with that project
 * inside its folder, at any depth, hears of it — one made and asked to
 * hear (folderWatch); none is by default. It goes into the agent's chat as a notice from ruri, behind
 * whatever the agent is doing, and nobody waits on what it says.
 */
export function tellFolderAgents(ctx: ServerContext, project: Project, event: FolderEvent): number {
  if (project.folderAgent) return 0;
  const store = ctx.store as Partial<Pick<ServerContext["store"], "sidebar" | "folderAgentOf">>;
  if (typeof store.sidebar !== "function" || typeof store.folderAgentOf !== "function") return 0;
  let told = 0;
  for (const folder of pathTo(store.sidebar(), project.id)) {
    const agent = store.folderAgentOf(folder.id);
    // only an agent the user asked to be told: never by default
    const chat = agent?.folderWatch ? leadOf(agent)?.id : undefined;
    if (!chat) continue;
    const from: LetterFrom = {
      agent: leadOf(project)?.id ?? project.id,
      project: project.name,
      title: "",
      letter: randomUUID(),
      reply: "none",
      depth: 0,
      notice: true,
    };
    deliver(ctx, chat, folderEventText(project.name, project.path, event), from, "queue");
    told++;
  }
  return told;
}
