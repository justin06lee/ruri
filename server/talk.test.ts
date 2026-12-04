import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type {
  PermissionMode,
  PermissionRequest,
  Project,
  ServerMessage,
  TranscriptEvent,
} from "../shared/protocol.js";
import { addAccount, claudeSessionEnv } from "./accounts.js";
import { channelProject } from "./channel.js";
import { accountsReport } from "./chatSwitch.js";
import type { ServerContext } from "./context.js";
import {
  answerTalk,
  carryLetter,
  listSeats,
  restoreTalk,
  sendLetter,
  switchChat,
  askProject,
  talkChatsClosed,
  talkDropped,
  talkTurnEnded,
  waitAnswer,
} from "./handlers/talk.js";
import { promptHandlers } from "./handlers/prompts.js";
import { SendQueues } from "./queue.js";
import { handsOn } from "./handlers/team.js";
import { folderEventText, readProject, tellFolderAgents } from "./folderAgents.js";
import { TeamGovernor } from "./team.js";
import {
  asksTheLead,
  defaultPolicy,
  letterPrompt,
  resumePrompt,
  MAX_DEPTH,
  mayMessage,
  parsePolicy,
  ruleFor,
  TalkBook,
  type Pending,
} from "./talk.js";

let dir: string;
let saved: string | undefined;

