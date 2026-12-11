import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { sinceClear, type MemoryPart, type TranscriptEvent } from "../shared/protocol.js";
import { layerNotes, layerOfFile, layered } from "./brief.js";
import { memoryLineText } from "./brief.js";
import { chatLayers, sourceLabel } from "./catchupBrief.js";
import { forgetReads } from "./sheetEdits.js";
import { harnessOfSession } from "./archive.js";
import { channelProject, ownerProject } from "./channel.js";
import {
  BRIEF_RECENT,
  buildAfterCompaction,
  buildCatchUp,
  buildCompaction,
  relevantBlock,
  type BriefContext,
} from "./compaction.js";
import type { ServerContext } from "./context.js";
import { branchFacts, gitLines, gitStateSync, type GitState } from "./gitState.js";
import { warn } from "./log.js";
import { allLines, lineText } from "./memoryLines.js";
import type { MemoryEvent } from "./memoryLog.js";
import type { Embedder } from "./embeddings.js";
import { cachedMeaning, candidatesOf } from "./projectSearch.js";
import { BRIEF_FLOOR, hybrid } from "./retrieval.js";
import { claudeSessionGone, claudeSessionHas } from "./recent.js";
import { contextLine } from "./selfCompaction.js";
import type { LostPrompt } from "./sessions.js";
import { restoreContext } from "./turns.js";
import { takeFreshBrief } from "./workers.js";

/**
 * What the app adds to a compaction brief that the transcript alone can't
 * give it (server/compaction.ts builds the brief): git's account of the
 * repo as the conversation is folded, and — when the brief goes out with
 * the next prompt — what of the conversation and the project's memory
 * bears on that prompt.
 */

/** How many layers the brief names, and how many of them bring the lines
 *  sessions learned there, at most how many each. */
const BRIEF_LAYERS = 3;
const BRIEF_LAYER_NOTES = 2;
const BRIEF_NOTES_EACH = 8;

/**
 * The layers a conversation worked in, as its brief's <layers> block: the
 * busiest first, each with its handle, and the lines sessions learned in
 * the busiest ones — so the fresh session knows which sheets are its to
 * read (and, read again, to keep) without being told the whole project.
 */