beforeAll(() => {
  saved = process.env["RURI_CONFIG_DIR"];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-talk-"));
  process.env["RURI_CONFIG_DIR"] = dir;
});
afterAll(() => {
  if (saved === undefined) delete process.env["RURI_CONFIG_DIR"];
  else process.env["RURI_CONFIG_DIR"] = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("who may message whom", () => {
  test("anyone may message anyone until the user says otherwise — never themselves", () => {
    const policy = defaultPolicy();
    expect(mayMessage(policy, { chat: "a", project: "p" }, { chat: "b", project: "q" })).toBe(true);
    expect(mayMessage(policy, { chat: "a", project: "p" }, { chat: "a", project: "p" })).toBe(false);
  });

  test("a project's own rule beats everyone's", () => {
    const policy = parsePolicy({
      everyone: { to: "nobody", projects: [] },
      projects: { p: { to: "listed", projects: ["q"] } },
    });
    expect(ruleFor(policy, "other").by).toBe("everyone");
    expect(ruleFor(policy, "p").by).toBe("project");
    // everyone else: no one
    expect(mayMessage(policy, { chat: "x", project: "other" }, { chat: "b", project: "q" })).toBe(false);
    // p's team: q, and nothing else
    expect(mayMessage(policy, { chat: "a", project: "p" }, { chat: "b", project: "q" })).toBe(true);
    expect(mayMessage(policy, { chat: "a", project: "p" }, { chat: "c", project: "r" })).toBe(false);
  });

  test("a team talks within its own project whatever the rules say", () => {
    const policy = parsePolicy({ everyone: { to: "nobody", projects: [] }, projects: {} });
    expect(mayMessage(policy, { chat: "lead", project: "p" }, { chat: "member", project: "p" })).toBe(true);
    expect(mayMessage(policy, { chat: "member", project: "p" }, { chat: "lead", project: "p" })).toBe(true);
    expect(mayMessage(policy, { chat: "lead", project: "p" }, { chat: "b", project: "q" })).toBe(false);
  });

  test("a rule from before teams: a chat it named is that chat's project, and a chat's own rule goes", () => {
    const projectOf = (chat: string) => ({ b: "q", c: "q", d: "r" })[chat];
    const policy = parsePolicy(
      {
        everyone: { to: "listed", projects: ["s"], chats: ["b", "c", "gone"] },
        projects: {},
        chats: { a: { to: "nobody", projects: [], chats: [] } },
      },
      projectOf,
    );
    expect(policy).toEqual({ everyone: { to: "listed", projects: ["s", "q"] }, projects: {} });
  });

  test("anything unreadable falls back: the default, or no rule for that project", () => {
    expect(parsePolicy(null)).toEqual(defaultPolicy());
    expect(parsePolicy("nope")).toEqual(defaultPolicy());
    const policy = parsePolicy({
      everyone: { to: "sideways" },
      projects: { p: { to: "nobody", projects: [1, "", "q", "q"] }, r: 7 },
    });
    expect(policy.everyone.to).toBe("anyone");
    expect(policy.projects).toEqual({ p: { to: "nobody", projects: ["q"] } });
  });
});

describe("the book", () => {
  test("a handle is short, stable, and not the chat's id", () => {
    const book = new TalkBook();
    const handle = book.handleOf("chat-1");
    expect(handle).toMatch(/^[0-9a-f]{8}$/);
    expect(book.handleOf("chat-1")).toBe(handle);
    expect(book.handleOf("chat-2")).not.toBe(handle);
    // another run, another salt
    expect(new TalkBook().handleOf("chat-1")).not.toBe(handle);
  });

  test("waiting on a chat that waits on you is caught, however far round", () => {
    const book = new TalkBook();
    const wait = (from: string, to: string): Pending => ({
      id: `${from}>${to}`,
      from,
      to,
      reply: "wait",
      depth: 1,
      text: "?",
      ts: 1,
      stage: "queued",
      waiters: new Set(),
    });
    book.pending.set("1", wait("a", "b"));
    book.pending.set("2", wait("b", "c"));
    // between two waits of its slices a chat still counts as waiting
    expect(book.waitsOn("a", "c")).toBe(true);
    expect(book.waitsOn("c", "a")).toBe(false);
    expect(book.waitsOn("b", "a")).toBe(false);
    // once its turn is over it waits on nobody
    book.pending.get("2")!.released = true;
    expect(book.waitsOn("a", "c")).toBe(false);
  });

  test("the limits are kept on disk", () => {
    const book = new TalkBook();
    const policy = parsePolicy({ everyone: { to: "nobody", projects: [] }, projects: {} });
    book.setPolicy(policy);
    expect(new TalkBook().policy()).toEqual(policy);
    book.setPolicy(defaultPolicy());
  });

  test("the message says whose it is, how to answer, and how to write back", () => {
    const text = letterPrompt(
      { agent: "a", project: "api", title: "Backend", letter: "l", reply: "wait", depth: 1 },
      "abcd1234",
      "what does /users return?",
    );
    expect(text).toContain('from="api · Backend"');
    expect(text).toContain("what does /users return?");
    expect(text).toContain("not from the user");
    expect(text).toContain("waiting on your answer");
    expect(text).toContain('"abcd1234"');
  });

  test("a message asking for nothing back says nobody is waiting", () => {
    const text = letterPrompt(
      { agent: "a", project: "api", title: "Backend", letter: "l", reply: "none", depth: 1 },
      "abcd1234",
      "fix the flaky test",
    );
    expect(text).toContain("nobody is waiting on you");
    expect(text).toContain("nothing you say goes back");
  });
});

/* ── the flow, against a server made of just what it touches ─────── */

function world(
  modes: Record<string, PermissionMode> = {},
  /** Another run's archive, for a relaunch: transcripts outlive the process. */
  events: Record<string, TranscriptEvent[]> = {},
  /** Projects that are one chat each (Sessions mode), in place of the teams. */
  oneChat?: Project[],
) {
  // a and c are members; b is api's liaison — the chat other projects'
  // agents reach — and each project has its lead, the user's
  const projects: Project[] = oneChat ?? [
    {
      id: "p",
      name: "web",
      path: "/tmp/web",
      sessions: [
        { id: "web-lead", title: "Lead", lead: true },
        { id: "a", title: "Frontend" },
      ],
    },
    {
      id: "q",
      name: "api",
      path: "/tmp/api",
      sessions: [
        { id: "api-lead", title: "Lead", lead: true },
        { id: "b", title: "Backend", liaison: true },
        { id: "c", title: "Docs" },
        { id: "d", title: "Tests" },
      ],
    },
  ];
  const said: ServerMessage[] = [];
  // every chat busy — at a card, where a message waits in its line; the
  // cut-in cases set a chat "working" to have one stopped for it
  const statuses: Record<string, string> = { a: "permission", b: "permission", c: "permission" };
  /** The chats whose running turn was stopped, in order. */
  const interrupted: string[] = [];
  const broadcast = (message: ServerMessage) => said.push(message);
  const ctx = {
    // teams, unless the projects handed in are one chat each
    prefs: { all: () => (oneChat ? {} : { "ruri-sessions-mode": "team" }) },
    store: {
      list: () => projects,
      workspaceDir: () => "/tmp",
      findByQuery: (q: string) =>
        projects.find((p) => p.id === q || p.path === q || p.name.toLowerCase() === q.toLowerCase()),
      findByPath: (dir: string) => projects.find((p) => p.path === dir),
      sessionIds: () => projects.flatMap((p) => p.sessions.map((s) => s.id)),
      // a project's first chat is its lead; the rest are its team, but
      // for its liaison
      isMember: (id: string) =>
        projects.some((p) => p.sessions.findIndex((s) => s.id === id && !s.liaison) > 0),
      get: (id: string) => projects.find((p) => p.id === id),
      liaison: (projectId: string) => {
        const project = projects.find((p) => p.id === projectId)!;
        const had = project.sessions.find((s) => s.liaison);
        if (had) return had;
        const made = { id: `liaison-${projectId}`, title: "Liaison", liaison: true };
        project.sessions.splice(1, 0, made);
        return made;
      },
      defaultModel: () => "sonnet",
      findSession: (id: string) => {
        for (const project of projects) {
          const session = project.sessions.find((s) => s.id === id);
          if (session)
            return { project, session: { ...session, permissionMode: modes[id] ?? "bypassPermissions" } };
        }
        return undefined;
      },
    },
    talk: new TalkBook(),
    permissions: new Map<string, PermissionRequest>(),
    clients: { broadcast },
    queues: new SendQueues(broadcast),
    manager: {
      // a chat made on the way — a project's liaison — is at a card too
      statuses: () => new Proxy(statuses, { get: (all, id: string) => all[id] ?? "permission" }),
      interrupt: (id: string) => interrupted.push(id),
      live: () => false,
    },
    governor: new TeamGovernor({ cap: 4 }),
    meters: { latest: () => undefined },
    archive: { events: (id: string) => events[id] ?? [] },
    turns: { work: new Map(), progress: new Map() },
    models: {
      allModels: () => [
        { value: "haiku", displayName: "Haiku 4.5" },
        { value: "codex:gpt-6-astra", displayName: "GPT-6-Astra", provider: "codex" },
      ],
    },
    retries: { has: () => false, cancelRetry: () => {} },
  } as unknown as ServerContext;
  // a message landing in a chat, as dispatch would put it there: in its
  // archive, and the book told it has gone in
  const arrive = (chat: string) => {
    // as drainQueue sends one: a cut-in waiting on its stop is spent, and
    // the line behind it moves again
    if (ctx.queues.cutIn.has(chat)) ctx.queues.releaseQueue(chat);
    ctx.queues.cutIn.delete(chat);
    const entry = ctx.queues.entries.get(chat)?.shift();
    if (!entry) throw new Error(`nothing queued for ${chat}`);
    if (ctx.queues.entries.get(chat)?.length === 0) ctx.queues.entries.delete(chat);
    const prompt: TranscriptEvent = {
      kind: "user",
      id: `u-${entry.id}`,
      text: entry.text,
      ...(entry.from ? { from: entry.from } : {}),
      ts: 1,
    };
    events[chat] = [...(events[chat] ?? []), prompt];
    if (entry.from) ctx.talk.arrived(entry.from);
    return prompt;
  };
  const speak = (chat: string, text: string) => {
    events[chat] = [...(events[chat] ?? []), { kind: "assistant", id: `s-${text}`, text, ts: 2 }];
  };
  const answer = (
    chat: string,
    text: string,
    result: Partial<Extract<TranscriptEvent, { kind: "result" }>> = {},
  ) => {
    speak(chat, text);
    talkTurnEnded(ctx, chat, { kind: "result", id: "r", ok: true, ts: 3, ...result });
  };
  return { ctx, said, events, statuses, interrupted, projects, arrive, speak, answer };
}

describe("a message", () => {
  test("in bypass mode it goes straight into the other chat's line, marked as whose", async () => {
    const { ctx } = world();
    const sent = await sendLetter(ctx, "a", { to: "api · backend", message: "hello", reply: "later" });
    expect(sent.text).toContain("Sent to api's liaison");
    const queued = ctx.queues.entries.get("b")!;
    expect(queued).toHaveLength(1);
    expect(queued[0]!.from).toMatchObject({
      agent: "a",
      project: "web",
      title: "Frontend",
      reply: "later",
      depth: 1,
    });
    expect(ctx.queues.visibleQueue("b")[0]!.from).toBe("web · Frontend");
    expect(ctx.talk.letters()[0]).toMatchObject({ from: "a", to: "b", status: "queued" });
  });

  test("it finds the other chat by its handle too", async () => {
    const { ctx } = world();
    const handle = ctx.talk.handleOf("b");
    expect(listSeats(ctx, "a")).toContain(`${handle}  its liaison`);
    await sendLetter(ctx, "a", { to: handle, message: "hi", reply: "none" });
    expect(ctx.queues.entries.get("b")).toHaveLength(1);
    // one on another project's team is out of reach, even by its handle —
    // and so is its lead: a project is talked to through its liaison
    expect(listSeats(ctx, "a")).not.toContain(ctx.talk.handleOf("c"));
    const sent = await sendLetter(ctx, "a", { to: ctx.talk.handleOf("c"), message: "hi", reply: "none" });
    expect(sent.text).toContain("No agent answers");
    expect(ctx.queues.entries.get("c")).toBeUndefined();
  });

  test("a project by its name alone — or by its lead's handle — is its liaison", async () => {
    const { ctx } = world();
    await sendLetter(ctx, "a", { to: "api", message: "hello", reply: "none" });
    expect(ctx.queues.entries.get("b")).toHaveLength(1);
    await sendLetter(ctx, "a", { to: ctx.talk.handleOf("api-lead"), message: "again", reply: "none" });
    expect(ctx.queues.entries.get("b")).toHaveLength(2);
    expect(ctx.queues.entries.get("api-lead")).toBeUndefined();
  });

  test("a project with no liaison yet gets one, the first time an agent from another writes", async () => {
    const { ctx, projects } = world();
    expect(listSeats(ctx, "c")).toContain("made when you first write");
    const sent = await sendLetter(ctx, "c", { to: "web", message: "hello", reply: "none" });
    expect(sent.text).toContain("Sent to web's liaison");
    expect(projects[0]!.sessions[1]).toMatchObject({ id: "liaison-p", liaison: true });
    expect(ctx.queues.entries.get("liaison-p")).toHaveLength(1);
    expect(ctx.queues.entries.get("web-lead")).toBeUndefined();
  });

  test("outside bypass mode it waits on the user's card", async () => {
    const { ctx, said } = world({ a: "default" });
    const going = sendLetter(ctx, "a", { to: "Backend", message: "may I?", reply: "later" });
    const card = said.find((m) => m.type === "permission_request");
    expect(card?.type === "permission_request" && card.request.kind).toBe("message");
    expect(ctx.queues.entries.get("b")).toBeUndefined();
    const requestId = card?.type === "permission_request" ? card.request.requestId : "";
    expect(answerTalk(ctx, requestId, false)).toBe(true);
    expect((await going).text).toContain("did not let");
    expect(ctx.queues.entries.get("b")).toBeUndefined();
    expect(ctx.permissions.size).toBe(0);
    expect(ctx.talk.pending.size).toBe(0);

    const again = sendLetter(ctx, "a", { to: "Backend", message: "now?", reply: "later" });
    const second = said.filter((m) => m.type === "permission_request").at(-1);
    answerTalk(ctx, second?.type === "permission_request" ? second.request.requestId : "", true);
    expect((await again).text).toContain("Sent to");
    expect(ctx.queues.entries.get("b")).toHaveLength(1);
  });

  test("the user's limits are held to", async () => {
    const { ctx } = world();
    ctx.talk.setPolicy({
      everyone: { to: "nobody", projects: [] },
      projects: { q: { to: "anyone", projects: [] } },
    });
    expect((await sendLetter(ctx, "a", { to: "Backend", message: "x" })).text).toContain("has not let you");
    expect(listSeats(ctx, "a")).toContain("1 other project is off limits");
    expect(listSeats(ctx, "a")).not.toContain("Backend");
    // api's own rule lets it out; its team talks among itself either way
    expect((await sendLetter(ctx, "c", { to: "web", message: "y", reply: "none" })).text).toContain(
      "Sent to",
    );
    ctx.talk.setPolicy({ everyone: { to: "nobody", projects: [] }, projects: {} });
    expect((await sendLetter(ctx, "b", { to: "Docs", message: "z", reply: "none" })).text).toContain(
      "Sent to",
    );
    ctx.talk.setPolicy(defaultPolicy());
  });

  test("waiting, the answer is the other chat's last word at the end of its turn", async () => {
    const { ctx, arrive, answer } = world();
    const going = sendLetter(ctx, "a", { to: "Backend", message: "what port?" });
    arrive("b");
    answer("b", "It listens on 8080.");
    expect(await going).toMatchObject({
      text: "api · Backend answered:\n\nIt listens on 8080.",
      answered: true,
    });
    expect(ctx.talk.letters()[0]!.status).toBe("answered");
    expect(ctx.talk.pending.size).toBe(0);
    // handed to the call, so not sent again as a message
    expect(ctx.queues.entries.get("a")).toBeUndefined();
  });

  test("asked for later, the answer comes to the sender's chat as a message", async () => {
    const { ctx, arrive, answer } = world();
    await sendLetter(ctx, "a", { to: "Backend", message: "tell me when done", reply: "later" });
    arrive("b");
    answer("b", "Done.");
    const back = ctx.queues.entries.get("a")!;
    expect(back).toHaveLength(1);
    expect(back[0]!.text).toBe("Done.");
    expect(back[0]!.from).toMatchObject({ agent: "b", answer: true });
    // until it goes in, it is still the book's: then it is done with
    expect(ctx.talk.pending.size).toBe(1);
    arrive("a");
    expect(ctx.talk.pending.size).toBe(0);
  });

  test("a stopped turn, or one taken out of the queue, answers with what happened", async () => {
    const { ctx, arrive, speak, answer } = world();
    const stopped = sendLetter(ctx, "a", { to: "Backend", message: "1" });
    arrive("b");
    speak("b", "Looking into it.");
    answer("b", "half", { ok: false, stopped: true });
    const text = (await stopped).text;
    expect(text).toContain("stopped");
    expect(text).toContain("Looking into it.");

    const dropped = sendLetter(ctx, "a", { to: "Backend", message: "2" });
    talkDropped(ctx, ctx.queues.entries.get("b")![0]!.from);
    expect((await dropped).text).toContain("took your message out");
  });

  test("two chats waiting on each other is refused", async () => {
    const { ctx, arrive } = world();
    void sendLetter(ctx, "c", { to: "Tests", message: "q" });
    arrive("d");
    const text = (await sendLetter(ctx, "d", { to: "Docs", message: "q back?", reply: "wait" })).text;
    expect(text).toContain("waiting on your answer");
    // later is fine: nobody holds anybody
    expect((await sendLetter(ctx, "d", { to: "Docs", message: "fyi", reply: "later" })).text).toContain(
      "Sent to",
    );
  });

  test("a lead — here, the liaison — never holds for an answer: what it sends comes back later", async () => {
    const { ctx } = world();
    const sent = await sendLetter(ctx, "b", { to: "Docs", message: "q", reply: "wait" });
    expect(sent.text).toContain('a lead\'s hand-offs always come back "later"');
    expect(ctx.talk.pending.get(sent.letter!)?.reply).toBe("later");
  });

  test("it stops being passed on past the depth cap", async () => {
    const { ctx, events } = world();
    events["a"] = [
      {
        kind: "user",
        id: "deep",
        text: "…",
        from: { agent: "c", project: "api", title: "Docs", letter: "x", reply: "none", depth: MAX_DEPTH },
        ts: 1,
      },
    ];
    expect((await sendLetter(ctx, "a", { to: "Backend", message: "pass it on" })).text).toContain(
      "agents deep",
    );
  });

  test("a message rewritten to nothing in the other chat's line — or to commands alone — is taken out, and its sender hears so", async () => {
    for (const text of ["", "/compact"]) {
      const { ctx } = world();
      const sent = sendLetter(ctx, "a", { to: "Backend", message: "a job", reply: "wait" });
      const entry = ctx.queues.entries.get("b")![0]!;
      entry.editing = true;
      promptHandlers.queue_update(ctx, {} as never, {
        type: "queue_update",
        projectId: "b",
        itemId: entry.id,
        text,
      });
      expect((await sent).text).toContain("took your message out");
      expect(ctx.talk.pending.size).toBe(0);
    }
  });

  test("the sender's turn ending takes down its cards", async () => {
    const { ctx, said } = world({ a: "default" });
    void sendLetter(ctx, "a", { to: "Backend", message: "may I?" });
    expect(ctx.permissions.size).toBe(1);
    talkTurnEnded(ctx, "a", { kind: "result", id: "r", ok: false, stopped: true, ts: 1 });
    expect(ctx.permissions.size).toBe(0);
    expect(said.some((m) => m.type === "permission_resolved")).toBe(true);
  });
});

describe("a chat that compacts itself in the middle of a message", () => {
  test("answers it with the last words of the turn that finishes the job, in the fresh session", async () => {
    const { ctx, events, arrive, speak, answer } = world();
    const sent = sendLetter(ctx, "a", { to: "Backend", message: "a long job" }, { waitMs: 5_000 });
    arrive("b");
    // the turn that asked to be compacted ends: the letter is carried over
    // (chats.ts, before talkTurnEnded), and no answer goes yet
    speak("b", "Compacting now.");
    const from = carryLetter(ctx, "b");
    expect(from?.carried).toBe(true);
    talkTurnEnded(ctx, "b", { kind: "result", id: "r1", ok: true, ts: 3 });
    expect(ctx.talk.pending.size).toBe(1);
    // the fresh session's prompt carries the letter on
    events["b"] = [
      { kind: "compaction", id: "m", text: "brief", entries: [], ts: 4 },
      { kind: "user", id: "u2", text: "↻ carry on", from: from!, ts: 5 },
    ];
    // and its turn's last words are the answer — or, compacting again, not yet
    speak("b", "Compacting again.");
    carryLetter(ctx, "b");
    talkTurnEnded(ctx, "b", { kind: "result", id: "r2", ok: true, ts: 6 });
    expect(ctx.talk.pending.size).toBe(1);
    events["b"]!.push({ kind: "user", id: "u3", text: "↻ carry on", from: from!, ts: 7 });
    answer("b", "All done: the job's report.");
    expect(await sent).toMatchObject({
      text: "api · Backend answered:\n\nAll done: the job's report.",
      answered: true,
    });
    expect(ctx.talk.pending.size).toBe(0);
  });
});

describe("an answer always comes back — unless none was asked for", () => {
  test("a wait that runs out of its slice hands back the letter, and waiting again gets the answer", async () => {
    const { ctx, arrive, answer } = world();
    const first = await sendLetter(ctx, "a", { to: "Backend", message: "slow one" }, { waitMs: 20 });
    expect(first.answered).toBe(false);
    expect(first.text).toContain("No answer yet: api · Backend has yet to start on your message");
    expect(first.text).toContain(`wait_for_answer with letter "${first.letter}"`);
    const again = waitAnswer(ctx, "a", first.letter!, { waitMs: 5_000 });
    arrive("b");
    answer("b", "Here it is.");
    expect(await again).toMatchObject({ text: "api · Backend answered:\n\nHere it is.", answered: true });
    expect(ctx.queues.entries.get("a")).toBeUndefined();
    expect(ctx.talk.pending.size).toBe(0);
    // a wait after that is told where it went
    expect((await waitAnswer(ctx, "a", first.letter!)).text).toContain("handed to an earlier wait");
  });

  test("an answer landing between two waits goes into the sender's line, and the next wait takes it out", async () => {
    const { ctx, arrive, answer } = world();
    const first = await sendLetter(
      ctx,
      "a",
      { to: "Backend", message: "slow one" },
      { waitMs: 10, via: "http" },
    );
    expect(first.text).toContain(`{"do": "wait", "letter": "${first.letter}"}`);
    arrive("b");
    answer("b", "Between waits.");
    // nobody holding: on its way to the chat as a message
    expect(ctx.queues.entries.get("a")).toHaveLength(1);
    const got = await waitAnswer(ctx, "a", first.letter!, { via: "http" });
    expect(got).toMatchObject({ answered: true, letter: first.letter });
    expect(got.text).toContain("Between waits.");
    // and so not a message as well
    expect(ctx.queues.entries.get("a")).toBeUndefined();
    expect(ctx.talk.pending.size).toBe(0);
  });

  test("a wait whose call goes away — the curl cut off, the tool call cancelled — lets the answer go to the chat", async () => {
    const { ctx, arrive, answer } = world();
    const gone = new AbortController();
    const going = sendLetter(ctx, "a", { to: "Backend", message: "q" }, { signal: gone.signal });
    gone.abort();
    expect((await going).answered).toBe(false);
    arrive("b");
    answer("b", "Nobody holding.");
    const back = ctx.queues.entries.get("a")!;
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ text: "Nobody holding.", from: { agent: "b", answer: true } });
  });

  test("the sender stopped while it waits: its call lets go, and the answer still comes to its chat", async () => {
    const { ctx, arrive, answer } = world();
    const held = sendLetter(ctx, "a", { to: "Backend", message: "q" });
    talkTurnEnded(ctx, "a", { kind: "result", id: "r", ok: false, stopped: true, ts: 1 });
    // a call the harness left holding (a curl in the background) is let go
    expect((await held).text).toContain("Your turn ended before the answer came");
    // and no longer counts as waiting: b may wait on a now
    expect(ctx.talk.waitsOn("a", "b")).toBe(false);
    arrive("b");
    answer("b", "an answer after the stop");
    const back = ctx.queues.entries.get("a")!;
    expect(back[0]).toMatchObject({ text: "an answer after the stop", from: { answer: true } });
  });

  test("a failed turn, or a message taken out of the line, is reported to a sender that is not waiting", async () => {
    const { ctx, arrive, answer } = world();
    await sendLetter(ctx, "a", { to: "Backend", message: "1" }, { waitMs: 5 });
    arrive("b");
    answer("b", "", { ok: false, error: "the API fell over" });
    await sendLetter(ctx, "a", { to: "Backend", message: "2", reply: "later" });
    talkDropped(ctx, ctx.queues.entries.get("b")![0]!.from);
    const back = ctx.queues.entries.get("a")!.map((entry) => entry.text);
    expect(back).toEqual([
      "api · Backend's turn on your message failed: the API fell over.",
      "The user took your message out of api · Backend's queue before it was read.",
    ]);
  });

  test('"none" sends nothing back, and the other chat is told nobody is waiting', async () => {
    const { ctx, arrive, answer } = world();
    const sent = await sendLetter(ctx, "a", {
      to: "Backend",
      message: "fix the flaky test",
      reply: "none",
    });
    expect(sent.text).toContain("nothing will come back");
    const prompt = arrive("b");
    expect(prompt.kind === "user" && prompt.from?.reply).toBe("none");
    // waiting on it is pointless, and says so
    expect((await waitAnswer(ctx, "a", sent.letter!)).text).toContain("no answer");
    answer("b", "Fixed it.");
    expect(ctx.queues.entries.get("a")).toBeUndefined();
    expect(ctx.talk.pending.size).toBe(0);
    // nor when its turn fails
    const failing = await sendLetter(ctx, "a", { to: "Backend", message: "again", reply: "none" });
    arrive("b");
    answer("b", "", { ok: false, error: "boom" });
    expect(ctx.queues.entries.get("a")).toBeUndefined();
    expect((await waitAnswer(ctx, "a", failing.letter!)).text).toContain("so none is coming");
  });

  test("an answer the user takes out of the sender's line is gone for good", async () => {
    const { ctx, arrive, answer } = world();
    await sendLetter(ctx, "a", { to: "Backend", message: "q", reply: "later" });
    arrive("b");
    answer("b", "unwanted");
    talkDropped(ctx, ctx.queues.entries.get("a")![0]!.from);
    expect(ctx.talk.pending.size).toBe(0);
  });

  test("a chat closing: whoever it owed an answer hears it never will, and what it sent is no one's", async () => {
    const { ctx } = world();
    const waiting = sendLetter(ctx, "a", { to: "Backend", message: "q" });
    await sendLetter(ctx, "c", { to: "Backend", message: "later q", reply: "later" });
    await sendLetter(ctx, "b", { to: "Docs", message: "from b", reply: "later" });
    talkChatsClosed(ctx, ["b"]);
    expect((await waiting).text).toBe("api · Backend was closed before it answered your message.");
    expect(ctx.queues.entries.get("c")!.at(-1)).toMatchObject({
      text: "api · Backend was closed before it answered your message.",
      from: { answer: true },
    });
    // b's own message is still c's to read, but nobody waits on its answer
    expect([...ctx.talk.pending.values()].map((p) => p.from)).toEqual(["c"]);
  });

  test("only the chat that sent a message may wait on it", async () => {
    const { ctx } = world();
    const sent = await sendLetter(ctx, "a", { to: "Backend", message: "q", reply: "later" });
    expect((await waitAnswer(ctx, "c", sent.letter!)).text).toContain("not one this chat sent");
    expect((await waitAnswer(ctx, "a", "nope")).text).toContain("No message of yours");
  });
});

describe("a message cuts in on a chat at work", () => {
  test("it stops the running turn and goes first, then the chat is sent back to its work, then the user's queue", async () => {
    const { ctx, statuses, interrupted } = world();
    statuses["b"] = "working";
    ctx.queues.entries.set("b", [
      { id: "mine", text: "the user's own next step", uploads: [], silent: false },
    ]);
    const sent = await sendLetter(ctx, "a", { to: "Backend", message: "is the API up?", reply: "later" });
    expect(interrupted).toEqual(["b"]);
    expect(sent.text).toContain("stopped what it was doing to read it");
    const line = ctx.queues.entries.get("b")!;
    expect(line.map((entry) => entry.text)).toEqual([
      "is the API up?",
      resumePrompt("web · Frontend"),
      "the user's own next step",
    ]);
    expect(line[0]!.from).toMatchObject({ agent: "a", cutIn: true });
    expect(line[1]).toMatchObject({ resume: true });
    expect(ctx.queues.cutIn.has("b")).toBe(true);
  });

  test("the model reading it deals with it alone, and the prompt after takes it back", () => {
    const from = {
      agent: "a",
      project: "api",
      title: "Backend",
      letter: "l",
      reply: "later",
      depth: 1,
    } as const;
    expect(letterPrompt(from, "abcd1234", "hi")).not.toContain("interrupted you");
    const cut = letterPrompt({ ...from, cutIn: true }, "abcd1234", "hi");
    expect(cut).toContain("interrupted you");
    expect(cut).toContain("sent back to what you were doing");
    expect(resumePrompt("api · Backend")).toContain("Carry on exactly where you left off");
  });

  test("the way back names the command the stop cut off, and says ruri stopped it", async () => {
    const { ctx, statuses, events } = world();
    statuses["b"] = "working";
    events["b"] = [
      { kind: "user", id: "u1", text: "watch the training run", ts: 1 },
      { kind: "tool", id: "t1", name: "Bash", summary: "ssh tenet 'journalctl -u una.service -f'", ts: 2 },
    ];
    await sendLetter(ctx, "a", { to: "Backend", message: "status?", reply: "later" });
    const back = ctx.queues.entries.get("b")!.find((entry) => entry.resume)!;
    expect(back.text).toContain("Bash: ssh tenet 'journalctl -u una.service -f'");
    expect(back.text).toContain("not the user");
    expect(resumePrompt("x")).not.toContain("When you were stopped");
  });

  test("several that come at once go in the order they came, and the chat is sent back once", async () => {
    const { ctx, statuses } = world();
    statuses["b"] = "working";
    await sendLetter(ctx, "a", { to: "Backend", message: "first", reply: "later" });
    await sendLetter(ctx, "c", { to: "Backend", message: "second", reply: "later" });
    expect(ctx.queues.entries.get("b")!.map((entry) => entry.text)).toEqual([
      "first",
      "second",
      resumePrompt("web · Frontend"),
    ]);
  });

  test("a turn answering another agent that waits on it is not cut short — and what waits goes before the way back", async () => {
    const { ctx, statuses, arrive, interrupted } = world();
    statuses["b"] = "working";
    await sendLetter(ctx, "c", { to: "Backend", message: "what changed?", reply: "later" });
    arrive("b");
    interrupted.length = 0;
    await sendLetter(ctx, "a", { to: "Backend", message: "me too", reply: "later" });
    expect(interrupted).toEqual([]);
    const line = ctx.queues.entries.get("b")!;
    expect(line.map((entry) => entry.text)).toEqual(["me too", resumePrompt("api · Docs")]);
    expect(line[0]!.from?.cutIn).toBeUndefined();
  });

  test("a turn doing a job handed over with no answer wanted gives way", async () => {
    const { ctx, statuses, arrive, interrupted } = world();
    statuses["b"] = "working";
    await sendLetter(ctx, "c", { to: "Backend", message: "fix the flaky test", reply: "none" });
    arrive("b");
    interrupted.length = 0;
    await sendLetter(ctx, "a", { to: "Backend", message: "quick question", reply: "later" });
    expect(interrupted).toEqual(["b"]);
  });

  test("a chat waiting on the user at a card, or on an answer of its own, is left to it", async () => {
    const { ctx, statuses, interrupted } = world();
    await sendLetter(ctx, "a", { to: "Backend", message: "at the card", reply: "later" });
    expect(interrupted).toEqual([]);

    // c sends with "wait"; its slice runs out, but its turn is still on it
    statuses["c"] = "working";
    await sendLetter(ctx, "c", { to: "web", message: "tell me when", reply: "wait" }, { waitMs: 5 });
    interrupted.length = 0;
    await sendLetter(ctx, "b", { to: "Docs", message: "a word", reply: "later" });
    expect(interrupted).toEqual([]);
    expect(ctx.queues.entries.get("c")!.at(-1)!.from?.cutIn).toBeUndefined();
  });
});