export function layersBlock(ctx: ServerContext, projectId: string, files: string[]): string {
  const brief = ctx.briefs.get(projectId);
  if (!layered(brief)) return "";
  const counts = new Map<string, number>();
  for (const file of new Set(files)) {
    const slug = layerOfFile(brief.layers ?? [], file)?.slug;
    if (slug && brief.layerSheets?.[slug]) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  const busiest = [...counts].sort((a, b) => b[1] - a[1]).slice(0, BRIEF_LAYERS);
  if (!busiest.length) return "";
  const named = busiest.map(([slug, n]) => {
    const layer = brief.layers!.find((l) => l.slug === slug)!;
    return `${slug} (${layer.name}, ${n} file${n === 1 ? "" : "s"})`;
  });
  const out = [
    `This conversation worked in these layers of the stack: ${named.join(", ")}. Before you change one of them again, read its sheet — \`ruri layer <handle>\`: where to change what in it, what git says changed there lately, and what sessions learned there. Reading it is also what lets you put the sheet right when your work changes it; what you read before this compaction doesn't count.`,
  ];
  const refs: Record<string, string> = {};
  for (const { line } of brief.memory ? allLines(brief.memory) : []) {
    const ref = line.source ? sourceLabel(ctx, line.source)?.ref : undefined;
    if (ref) refs[line.id] = ref;
  }
  const notes = busiest.slice(0, BRIEF_LAYER_NOTES).flatMap(([slug]) =>
    layerNotes(brief, slug, { refs })
      .slice(0, BRIEF_NOTES_EACH)
      .map((l) => `- ${slug} · ${l}`),
  );
  if (notes.length) out.push("What sessions learned working in them:", ...notes);
  return out.join("\n");
}

/**
 * How each of these files stands now, as the brief says it beside the
 * exchanges that changed it: "uncommitted", "new, uncommitted", "deleted"
 * — or nothing, committed and unchanged since. From git's status, which
 * the brief has read already, and the disk.
 */
function standingOf(dir: string, files: string[], state: GitState | undefined): Map<string, string> {
  const dirty = new Map<string, string>();
  for (const line of state?.dirty ?? []) {
    const code = line.slice(0, 2);
    const file = line.slice(3).replace(/^"|"$/g, "").split(" -> ").at(-1)!;
    dirty.set(
      file,
      code.includes("?") ? "new, uncommitted" : code.includes("D") ? "deleted, uncommitted" : "uncommitted",
    );
  }
  const out = new Map<string, string>();
  for (const file of files) {
    const known = dirty.get(file);
    if (known) out.set(file, known);
    else if (!fs.existsSync(path.join(dir, file))) out.set(file, "deleted");
  }
  return out;
}

/** Git's account, read now. Blocking, and meant to be: the brief must be
 *  whole before the next prompt can take it, and git answers in
 *  milliseconds. */
export function briefContext(ctx: ServerContext, channelId: string): BriefContext {
  const project = ownerProject(ctx, channelId);
  const state = project ? gitStateSync(project.path) : undefined;
  return {
    ...(project ? { standing: (files: string[]) => standingOf(project.path, files, state) } : {}),
    ...(project
      ? { projectName: project.name, layers: (files: string[]) => layersBlock(ctx, project.id, files) }
      : {}),
    numbers: ctx.archive.exchangeNumbers(channelId),
    ...(state ? { git: gitLines(state), facts: (text: string) => branchFacts(text, state) } : {}),
  };
}

const LABEL: Record<MemoryPart, string> = {
  now: "now",
  decisions: "decision",
  worked: "worked",
  failed: "didn't work",
  gotchas: "gotcha",
  open: "still open",
};

/** How many exchanges the pick brings in at length, at most, and lines. */
const RELEVANT_EXCHANGES = 2;
const RELEVANT_LINES = 4;

/**
 * The brief with what bears on `prompt` added after it — or as it was,
 * when nothing does, or anything goes wrong: the pick is a help, never a
 * reason for the prompt not to go.
 *
 * Picked across the whole project — every chat's exchanges, the memory's
 * lines and the ones archived past a cap — by words, trigrams and (where a
 * local model has embedded them) meaning, fused, and held to a floor
 * (server/retrieval.ts). The exchanges the brief already gives at length
 * are left out.
 */
export function withRelevance(ctx: ServerContext, channelId: string, brief: string, prompt: string): string {
  if (!brief || !prompt.trim()) return brief;
  try {
    const owner = ownerProject(ctx, channelId);
    if (!owner) return brief;
    const recent = new Set(ctx.archive.turnIds(channelId).slice(-BRIEF_RECENT));
    const candidates = candidatesOf(ctx, owner.id, { past: "archived" }).filter(
      (c) =>
        c.item.kind !== "exchange" ||
        c.item.exchange.chat !== channelId ||
        !recent.has(c.item.exchange.turnId),
    );
    const meaning = cachedMeaning(ctx.embedder as Embedder | undefined, prompt);
    const hits = hybrid(candidates, prompt, {
      limit: RELEVANT_EXCHANGES + RELEVANT_LINES + 4,
      floor: BRIEF_FLOOR,
      ...(meaning ? { meaning } : {}),
    });
    const exchanges = hits
      .flatMap((hit) => (hit.item.kind === "exchange" ? [hit.item.exchange] : []))
      .slice(0, RELEVANT_EXCHANGES);
    const lines = hits
      .flatMap((hit) => (hit.item.kind === "line" ? [hit.item.line] : []))
      .slice(0, RELEVANT_LINES)
      .map((line) => {
        const ref = line.source ? sourceLabel(ctx, line.source)?.ref : undefined;
        const kind = line.layer ? `${LABEL[line.part]} (${line.layer})` : LABEL[line.part];
        return {
          label: line.status === "archived" ? `${kind}, archived` : kind,
          text: memoryLineText(line, ref ? { refs: { [line.id]: ref } } : {}),
        };
      });
    return brief + relevantBlock(channelId, { exchanges, lines });
  } catch (err) {
    warn("compaction", err, "withRelevance");
    return brief;
  }
}

/**
 * The conversation up to the prompt going out: everything before `current`
 * (its own exchange is the one being sent, not one to be told about), or
 * all of it when the prompt is not in the transcript yet.
 */
function conversationBefore(ctx: ServerContext, channelId: string, current?: string): TranscriptEvent[] {
  // never from before a /clear: what the user cleared is not told again
  const all = sinceClear(ctx.archive.allEvents(channelId));
  const at = current ? all.findIndex((event) => event.id === current) : -1;
  return at === -1 ? all : all.slice(0, at);
}

/** Whether the chat has any exchange before `current` — asked of the live
 *  part first, so a new chat's first prompt reads no history. */
function hasEarlierExchange(ctx: ServerContext, channelId: string, current?: string): boolean {
  const live = ctx.archive.events(channelId);
  if (live.some((event) => event.kind === "user" && event.id !== current)) return true;
  // cleared, and nothing said since: the history is all from before it
  if (live.some((event) => event.kind === "compaction" && event.cleared)) return false;
  if (!ctx.archive.hasHistory(channelId)) return false;
  // a /clear further back, under a later compaction: only what followed it
  return sinceClear(ctx.archive.allEvents(channelId)).some(
    (event) => event.kind === "user" && event.id !== current,
  );
}

/** A brief of the whole conversation before `current`, for a fresh session
 *  — what a /compact writes. "" when there is nothing to tell. */
function wholeBrief(ctx: ServerContext, channelId: string, current?: string): string {
  if (!hasEarlierExchange(ctx, channelId, current)) return "";
  return (
    buildCompaction(
      channelId,
      conversationBefore(ctx, channelId, current),
      ctx.archive.summaries(channelId),
      ctx.archive.digest(channelId),
      briefContext(ctx, channelId),
    )?.brief ?? ""
  );
}

/**
 * A brief a /compact left waiting, made again as the prompt goes out: the
 * one it wrote opened with <state> as git stood at the /compact — a branch
 * since merged, files since committed — and said "where a note disagrees
 * with it, the state is right". Made now, the state is now. The waiting
 * one is what goes when the conversation can't be read again.
 */
function rebriefed(ctx: ServerContext, channelId: string, waiting: string, current?: string): string {
  try {
    return wholeBrief(ctx, channelId, current) || waiting;
  } catch (err) {
    warn("compaction", err, "rebriefed");
    return waiting;
  }
}

/**
 * What a session that already exists has not been told: the exchanges after
 * `seen`, the last one it holds. Nothing when it holds them all — the
 * ordinary case, a chat that stayed on one harness, answered from the live
 * part alone. A session whose place in the conversation can't be found (it
 * never finished a turn, or what it saw is gone) is told the whole of it:
 * too much is a few tokens, too little is the conversation.
 */
function missedBrief(
  ctx: ServerContext,
  channelId: string,
  seen: string | undefined,
  current?: string,
): string {
  const newest = ctx.archive
    .events(channelId)
    .findLast((event) => event.kind === "user" && event.id !== current);
  if (seen !== undefined && newest?.id === seen) return "";
  if (!hasEarlierExchange(ctx, channelId, current)) return "";
  const events = conversationBefore(ctx, channelId, current);
  if (seen === undefined || !events.some((event) => event.id === seen)) {
    return wholeBrief(ctx, channelId, current);
  }
  return (
    buildCatchUp(channelId, events, ctx.archive.summaries(channelId), seen, briefContext(ctx, channelId)) ??
    ""
  );
}

/**
 * What rides in ahead of a prompt so that the session it lands in holds the
 * whole conversation — decided here, from what each harness's session is
 * recorded as holding, every time a prompt goes out.
 *
 * - The harness the prompt goes to has no session for this chat (it never
 *   ran here, or the chat let go of it — a compaction, a rewind, a session
 *   that went missing): a fresh one starts, and is told everything — the
 *   brief waiting for it, or one made now.
 * - It has one: that session is resumed, and told only what it missed — the
 *   exchanges that ran on other harnesses while the chat was away from it.
 *   Nothing, when it was there for all of them.
 *
 * Nothing here is spent until the harness has taken it: what a session holds
 * moves on only when a turn on it ends (archive.noteSeen), so a start that
 * failed, a quit or a crash before the first reply leaves the next prompt to
 * be told again. A brief waiting for a fresh session is taken either way —
 * when the session exists it is stale, and a fresh start later makes its own.
 *
 * `current` is the prompt's own event id when it is already in the
 * transcript (a split's sub-prompts, a lost start's resend). Answers the
 * brief and the harness it was made for, which is where the caller records
 * the prompt as sent (archive.noteSent).
 */
export function catchUp(
  ctx: ServerContext,
  channelId: string,
  prompt: string,
  current?: string,
): { brief: string; harness: string } {
  const project = channelProject(ctx, channelId);
  const harness = project ? ctx.manager.harnessFor(project) : "claude";
  const waiting = ctx.archive.takePendingBrief(channelId);
  const had = ctx.archive.harnessSession(channelId, harness);
  if (!had?.session) {
    // a fresh session holds none of the sheets the last one read
    forgetReads(channelId);
    // a worker starting a task fresh is told of the task, not its past
    const task = takeFreshBrief(ctx, channelId);
    const brief =
      task ?? (waiting ? rebriefed(ctx, channelId, waiting, current) : wholeBrief(ctx, channelId, current));
    // it reads the memory as it stands now: what changes from here on
    // reaches it as updates
    const seq = memorySeq(ctx, channelId);
    if (seq !== undefined) ctx.archive.setMemorySeen(channelId, harness, seq);
    return { harness, brief: withRelevance(ctx, channelId, brief, prompt) + contextLine(ctx, channelId) };
  }
  return {
    harness,
    brief:
      missedBrief(ctx, channelId, had.seen, current) +
      memoryUpdate(ctx, channelId, harness) +
      // how full its context is, last before the prompt itself
      contextLine(ctx, channelId),
  };
}

/* ── Claude's own compaction ───────────────────────────────────────── */

/**
 * What a session that Claude Code compacted on its own is handed as it
 * starts again (SessionExtras.afterCompact). It no longer holds what it
 * read — the summary does not keep a sheet word for word — so the sheets
 * it read count as unread again, and it can't edit one on the strength of
 * a read it no longer has. ruri's own /compact starts a fresh session and
 * says the same; this is the compaction ruri didn't run.
 */
export function afterCompactBrief(ctx: ServerContext, channelId: string): string {
  forgetReads(channelId);
  try {
    return buildAfterCompaction(
      channelId,
      sinceClear(ctx.archive.allEvents(channelId)),
      ctx.archive.summaries(channelId),
      briefContext(ctx, channelId),
    );
  } catch (err) {
    warn("compaction", err, "afterCompactBrief");
    return "";
  }
}

/** Claude Code compacted a chat on its own: the transcript says so, the
 *  gauge reads what is left, and what the session read is unread. */
export function noteSelfCompaction(
  ctx: ServerContext,
  channelId: string,
  info: { trigger: "manual" | "auto"; preTokens?: number; postTokens?: number },
): void {
  forgetReads(channelId);
  const k = (n: number) => `${Math.round(n / 1000)}k`;
  const size =
    info.preTokens && info.postTokens ? ` (${k(info.preTokens)} → ${k(info.postTokens)} tokens)` : "";
  const event: TranscriptEvent = {
    kind: "info",
    id: randomUUID(),
    text: `Claude compacted this conversation on its own${size}; ruri handed it back the repo's state, the layers and your last prompts word for word`,
    ts: Date.now(),
  };
  ctx.archive.append(channelId, event);
  ctx.clients.pushEvent(channelId, event);
  if (info.postTokens) restoreContext(ctx, channelId, info.postTokens);
}

/* ── the memory, as it changes under a running session ─────────────── */

/** The last event of the memory log of the chat's project — undefined
 *  when it can't be read (a stand-in context in a test, a project gone). */
function memorySeq(ctx: ServerContext, channelId: string): number | undefined {
  try {
    const owner = ownerProject(ctx, channelId);
    return owner ? ctx.memory.state(owner.id).seq : undefined;
  } catch {
    return undefined;
  }
}

/** How many changed lines one update tells, at most. */
const UPDATE_LINES = 8;

const UPDATE_KIND: Record<string, string> = {
  decisions: "decision",
  worked: "worked",
  failed: "didn't work",
  gotchas: "trap",
  open: "still open",
  now: "now",
};

/**
 * What changed in the project's memory since this chat's session on
 * `harness` last read it — told on its next prompt, as a <memory-update>.
 * A session reads catchup.md as it starts, and then works for hours while
 * the other chats in the project write what they find; without this, what
 * a parallel chat learned reached it only after a compaction. Only what
 * bears on it: lines across the project and lines of the layers this chat
 * has been working in; only what others did, not what its own turns wrote;
 * new lines, replaced ones, retired ones, and ones a check found may be
 * stale or disagreeing — a few at most, the rest one command away.
 *
 * In the prompt, never the system prompt, which stays the same for every
 * session so the provider's cache holds.
 */
export function memoryUpdate(ctx: ServerContext, channelId: string, harness: string): string {
  const owner = ownerProject(ctx, channelId);
  if (!owner) return "";
  let state: ReturnType<typeof ctx.memory.state>;
  try {
    state = ctx.memory.state(owner.id);
  } catch {
    return "";
  }
  const seen = ctx.archive.memorySeen(channelId, harness);
  ctx.archive.setMemorySeen(channelId, harness, state.seq);
  // a session from before updates were kept starts counting now
  if (seen === undefined || seen >= state.seq) return "";
  const layers = new Set(chatLayers(ctx, owner.id, channelId));
  const latest = new Map<string, MemoryEvent>();
  for (const event of state.events) {
    if (event.seq <= seen) continue;
    if (!["add", "edit", "supersede", "merge", "retire", "restore", "flag"].includes(event.op)) continue;
    const line = event.after;
    if (event.chat === channelId || line.source?.chat === channelId) continue;
    if (line.quarantined || (line.layer && !layers.has(line.layer))) continue;
    if (event.op === "flag" && (!line.check || line.check.kind === "unchecked")) continue;
    latest.set(line.id, event);
  }
  if (latest.size === 0) return "";
  const told = [...latest.values()].sort((a, b) => a.seq - b.seq);
  const lines = told.slice(-UPDATE_LINES).map((event) => {
    const line = event.after;
    const kind = `${UPDATE_KIND[line.part] ?? line.part}${line.layer ? ` (${line.layer})` : ""}`;
    const said = lineText(line);
    if (event.op === "retire")
      return `- no longer holds — ${kind}: ${said} [${event.reason ?? "retired"}] (${line.id})`;
    if (event.op === "supersede" || event.op === "merge") {
      const by = line.supersededBy ? state.lines.get(line.supersededBy) : undefined;
      return `- replaced — ${kind}: ${said}${by ? ` → now: ${lineText(by)} (${by.id})` : ""}`;
    }
    if (event.op === "flag") {
      return `- ${line.check?.kind === "conflict" ? "disagrees" : "may be stale"} — ${kind}: ${said} [${line.check?.reason}] (${line.id})`;
    }
    const verb = event.op === "add" ? "new" : event.op === "restore" ? "back" : "reworded";
    return `- ${verb} — ${kind}: ${said} (${line.id})`;
  });
  const more = told.length - lines.length;
  return (
    "<memory-update>\n" +
    "Since this session last read the project's memory (.ruri/catchup.md), other sessions changed it:\n" +
    lines.join("\n") +
    (more > 0 ? `\n(and ${more} more — \`ruri memory log\` lists them)` : "") +
    "\n`ruri memory log <id>` is a line's history.\n</memory-update>\n\n"
  );
}

/** A harness's name, as a line in the transcript says it. */
function harnessLabel(harness: string): string {
  const known: Record<string, string> = {
    claude: "Claude",
    codex: "Codex",
    opencode: "OpenCode",
    antigravity: "Antigravity",
    gemini: "Gemini",
    goose: "Goose",
  };
  return known[harness] ?? harness;
}

/**
 * Before a prompt goes to a chat that has no Claude process up — so the
 * prompt will resume the chat's Claude session, maybe at a rewind's fork
 * point — check both are there in Claude's own transcripts. A session that
 * isn't (a fork that failed as it started, a pruned file) or a fork point
 * that isn't in it used to fail the prompt, and every prompt after it, with
 * "No conversation found" or "No message found with message.uuid". Now the
 * chat lets go of it and starts a fresh session with a brief of the
 * conversation, the way a /compact would, and says so.
 */
export function checkResumable(ctx: ServerContext, channelId: string): void {
  const channel = channelProject(ctx, channelId);
  // another harness's sessions aren't Claude's to find
  if (!channel || ctx.manager.harnessFor(channel) !== "claude") return;
  if (ctx.manager.live(channelId, "claude")) return;
  const sessionId = ctx.archive.sessionOn(channelId, "claude");
  if (!sessionId) return;
  const project = ownerProject(ctx, channelId);
  if (!project) return;
  const point = ctx.archive.resumePoint(channelId);
  const gone = claudeSessionGone(project.path, sessionId);
  const lost =
    !gone && point?.session === sessionId && claudeSessionHas(project.path, sessionId, point.uuid) === false;
  if (!gone && !lost) return;
  warn(
    "sessions",
    new Error(
      gone ? `session ${sessionId} is gone` : `fork point ${point!.uuid} isn't in session ${sessionId}`,
    ),
    "checkResumable",
  );
  letGo(
    ctx,
    channelId,
    "claude",
    gone ? goneLine(harnessLabel("claude")) : lostPointLine(harnessLabel("claude")),
  );
}

const goneLine = (label: string) =>
  `the ${label} session this chat was on is gone, so this prompt starts a fresh one, briefed on the conversation`;
const lostPointLine = (label: string) =>
  `the point this chat was rewound to isn't in its ${label} session, so this prompt starts a fresh one, briefed on the conversation`;

/**
 * Let go of the chat's session on one harness: the next prompt there starts
 * a fresh one, told the whole conversation (catchUp), and the transcript
 * says why. Its sessions on other harnesses are left as they are.
 *
 * The process goes too. One that died holding the old id — a start that
 * failed, a crash — stays in the manager's hands until something replaces
 * it; the manager asks the archive before it resumes anything now, but a
 * process still up would take the next prompt as it is.
 */
function letGo(ctx: ServerContext, channelId: string, harness: string, why: string): void {
  ctx.manager.dispose(channelId);
  ctx.archive.dropHarness(channelId, harness);
  const event: TranscriptEvent = { kind: "info", id: randomUUID(), text: why, ts: Date.now() };
  ctx.archive.append(channelId, event);
  ctx.clients.pushEvent(channelId, event);
}

/**
 * A resume the check above let through failed anyway (SessionEvents.
 * onLostStart): the session or its fork point wasn't there by the time the
 * harness looked, or the check couldn't tell (every harness but Claude). The
 * prompts it was given go again, word for word, to a fresh session briefed
 * on the conversation — the turn carries on as if it had started there,
 * rather than ending in "No conversation found" with every prompt after it
 * headed the same way.
 */
export function recoverLostStart(
  ctx: ServerContext,
  channelId: string,
  sessionId: string,
  lost: "session" | "point",
  prompts: LostPrompt[],
): void {
  warn("sessions", new Error(`session ${sessionId} could not be resumed (${lost})`), "recoverLostStart");
  const harness = harnessOfSession(sessionId);
  const label = harnessLabel(harness);
  letGo(ctx, channelId, harness, lost === "point" ? lostPointLine(label) : goneLine(label));
  const project = channelProject(ctx, channelId);
  if (!project) return;
  prompts.forEach((prompt, i) => {
    let text = prompt.text;
    if (i === 0) {
      const { brief, harness: to } = catchUp(ctx, channelId, prompt.text, prompt.eventId);
      text = brief + prompt.text;
      if (prompt.eventId) ctx.archive.noteSent(channelId, to, prompt.eventId);
    }
    ctx.manager.send(project, text, prompt.images, undefined, true, prompt.eventId);
  });
}