describe("an agent deciding who to disturb, and handing jobs to other projects", () => {
  test("the list says what each chat is doing: for how long, on what, running what, and what is queued", () => {
    const { ctx, statuses, events } = world();
    statuses["b"] = "working";
    events["b"] = [
      { kind: "user", id: "u1", text: "watch the training run until DPO starts", ts: 1 },
      { kind: "tool", id: "t1", name: "Bash", summary: "ssh tenet 'journalctl -u una.service'", ts: 2 },
    ];
    (ctx.turns.progress as Map<string, { startedAt: number }>).set("b", {
      startedAt: Date.now() - 185 * 60_000,
    });
    ctx.queues.entries.set("b", [{ id: "q1", text: "next", uploads: [], silent: false }]);
    const listed = listSeats(ctx, "a");
    expect(listed).toContain('working for 3h 05m — on "watch the training run until DPO starts"');
    expect(listed).toContain("running Bash: ssh tenet");
    expect(listed).toContain("1 queued behind it");
    expect(listed).toContain("ask_project");
    // its own team, each with what it is doing
    expect(listSeats(ctx, "b")).toContain("Docs");
    expect(listSeats(ctx, "b")).toContain("waiting on the user to answer a card");
    expect(listSeats(ctx, "b")).toContain("your project, your team");
  });

  test('"queue" never stops a chat at work, and says so', async () => {
    const { ctx, statuses, interrupted } = world();
    statuses["b"] = "working";
    const sent = await sendLetter(ctx, "a", {
      to: "Backend",
      message: "later is fine",
      reply: "later",
      delivery: "queue",
    });
    expect(interrupted).toEqual([]);
    expect(sent.text).toContain("queued behind what it is doing, as you asked");
    expect(ctx.queues.entries.get("b")![0]!.from?.cutIn).toBeUndefined();
  });

  test("a chat that can't be interrupted says why", async () => {
    const { ctx } = world();
    const sent = await sendLetter(ctx, "a", { to: "Backend", message: "now please", reply: "later" });
    expect(sent.text).toContain("it could not be interrupted: it is waiting on the user");
  });

  test("ask_project hands the job to the other project's liaison, and opens no chat", async () => {
    const { ctx, projects } = world();
    const sent = await askProject(ctx, "a", {
      project: "api",
      message: "where is the auth middleware?",
      reply: "later",
    });
    expect(projects.flatMap((p) => p.sessions)).toHaveLength(6);
    expect(sent.text).toContain("Handed to api's liaison");
    expect(sent.text).toContain(ctx.talk.handleOf("b"));
    expect(ctx.queues.entries.get("b")![0]).toMatchObject({
      text: "where is the auth middleware?",
      from: { agent: "a" },
    });
  });

  test("ask_project refuses what it can't do, and starts nothing", async () => {
    const { ctx, projects } = world();
    const count = () => projects.flatMap((p) => p.sessions).length;
    expect((await askProject(ctx, "a", { project: "nowhere", message: "hi" })).text).toContain(
      'No project called "nowhere" is open',
    );
    expect((await askProject(ctx, "a", { project: "/no/such/folder", message: "hi" })).text).toContain(
      "There is no folder at /no/such/folder",
    );
    expect((await askProject(ctx, "a", { project: "api", message: "  " })).text).toContain("empty");
    // its own project is its team's to message
    expect((await askProject(ctx, "a", { project: "web", message: "hi" })).text).toContain(
      "your own project",
    );
    ctx.talk.setPolicy({ everyone: { to: "nobody", projects: [] }, projects: {} });
    expect((await askProject(ctx, "a", { project: "api", message: "hi" })).text).toContain(
      "has not let you message api",
    );
    ctx.talk.setPolicy(defaultPolicy());
    expect(count()).toBe(6);
  });

  test("outside bypass mode the liaison is asked about the way any message is, and a no sends nothing", async () => {
    const { ctx, said } = world({ a: "default" });
    const going = askProject(ctx, "a", { project: "api", message: "a question" });
    const card = said.find((m) => m.type === "permission_request");
    expect(card?.type === "permission_request" && card.request.input).toMatchObject({
      project: "api",
      text: "a question",
    });
    answerTalk(ctx, card?.type === "permission_request" ? card.request.requestId : "", false);
    expect((await going).text).toContain("did not let");
    expect(ctx.queues.entries.get("b")).toBeUndefined();
    expect(said.filter((m) => m.type === "permission_request")).toHaveLength(1);
  });
});

/* ── a project that is one chat (Sessions mode) ───────────────────── */

/** Three projects as the sidebar has them: one chat each, its lead. */
function sidebar(modes: Record<string, PermissionMode> = {}) {
  return world(modes, {}, [
    { id: "p", name: "web", path: "/tmp/web", sessions: [{ id: "web-chat", title: "Lead", lead: true }] },
    { id: "q", name: "api", path: "/tmp/api", sessions: [{ id: "api-chat", title: "Lead", lead: true }] },
    // as a disk hands the name over: decomposed, each syllable its jamo
    {
      id: "r",
      name: "공항".normalize("NFD"),
      path: "/tmp/air",
      sessions: [{ id: "air-chat", title: "Lead", lead: true }],
    },
  ]);
}

describe("a project that is one chat messages the other projects' chats", () => {
  test("the list is the other chats on the sidebar, by project — no liaison, and not itself", () => {
    const { ctx } = sidebar();
    const listed = listSeats(ctx, "web-chat");
    expect(listed).toContain(`${ctx.talk.handleOf("api-chat")}  api — /tmp/api`);
    expect(listed).toContain(ctx.talk.handleOf("air-chat"));
    expect(listed).not.toContain(ctx.talk.handleOf("web-chat"));
    expect(listed).not.toContain("liaison");
    expect(listed).toContain("where the user sees it");
  });

  test("a message to a project lands in that project's own chat, marked as the sender's project", async () => {
    const { ctx, projects } = sidebar();
    const sent = await sendLetter(ctx, "web-chat", { to: "api", message: "what port?", reply: "later" });
    expect(sent.text).toContain("Sent to api");
    expect(sent.text).not.toContain("liaison");
    const queued = ctx.queues.entries.get("api-chat")!;
    expect(queued).toHaveLength(1);
    // told by its project alone: there is one chat there
    expect(queued[0]!.from).toMatchObject({ agent: "web-chat", project: "web", title: "", reply: "later" });
    expect(ctx.queues.visibleQueue("api-chat")[0]!.from).toBe("web");
    // and nothing was made on the way
    expect(projects.every((project) => project.sessions.length === 1)).toBe(true);
  });

  test("it is found by its handle, by its name in any script, and never by its own project", async () => {
    const { ctx } = sidebar();
    await sendLetter(ctx, "web-chat", { to: ctx.talk.handleOf("api-chat"), message: "1", reply: "none" });
    expect(ctx.queues.entries.get("api-chat")).toHaveLength(1);
    // typed composed, kept decomposed: the same name
    await sendLetter(ctx, "web-chat", { to: "공항", message: "2", reply: "none" });
    expect(ctx.queues.entries.get("air-chat")).toHaveLength(1);
    expect((await sendLetter(ctx, "web-chat", { to: "web", message: "3" })).text).toContain(
      "No agent answers",
    );
  });

  test("it waits for the answer like anyone — a project's chat hands nothing on — and hears it by project", async () => {
    const { ctx, arrive, answer } = sidebar();
    const going = sendLetter(ctx, "web-chat", { to: "api", message: "what port?" });
    const prompt = arrive("api-chat");
    // the chat it reached answers for itself: nobody to hand the job to
    expect(handsOn(ctx, "api-chat")).toBe(false);
    const read = letterPrompt(prompt.from!, "h", prompt.text, handsOn(ctx, "api-chat"));
    expect(read).toContain('<ruri:message from="web"');
    expect(read).toContain("your last message goes straight back to it");
    expect(read).not.toContain("teammate");
    answer("api-chat", "It listens on 8080.");
    expect(await going).toMatchObject({ text: "api answered:\n\nIt listens on 8080.", answered: true });
    expect(ctx.talk.pending.size).toBe(0);
  });

  test("asked for later, the answer comes back to the sender's chat as a message from that project", async () => {
    const { ctx, arrive, answer } = sidebar();
    await sendLetter(ctx, "web-chat", { to: "api", message: "tell me when done", reply: "later" });
    arrive("api-chat");
    answer("api-chat", "Done.");
    const back = ctx.queues.entries.get("web-chat")!;
    expect(back).toHaveLength(1);
    expect(back[0]!.from).toMatchObject({ agent: "api-chat", project: "api", title: "", answer: true });
  });

  test("a chat at work is stopped for it, then sent back to its work; \"queue\" waits instead", async () => {
    const { ctx, statuses, interrupted } = sidebar();
    statuses["api-chat"] = "working";
    const cut = await sendLetter(ctx, "web-chat", { to: "api", message: "now", reply: "later" });
    expect(cut.text).toContain("stopped what it was doing to read it");
    expect(interrupted).toEqual(["api-chat"]);
    const line = ctx.queues.entries.get("api-chat")!;
    expect(line[0]!.from).toMatchObject({ agent: "web-chat", cutIn: true });
    expect(line[1]!.resume).toBe(true);
    expect(line[1]!.text).toContain("web's message interrupted you");

    statuses["air-chat"] = "working";
    const queued = await sendLetter(ctx, "web-chat", {
      to: "공항",
      message: "when you can",
      reply: "later",
      delivery: "queue",
    });
    expect(queued.text).toContain("queued behind what it is doing, as you asked");
    expect(interrupted).toEqual(["api-chat"]);
  });

  test("ask_project is the same by name, and its own project is this chat", async () => {
    const { ctx, projects } = sidebar();
    const sent = await askProject(ctx, "web-chat", { project: "api", message: "run the tests", reply: "later" });
    expect(sent.text).toContain("Sent to api");
    expect(sent.text).not.toContain("liaison");
    expect(ctx.queues.entries.get("api-chat")).toHaveLength(1);
    expect(projects[1]!.sessions).toHaveLength(1);
    const own = await askProject(ctx, "web-chat", { project: "web", message: "x" });
    expect(own.text).toContain("do it yourself");
    expect(ctx.queues.entries.get("web-chat")).toBeUndefined();
  });

  test("outside bypass mode the card names the project, and a no sends nothing", async () => {
    const { ctx, said } = sidebar({ "web-chat": "default" });
    const going = sendLetter(ctx, "web-chat", { to: "api", message: "may I?", reply: "later" });
    const card = said.find((m) => m.type === "permission_request");
    expect(card?.type === "permission_request" && card.request.input).toMatchObject({
      to: "api-chat",
      project: "api",
      title: "",
    });
    answerTalk(ctx, card?.type === "permission_request" ? card.request.requestId : "", false);
    expect((await going).text).toContain("did not let that message go to api");
    expect(ctx.queues.entries.get("api-chat")).toBeUndefined();
  });

  test("the user's limits hold between projects here too", async () => {
    const { ctx } = sidebar();
    ctx.talk.setPolicy({ everyone: { to: "listed", projects: ["q"] }, projects: {} });
    expect((await sendLetter(ctx, "web-chat", { to: "공항", message: "x" })).text).toContain("has not let you");
    expect(listSeats(ctx, "web-chat")).toContain("1 other project is off limits");
    expect((await sendLetter(ctx, "web-chat", { to: "api", message: "y", reply: "none" })).text).toContain(
      "Sent to api",
    );
    ctx.talk.setPolicy(defaultPolicy());
  });
});

describe("chats on different accounts message each other all the same", () => {
  let saved: Record<string, string | undefined>;
  let dir: string;
  beforeAll(() => {
    saved = {
      RURI_CONFIG_DIR: process.env["RURI_CONFIG_DIR"],
      RURI_PERSONAL_CLAUDE_DIR: process.env["RURI_PERSONAL_CLAUDE_DIR"],
      CLAUDE_CONFIG_DIR: process.env["CLAUDE_CONFIG_DIR"],
    };
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-talk-accounts-"));
    // an accounts.json of this test's own, and every home a folder of it
    process.env["RURI_CONFIG_DIR"] = path.join(dir, "config");
    process.env["RURI_PERSONAL_CLAUDE_DIR"] = path.join(dir, "personal");
    process.env["CLAUDE_CONFIG_DIR"] = path.join(dir, "work");
  });
  afterAll(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("a message and its answer cross accounts, each side running on its own", async () => {
    const side = addAccount("claude", "Side");
    const { ctx, projects, arrive, answer } = sidebar();
    // web runs on personal; api on work, but its chat on an account of its own
    projects[0]!.accounts = { claude: "personal" };
    projects[1]!.sessions[0]!.accounts = { claude: side.id };
    const home = (chat: string) => claudeSessionEnv(channelProject(ctx, chat)!, undefined, {})["CLAUDE_CONFIG_DIR"];
    expect(home("web-chat")).toBe(path.join(dir, "personal"));
    expect(home("api-chat")).toBe(side.dir);
    // the air chat follows its project, which says nothing: work, its
    // CLAUDE_CONFIG_DIR left as ruri has it
    expect(home("air-chat")).toBeUndefined();

    const going = sendLetter(ctx, "web-chat", { to: "api", message: "what port?" });
    const prompt = arrive("api-chat");
    expect(prompt.from).toMatchObject({ agent: "web-chat", project: "web" });
    answer("api-chat", "It listens on 8080.");
    expect(await going).toMatchObject({ text: "api answered:\n\nIt listens on 8080.", answered: true });

    // and the other way, the answer coming back later as a message
    await sendLetter(ctx, "api-chat", { to: "web", message: "tell me when done", reply: "later" });
    arrive("web-chat");
    answer("web-chat", "Done.");
    expect(ctx.queues.entries.get("api-chat")![0]!.from).toMatchObject({ agent: "web-chat", answer: true });
    arrive("api-chat");
    expect(ctx.talk.pending.size).toBe(0);
  });
});

describe("letters in flight outlive a relaunch", () => {
  test("one still in line goes in again, a landed answer goes back, and an unfinished turn is reported", async () => {
    const lettersFile = path.join(dir, "talk-letters.json");
    fs.rmSync(lettersFile, { force: true });
    const before = world();
    // a waits on b, which has yet to start on it when ruri stops
    const queued = await sendLetter(
      before.ctx,
      "a",
      { to: "Backend", message: "still in line" },
      { waitMs: 5 },
    );
    // c is halfway through its lead's message
    const halfway = await sendLetter(before.ctx, "b", { to: "Docs", message: "halfway", reply: "later" });
    before.arrive("c");
    before.speak("c", "Half of it is done.");
    // and b's message to a has been answered, the answer still in b's line
    const landed = await sendLetter(before.ctx, "b", { to: "web", message: "q", reply: "later" });
    before.arrive("liaison-p");
    before.answer("liaison-p", "answer three");
    expect(before.ctx.queues.entries.get("b")!.at(-1)!.from).toMatchObject({
      letter: landed.letter,
      answer: true,
    });
    const kept = JSON.parse(fs.readFileSync(lettersFile, "utf8")) as { letters: Array<{ id: string }> };
    expect(kept.letters.map((l) => l.id).sort()).toEqual(
      [queued.letter, halfway.letter, landed.letter].sort() as string[],
    );

    // the process goes, and with it every queue and every call; the
    // transcripts stay
    const after = world({}, before.events);
    restoreTalk(after.ctx);
    const inB = after.ctx.queues.entries.get("b")!;
    expect(inB.map((entry) => entry.from?.letter)).toEqual([queued.letter, halfway.letter, landed.letter]);
    // nobody holds a call on it any more: it is told the answer comes as a message
    expect(inB[0]!.from).toMatchObject({ reply: "later", project: "web", title: "Frontend" });
    expect(inB[1]!.text).toContain("ruri was restarted while api · Docs was working on your message");
    expect(inB[1]!.text).toContain("Half of it is done.");
    expect(inB[2]).toMatchObject({ text: "answer three", from: { answer: true } });
    expect(after.ctx.queues.entries.get("a")).toBeUndefined();
    expect(after.ctx.talk.letters()).toHaveLength(3);

    // a wait coming back for the landed answer still collects it
    expect((await waitAnswer(after.ctx, "b", landed.letter!)).text).toContain("answer three");
    // the re-sent one is answered like any other, into a's chat
    after.arrive("b");
    after.answer("b", "done at last");
    expect(after.ctx.queues.entries.get("a")!.at(-1)!.text).toBe("done at last");
    after.arrive("a");
    // and b reads that c's turn never finished
    after.arrive("b");
    expect(after.ctx.talk.pending.size).toBe(0);
    expect(JSON.parse(fs.readFileSync(lettersFile, "utf8"))).toEqual({ letters: [] });
  });

  test("a turn that did finish before ruri stopped is taken as the answer", () => {
    fs.rmSync(path.join(dir, "talk-letters.json"), { force: true });
    const before = world();
    void sendLetter(before.ctx, "a", { to: "Backend", message: "q", reply: "later" });
    const prompt = before.arrive("b");
    before.speak("b", "It finished.");
    // the result is in the transcript, but ruri stopped before it was read
    before.events["b"]!.push({ kind: "result", id: "r", ok: true, ts: 3 });
    const after = world({}, before.events);
    restoreTalk(after.ctx);
    expect(prompt.kind).toBe("user");
    expect(after.ctx.queues.entries.get("a")![0]).toMatchObject({
      text: "It finished.",
      from: { answer: true },
    });
  });
});

describe("a teammate's report to its lead", () => {
  test("a finished one waits for the lead's next prompt; a question or a blocker wakes it", async () => {
    const { ctx, arrive, answer } = world();
    await sendLetter(ctx, "api-lead", { to: "Docs", message: "update the docs" });
    arrive("c");
    answer("c", "Done: the docs say v2 now. Nothing pushed.");
    expect(ctx.queues.entries.get("api-lead")).toBeUndefined();
    expect(ctx.talk.held.get("api-lead")?.map((one) => one.text)).toEqual(["Done: the docs say v2 now. Nothing pushed."]);
    // its letter stays in the book until it goes in with that prompt
    const letter = ctx.talk.held.get("api-lead")![0]!.from.letter;
    expect(ctx.talk.pending.has(letter)).toBe(true);

    await sendLetter(ctx, "api-lead", { to: "Docs", message: "and the readme" });
    arrive("c");
    answer("c", "The readme names two install paths. Should I keep both?");
    expect(ctx.queues.entries.get("api-lead")?.map((entry) => entry.text)).toEqual([
      "The readme names two install paths. Should I keep both?",
    ]);
  });

  test("what counts as needing the lead", () => {
    expect(asksTheLead("Done. Tests pass.")).toBe(false);
    expect(asksTheLead("Done, see /status?ids=1 for ids.")).toBe(false);
    expect(asksTheLead("Which of the two do you want?")).toBe(true);
    expect(asksTheLead("BLOCKED: the license isn't accepted.")).toBe(true);
    expect(asksTheLead("Built it, but the deploy is blocked on a token.")).toBe(true);
    expect(asksTheLead("It needs your decision on the bundle id.")).toBe(true);
  });
});


/* ── midna the assistant is not the project called midna ──────────── */

describe("a chat midna prompted, and the project that shares midna's name", () => {
  /** caveira's chat on a prompt of `by`, beside the midna project's chat. */
  const beside = (by: "midna" | "user") =>
    world(
      {},
      {
        "cav-chat": [
          { kind: "user", id: by === "midna" ? "midna-1" : "u-1", text: "(midna, for Justin) add the catalog", ts: 1 },
        ],
      },
      [
        { id: "p", name: "caveira", path: "/tmp/caveira", sessions: [{ id: "cav-chat", title: "Lead", lead: true }] },
        { id: "m", name: "midna", path: "/tmp/midna", sessions: [{ id: "midna-chat", title: "Lead", lead: true }] },
        { id: "q", name: "api", path: "/tmp/api", sessions: [{ id: "api-chat", title: "Lead", lead: true }] },
      ],
    );

  test("an answer meant for the assistant is not put in the project's chat: it is told how midna is answered", async () => {
    const { ctx } = beside("midna");
    const sent = await sendLetter(ctx, "cav-chat", { to: "midna", message: "which key do I use?" });
    expect(sent.text).toContain("Not sent");
    expect(sent.text).toContain("end your turn");
    expect(ctx.queues.entries.get("midna-chat")).toBeUndefined();
    expect(ctx.talk.letters()).toHaveLength(0);
  });

  test("by its handle or through ask_project it is the same project, and is told the same", async () => {
    const byHandle = beside("midna");
    const one = await sendLetter(byHandle.ctx, "cav-chat", {
      to: byHandle.ctx.talk.handleOf("midna-chat"),
      message: "which key?",
    });
    expect(one.text).toContain("Not sent");
    const byProject = beside("midna");
    const two = await askProject(byProject.ctx, "cav-chat", { project: "midna", message: "which key?" });
    expect(two.text).toContain("Not sent");
    expect(byProject.ctx.queues.entries.get("midna-chat")).toBeUndefined();
  });

  test("sent again in the same turn it goes: a question about midna's code is that chat's", async () => {
    const { ctx } = beside("midna");
    await sendLetter(ctx, "cav-chat", { to: "midna", message: "how do you sign builds?", reply: "none" });
    const again = await sendLetter(ctx, "cav-chat", {
      to: "midna",
      message: "how do you sign builds?",
      reply: "none",
    });
    expect(again.text).toContain("Sent to midna");
    expect(ctx.queues.entries.get("midna-chat")).toHaveLength(1);
  });

  test("any other project is written to as ever, and so is midna's from a chat the user prompted", async () => {
    const prompted = beside("midna");
    const other = await sendLetter(prompted.ctx, "cav-chat", { to: "api", message: "what port?", reply: "none" });
    expect(other.text).toContain("Sent to api");
    const users = beside("user");
    const sent = await sendLetter(users.ctx, "cav-chat", { to: "midna", message: "how do you sign?", reply: "none" });
    expect(sent.text).toContain("Sent to midna");
    expect(users.ctx.queues.entries.get("midna-chat")).toHaveLength(1);
  });

  test("the list says which midna that is, to a chat midna prompted and to no other", () => {
    const prompted = beside("midna");
    const listed = listSeats(prompted.ctx, "cav-chat");
    expect(listed).toContain("midna — NOT midna the assistant");
    expect(listed).toContain(`${prompted.ctx.talk.handleOf("api-chat")}  api — /tmp/api`);
    const users = beside("user");
    expect(listSeats(users.ctx, "cav-chat")).not.toContain("NOT midna the assistant");
  });
});

/* ── a folder's agent minds the projects in its folder ─────────────── */

describe("a folder's agent", () => {
  /** web and api in the folder "work" — api a folder deeper, in "clients" —
   *  air outside it; work's agent, told when one finishes, and clients'
   *  agent, which nobody asked to be told. */
  const folders = () => {
    const w = world({}, {}, [
      { id: "p", name: "web", path: "/tmp/web", sessions: [{ id: "web-chat", title: "Lead", lead: true }] },
      { id: "q", name: "api", path: "/tmp/api", sessions: [{ id: "api-chat", title: "Lead", lead: true }] },
      { id: "r", name: "air", path: "/tmp/air", sessions: [{ id: "air-chat", title: "Lead", lead: true }] },
      {
        id: "agent-work",
        name: "work",
        path: "/tmp/folders/F",
        hidden: true,
        folderAgent: "F",
        folderWatch: true,
        sessions: [{ id: "work-agent", title: "Lead", lead: true }],
      },
      {
        id: "agent-clients",
        name: "clients",
        path: "/tmp/folders/G",
        hidden: true,
        folderAgent: "G",
        sessions: [{ id: "clients-agent", title: "Lead", lead: true }],
      },
    ]);
    const store = w.ctx.store as unknown as Record<string, unknown>;
    store["sidebar"] = () => ({
      order: ["F", "r"],
      folders: [
        { id: "F", name: "work", projects: ["p", "G"] },
        { id: "G", name: "clients", projects: ["q"] },
      ],
    });
    store["folderAgentOf"] = (id: string) => w.projects.find((p) => p.folderAgent === id);
    return w;
  };

  test("lists the projects in its folder, at any depth, and no one else", () => {
    const { ctx } = folders();
    const listed = listSeats(ctx, "work-agent");
    expect(listed).toContain("The projects in your folder");
    expect(listed).toContain(`${ctx.talk.handleOf("web-chat")}  web`);
    expect(listed).toContain(`${ctx.talk.handleOf("api-chat")}  api`);
    expect(listed).not.toContain("air");
    expect(listed).not.toContain("ask_project");
    // and the inner folder's agent, only the inner folder's
    const inner = listSeats(ctx, "clients-agent");
    expect(inner).toContain("api");
    expect(inner).not.toContain("web");
  });

  test("no one else sees it, or reaches it", async () => {
    const { ctx } = folders();
    const listed = listSeats(ctx, "air-chat");
    expect(listed).not.toContain(ctx.talk.handleOf("work-agent"));
    expect(listed).not.toContain("clients");
    expect((await sendLetter(ctx, "air-chat", { to: "work", message: "hi" })).text).toContain("No agent answers");
  });

  test("messages a project in its folder, and none outside it; ask_project is not its", async () => {
    const { ctx } = folders();
    const sent = await sendLetter(ctx, "work-agent", { to: "api", message: "status?", reply: "none" });
    expect(sent.text).toContain("Sent to api");
    expect(ctx.queues.entries.get("api-chat")).toHaveLength(1);
    expect((await sendLetter(ctx, "work-agent", { to: "air", message: "hi" })).text).toContain(
      "No agent answers",
    );
    const asked = await askProject(ctx, "work-agent", { project: "air", message: "hi" });
    expect(asked.text).toContain("only the projects in its folder");
  });

  test("hears when a project in its folder finishes, as ruri's word — only when asked to", () => {
    const { ctx, projects } = folders();
    const api = projects.find((p) => p.id === "q")!;
    const told = tellFolderAgents(ctx, api, { kind: "project.idle", summary: "Shipped the login page." });
    // work, asked to, hears of it; clients, which api is directly in, was never asked
    expect(told).toBe(1);
    const line = ctx.queues.entries.get("work-agent")!;
    expect(line).toHaveLength(1);
    expect(line[0]!.text).toContain('<ruri:folder-event project="api"');
    expect(line[0]!.text).toContain("api has finished");
    expect(line[0]!.text).toContain("Shipped the login page.");
    expect(line[0]!.from).toMatchObject({ project: "api", notice: true, reply: "none" });
    expect(ctx.queues.entries.get("clients-agent")).toBeUndefined();
    // a project in no folder, and a folder's agent itself, tell no one
    expect(tellFolderAgents(ctx, projects.find((p) => p.id === "r")!, { kind: "project.idle", summary: "" })).toBe(0);
    expect(
      tellFolderAgents(ctx, projects.find((p) => p.id === "agent-work")!, { kind: "project.idle", summary: "" }),
    ).toBe(0);
  });

  test("says what stuck a project", () => {
    const text = folderEventText("web", "/tmp/web", {
      kind: "project.blocked",
      reason: "question",
      text: "Which database?",
      summary: "",
    });
    expect(text).toContain("web is stuck: it is asking the user something — Which database?.");
  });

  test("reads what a project in its folder said lately, and no other's", () => {
    const { ctx } = folders();
    const events = (ctx.archive as unknown as { events: (id: string) => TranscriptEvent[] }).events;
    (ctx.archive as unknown as { events: (id: string) => TranscriptEvent[] }).events = (id) =>
      id === "web-chat"
        ? [
            { kind: "user", id: "u1", text: "old job", ts: 1 },
            { kind: "assistant", id: "a1", text: "done old", ts: 2 },
            { kind: "user", id: "u2", text: "add the login page", ts: 3 },
            { kind: "tool", id: "t1", name: "Edit", summary: "web/src/Login.tsx", ts: 4 },
            { kind: "assistant", id: "a2", text: "Login page added.", ts: 5 },
          ]
        : events(id);
    const read = readProject(ctx, "work-agent", "web", 1);
    expect(read).toContain("[the user] add the login page");
    expect(read).toContain("(Edit: web/src/Login.tsx)");
    expect(read).toContain("[it] Login page added.");
    expect(read).not.toContain("old job");
    expect(readProject(ctx, "work-agent", "air")).toContain('No project called "air" is in your folder');
    expect(readProject(ctx, "web-chat", "api")).toContain("is for a folder's agent");
  });
});

/* ── a chat switched by an agent: model, effort, account ─────────── */

describe("a chat switched by an agent", () => {
  const FULL_AT = Date.now() + 2 * 3600_000;

  /** Two projects of one chat each — nova and gusteau, both on Claude's
   *  Work account — with the stand-ins a switch reaches for: the catalog,
   *  the chat's settings, the accounts' limits, its live process. */
  function switchWorld(modes: Record<string, PermissionMode> = {}) {
    const w = world(modes, {}, [
      { id: "n", name: "nova", path: "/tmp/nova", sessions: [{ id: "nova-chat", title: "Lead", lead: true }] },
      { id: "g", name: "gusteau", path: "/tmp/gusteau", sessions: [{ id: "gus-chat", title: "Lead", lead: true }] },
    ]);
    const real = (id: string) => w.projects.flatMap((p) => p.sessions).find((x) => x.id === id)!;
    const retired: string[] = [];
    const pushed: Array<{ chat: string; event: TranscriptEvent }> = [];
    const catalog = [
      { value: "claude-fable-5-2", displayName: "Fable 5.2", reasoningEfforts: [{ value: "high" }, { value: "xhigh" }] },
      { value: "claude-opus-5-5", displayName: "Opus 5.5", reasoningEfforts: [{ value: "medium" }, { value: "high" }] },
      { value: "codex:gpt-6", displayName: "GPT-6", provider: "codex" },
    ];
    const ctx = w.ctx as unknown as Record<string, Record<string, unknown>>;
    Object.assign(ctx["store"]!, {
      defaultModel: () => "claude-fable-5-2",
      starredModels: () => ["claude-fable-5-2", "claude-opus-5-5"],
      effectiveSettings: (id: string) => {
        const session = real(id);
        return session ? { model: session.model || "claude-fable-5-2", effort: session.effort || "high" } : undefined;
      },
      setSessionSettings: (id: string, patch: { model?: string; effort?: string }) => Object.assign(real(id), patch),
      setSessionAccount: (id: string, provider: "claude" | "codex", account: string | undefined) => {
        const session = real(id);
        session.accounts = { ...session.accounts, ...(account ? { [provider]: account } : {}) };
        return true;
      },
    });
    ctx["models"] = {
      allModels: () => catalog,
      registry: {
        prepare: () => {},
        parse: (model: string) => (model.startsWith("codex:") ? { providerId: "codex" } : {}),
      },
    };
    Object.assign(ctx["manager"]!, {
      setModel: () => {},
      setEffort: () => {},
      retire: (id: string) => retired.push(id),
    });
    Object.assign(ctx["archive"]!, { append: () => {}, contextTokens: () => undefined });
    Object.assign(ctx["clients"]!, { pushEvent: (chat: string, event: TranscriptEvent) => pushed.push({ chat, event }) });
    ctx["turns"] = { ...ctx["turns"], contexts: new Map() };
    // Work is spent for every model; Personal has room, but for Fable
    ctx["usage"] = {
      limits: {
        claude: { fiveHour: 100, weekly: 60, resets: { fiveHour: FULL_AT } },
        "claude-personal": { fiveHour: 10, weekly: 20, scoped: { label: "Fable", percent: 100 } },
      },
    };
    return { ...w, real, retired, pushed };
  }

  test("list_accounts says each account, how full each window is and when it resets, and the models", () => {
    const { ctx } = switchWorld();
    const said = accountsReport(ctx, "nova-chat");
    expect(said).toContain('Work (account: "work")');
    expect(said).toContain("5-hour 100% — FULL, resets in 2h");
    expect(said).toContain('Personal (account: "personal")');
    expect(said).toContain("weekly Fable only 100% — FULL");
    expect(said).toContain('Opus 5.5 ("claude-opus-5-5"; effort medium/high)');
    expect(said).toContain('This chat runs Fable 5.2 ("claude-fable-5-2") on Work.');
  });

  test("list_agents says which account each chat runs on, and that its limit is spent", () => {
    const { ctx } = switchWorld();
    expect(listSeats(ctx, "nova-chat")).toContain(
      "claude-fable-5-2 on Work (that account's limit is spent for it: list_accounts)",
    );
  });

  test("in bypass mode another chat is switched at once, says so there, and starts a new process on the account", async () => {
    const { ctx, real, retired, pushed } = switchWorld();
    const said = await switchChat(ctx, "nova-chat", { to: "gusteau", model: "Opus 5.5", account: "Personal" });
    expect(said).toContain("Done: gusteau runs on Opus 5.5, on the Personal account from its next turn");
    // it is busy at a card (the fixture's every chat): that turn keeps what it started with
    expect(said).toContain("the turn it is on now finishes on what it started with");
    expect(real("gus-chat")).toMatchObject({ model: "claude-opus-5-5", accounts: { claude: "personal" } });
    // the old process was on Work: it goes, and the next prompt starts on Personal
    expect(retired).toEqual(["gus-chat"]);
    expect(pushed).toEqual([
      {
        chat: "gus-chat",
        event: expect.objectContaining({ kind: "info", text: "Switched to Opus 5.5, on the Personal account by nova." }),
      },
    ]);
    // no card in bypass mode
    expect(ctx.permissions.size).toBe(0);
  });

  test("a chat switches itself when it names no one", async () => {
    const { ctx, real, retired } = switchWorld();
    expect(await switchChat(ctx, "nova-chat", { effort: "xhigh" })).toContain("Done: this chat runs on xhigh effort");
    expect(real("nova-chat").effort).toBe("xhigh");
    // the same account: no process to replace
    expect(retired).toEqual([]);
  });

  test("outside bypass mode the user is asked on a card that says what it is; refused, nothing moves", async () => {
    const { ctx, said, real } = switchWorld({ "nova-chat": "default" });
    const going = switchChat(ctx, "nova-chat", { to: "gusteau", account: "personal" });
    const card = said.find((m) => m.type === "permission_request");
    const request = card?.type === "permission_request" ? card.request : undefined;
    expect(request).toMatchObject({
      kind: "permission",
      toolName: "set_chat_model",
      input: { summary: "Switch gusteau to the Personal account", to: "gus-chat", account: "personal" },
    });
    expect(answerTalk(ctx, request!.requestId, false)).toBe(true);
    expect(await going).toBe("The user did not let you switch gusteau.");
    expect(real("gus-chat").accounts).toBeUndefined();

    const again = switchChat(ctx, "nova-chat", { to: "gusteau", account: "personal" });
    const second = said.filter((m) => m.type === "permission_request").at(-1);
    answerTalk(ctx, second?.type === "permission_request" ? second.request.requestId : "", true);
    expect(await again).toContain("Done");
    expect(real("gus-chat").accounts).toEqual({ claude: "personal" });
  });

  test("what can't run is refused, saying why", async () => {
    const { ctx, real } = switchWorld();
    const tries: Array<[Parameters<typeof switchChat>[2], string]> = [
      [{ to: "gusteau" }, "Say what to switch"],
      [{ to: "gusteau", account: "nobody" }, 'No account "nobody"'],
      [{ to: "gusteau", account: "codex" }, "Codex is a Codex account, and Fable 5.2 runs on Claude"],
      [{ to: "gusteau", model: "GPT-6", account: "work" }, "Work is a Claude account, and GPT-6 runs on Codex"],
      [{ to: "gusteau", effort: "ludicrous" }, "Fable 5.2 takes effort high, xhigh"],
      [{ to: "gusteau", model: "claude-made-up" }, 'No model "claude-made-up"'],
      [{ to: "nobody", model: "Opus 5.5" }, 'No agent answers to "nobody"'],
    ];
    for (const [args, why] of tries) expect(await switchChat(ctx, "nova-chat", args)).toContain(why);
    expect(real("gus-chat").model).toBeUndefined();
  });

  test("the user's talk settings say whom an agent may switch, as whom it may message", async () => {
    const { ctx, real } = switchWorld();
    ctx.talk.setPolicy({ everyone: { to: "nobody", projects: [] }, projects: {} });
    expect(await switchChat(ctx, "nova-chat", { to: "gusteau", model: "Opus 5.5" })).toContain(
      "The user has not let you reach gusteau",
    );
    expect(real("gus-chat").model).toBeUndefined();
    // its own chat is its own
    expect(await switchChat(ctx, "nova-chat", { model: "Opus 5.5" })).toContain("Done");
    ctx.talk.setPolicy(defaultPolicy());
  });

  test("a message whose turn hit a usage limit comes back saying so: which account, when it lifts, which have room, how to switch", async () => {
    const { ctx, arrive } = switchWorld();
    const going = sendLetter(ctx, "nova-chat", { to: "gusteau", message: "a long brief" });
    arrive("gus-chat");
    talkTurnEnded(ctx, "gus-chat", {
      kind: "result",
      id: "r",
      ok: false,
      error: "You've hit your limit · resets 6pm (Asia/Seoul)",
      blocked: "limit",
      resetsAt: FULL_AT,
      ts: 3,
    });
    const back = (await going).text;
    expect(back).toContain("gusteau's turn on your message failed: it hit a usage limit");
    expect(back).toContain('It runs Fable 5.2 ("claude-fable-5-2") on the Work account ("work"); that limit lifts in 2h');
    // Personal's Fable window is spent too: none has room for Fable
    expect(back).toContain("No other Claude account has room for it");
    expect(back).toContain(`set_chat_model with to "${ctx.talk.handleOf("gus-chat")}"`);
    expect(ctx.talk.letters()[0]!.status).toBe("failed");
  });

  test("any other failure comes back as it did", async () => {
    const { ctx, arrive } = switchWorld();
    const going = sendLetter(ctx, "nova-chat", { to: "gusteau", message: "x" });
    arrive("gus-chat");
    talkTurnEnded(ctx, "gus-chat", { kind: "result", id: "r", ok: false, error: "it broke", ts: 3 });
    expect((await going).text).toBe("gusteau's turn on your message failed: it broke.");
  });
});
