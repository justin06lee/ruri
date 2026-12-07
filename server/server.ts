/**
 * The server, put together: the stores and the live state on one context
 * (server/context.ts), the two session managers and the hosts the models
 * reach the app through, the timers, and the HTTP routes (server/routes.ts)
 * and socket (server/socket.ts) on one port. What each message does lives
 * in server/handlers, one file per domain.
 */
import * as fs from "node:fs";
import { HOME_TRANSCRIPT_MAX, type PermissionRequest } from "../shared/protocol.js";
import { AgentLogs, Crew } from "./agents.js";
import { SessionArchive } from "./archive.js";
import { writeTextAtomic } from "./atomic.js";
import { BridgeState } from "./bridgeState.js";
import { BriefStore, writeBriefFiles } from "./brief.js";
import { Embedder } from "./embeddings.js";
import { MemoryBook } from "./memoryLog.js";
import { checkAllSoon } from "./memoryCheck.js";
import { lineText } from "./memoryLines.js";
import { warmProject } from "./projectSearch.js";
import { FoldQueue, resumeFolds } from "./memoryQueue.js";
import { installCli, writeLibrarySkill } from "./library.js";
import { adoptShared } from "./catchupBrief.js";
import { ownerProject, running } from "./channel.js";
import { createChatManager } from "./chats.js";
import { createCheckpoints } from "./checkpoints.js";
import { Clients } from "./clients.js";
import { DigestFolder, refreshArchivedTurnFiles, removeTurnFiles } from "./compaction.js";
import { ComponentStore, syncIndexFile } from "./components.js";
import { configPath } from "./configDir.js";
import type { PendingComponent, RuriServer, ServerContext, StartServerOptions } from "./context.js";
import { DraftStore } from "./drafts.js";
import { createTurnTracker } from "./events.js";
import { UsageGauges } from "./gauges.js";
import { Ghostly } from "./ghostly.js";
import { createComponentHost, settleLibraries, stopLiveComponents } from "./handlers/components.js";
import { createCrewManager } from "./handlers/crew.js";
import { createManagerHost } from "./handlers/projects.js";
import { announceRoles } from "./handlers/settings.js";
import { pushTalk, restoreTalk, sweepTalk } from "./handlers/talk.js";
import { freezeResume, resumeTurns } from "./resume.js";
import { HomeLog } from "./homelog.js";
import { IdeaStore } from "./ideas.js";
import { LedgerStore } from "./ledger.js";
import { rebuildLedgerOnce } from "./ledgerRebuild.js";
import { warn } from "./log.js";
import { HOME_ID } from "./manager.js";
import { Models } from "./models.js";
import { defaultMusicDir } from "./music.js";
import { backfillNotes, NoteBackfill } from "./notes.js";
import { sweepOrphans } from "./orphans.js";
import { claimPort, type PortClaim } from "./port.js";
import { PrefStore } from "./prefs.js";
import { ProjectStore } from "./projects.js";
import { SendQueues } from "./queue.js";
import { ReadableImages } from "./readable.js";
import { ResourceMeters } from "./resources.js";
import { TerminalRelay } from "./relay.js";
import { ConnectionWatch } from "./blocked.js";
import { Retries } from "./retry.js";
import { createHttpServer, createRequestHandler } from "./routes.js";
import { SecretStore } from "./secrets.js";
import { phonePushOf, servePhonePush, startPhonePush } from "./phonePush.js";
import { Desks, passedPath } from "./desks.js";
import { LOCAL_DESKS_PREF, LocalDesks } from "./localDesks.js";
import { PortWatch } from "./ports.js";
import { serveTunnel } from "./tunnel.js";
import { Sharing } from "./sharing.js";
import { foldDigest } from "./digestFold.js";
import { setModelCatalog } from "./modelCatalog.js";
import { onAccount, setMemoryModel, setSmallModel } from "./smallmodel.js";
import { accountFor } from "./accounts.js";
import { refreshAccounts, SIGN_IN_CHANNEL } from "./accountStatus.js";
import { broadcastAccounts, signInEnded } from "./handlers/accounts.js";
import { createSocketServer, refuseUpgrade } from "./socket.js";
import { TalkBook } from "./talk.js";
import { TeamGovernor } from "./team.js";
import { Terminals } from "./terminal.js";
import { TrackerStore } from "./tracker.js";
import { pushContexts, Turns } from "./turns.js";
import { HarnessUpdater } from "./updater.js";
import { Vault } from "./vault.js";
import { sweepUploads } from "./uploads.js";
import { startMigration, stopMigration } from "./workers.js";

export type { RuriServer, StartServerOptions } from "./context.js";

export async function startServer(options: StartServerOptions): Promise<RuriServer> {
  const store = new ProjectStore();
  setSmallModel(store.smallModel());
  setMemoryModel(store.memoryModel());

  const archive = new SessionArchive();
  // every project a team: one lead the user talks to, the chats it had its
  // members (server/team.ts) — and a chat never used, gone
  store.formTeams((id) => archive.events(id).length === 0 && !archive.hasHistory(id));
  /** What each subagent did, apart from the chat that started it. */
  const agentLogs = new AgentLogs();
  const crew = new Crew();
  // Home is ephemeral: it keeps its newest events and lets the rest go
  archive.cap(HOME_ID, HOME_TRANSCRIPT_MAX);
  // Home is ephemeral — it exists to open projects, not to accumulate
  // context. Every launch starts it blank (no transcript, no resume).
  archive.remove(HOME_ID);
  removeTurnFiles(HOME_ID);
  agentLogs.remove(HOME_ID);
  // Home's chat is ephemeral, but its activity persists in the write-ahead
  // log — appended programmatically per event, grepped by the model.
  const homeLog = new HomeLog();
  const tracker = new TrackerStore();
  const briefs = new BriefStore();
  // the working memory's log: every change to it, kept, and the memory as
  // it stands read off it into briefs.json (server/memoryLog.ts)
  const memory = new MemoryBook(briefs);
  // what every project has spent, by the day — the one count that survives
  // rewinds, compactions and Home's nightly amnesia
  const ledger = new LedgerStore();
  // its dollars before turnCost.ts were each CLI's running total: put
  // right once, from the transcripts (server/ledgerRebuild.ts)
  rebuildLedgerOnce(ledger);
  // the two per-PROJECT boards (everything else here is per session)
  const ideas = new IdeaStore();
  const components = new ComponentStore();
  // the vault: handed to each harness process as $RURI_SECRET_* when it is
  // built (server/chats.ts), and to nothing else ruri starts
  const secrets = new SecretStore();
  // The window's own preferences, kept on this machine rather than in the
  // window — see server/prefs.ts for why that is not where they belong.
  const prefs = new PrefStore();
  // both project files are written from what's already on disk at startup, so
  // a session opened before anything happens still finds them there
  // the `ruri` command every session finds on its PATH (server/library.ts)
  installCli();
  for (const project of store.list()) {
    // what the project's own file lists is taken in first: a clone, or an
    // install whose library was lost, opens with what the project committed
    syncIndexFile(components, project.id, project.path);
    writeLibrarySkill(project.id, project.name, components.items(project.id), components.dir(project.id));
    // briefs used to be kept per session; a project's brief is the project's
    for (const session of project.sessions) briefs.move(session.id, project.id);
    // the log taken up — a memory from before there was one is imported,
    // briefs.json backed up first
    memory.state(project.id);
    writeBriefFiles(project.path, project.name, briefs.get(project.id));
    for (const session of project.sessions) {
      // Older compacted exchanges retained attachment metadata in the
      // transcript but not in their .md record. Rewriting only archives that
      // already exist makes those images available to the model immediately.
      refreshArchivedTurnFiles(session.id, () => archive.allEvents(session.id));
    }
  }
  // half-written prompts, per channel — outliving both the wiped Home
  // archive above and any rewind that truncates a session's
  const drafts = new DraftStore();
  const clients = new Clients();
  // A shell's output, paced by what each window can take — and the shell
  // itself paused when none of them can (server/relay.ts).
  const relay = new TerminalRelay(clients.sockets, (termId, held) => ctx.terminals.hold(termId, held));
  clients.onGone = (ws) => relay.forget(ws);
  // the ghostly vault kept in step with the secrets, when this machine has
  // one: its values are read into the store's memory (server/vault.ts)
  const vault = new Vault(secrets, new Ghostly(), () => {
    clients.broadcast({ type: "secrets", items: secrets.meta() });
    clients.broadcast({ type: "vault", state: vault.view() });
  });
  const ctx = {
    options,
    listeningPort: options.port,
    store,
    archive,
    agentLogs,
    crew,
    homeLog,
    tracker,
    briefs,
    memory,
    folds: new FoldQueue(),
    embedder: new Embedder(),
    ledger,
    ideas,
    components,
    secrets,
    vault,
    prefs,
    drafts,
    checkpoints: createCheckpoints(),
    // The composer's terminal mode: a row of shell tabs per channel, each in
    // that project's directory, alive for as long as the app is — switching
    // away and back attaches to the same shells, scrollback and all.
    terminals: new Terminals({
      onData: (projectId, termId, data) => relay.data(projectId, termId, data),
      onExit: (projectId, termId, note) => {
        // what the shell said last is the part worth having, so it goes
        // out before the news that there is no more of it
        relay.flush(termId);
        clients.broadcast({ type: "terminal_exit", projectId, termId, note });
        // a sign-in shell's end is the moment to look at its account again
        if (projectId.startsWith(SIGN_IN_CHANNEL)) signInEnded(ctx, projectId);
      },
      // a shell quit from inside took its tab with it
      onTabs: (projectId, tabs) => clients.broadcast({ type: "terminal_tabs", projectId, tabs }),
    }),
    digests: new DigestFolder(archive, (digest, exchanges, channelId) =>
      onAccount(accountFor(store, channelId), () => foldDigest(digest, exchanges)),
    ),
    clients,
    readable: new ReadableImages((channelId) => ownerProject(ctx, channelId)?.path),
    turns: new Turns(clients.toViewers),
    queues: new SendQueues(clients.broadcast),
    notes: new NoteBackfill(),
    retries: new Retries(),
    connection: new ConnectionWatch(),
    models: new Models(clients.broadcast),
    // the agents' weight on this machine, sampled only while the
    // statistics page is up (server/resources.ts)
    meters: new ResourceMeters(
      clients.broadcast,
      (sessionId) => ctx.archive.channelOfSession(sessionId),
      () => ctx.terminals.pids(),
      options.appPid,
    ),
    usage: new UsageGauges(clients.broadcast),
    // how many team members the machine has room to have at work at once
    governor: new TeamGovernor(),
    bridge: new BridgeState(options.bridge, (channelId) => running(ctx, channelId), clients.broadcast),
    permissions: new Map<string, PermissionRequest>(),
    pendingComponents: new Map<string, PendingComponent>(),
    // an old rule naming a chat reads as that chat's project
    talk: new TalkBook((chat) => store.findSession(chat)?.project.id),
    sharing: new Sharing(),
    desks: new Desks(),
    // desks on this Mac, when the user turned them on (server/localDesks.ts)
    localDesks: new LocalDesks(
      () => ctx.prefs.all()[LOCAL_DESKS_PREF] === "on",
      () => ctx.desks.reload(),
    ),
    sweeping: new Set<string>(),
    photographers: new Map<string, string>(),
    catchingUp: new Set<string>(),
    recalling: new Set<string>(),
    crewSaid: new Map<string, string>(),
    musicRoot: () => store.customMusicDir() ?? defaultMusicDir(),
    // the session managers, the turn tracker and the two hosts are wired
    // below, once there is a context for them to see
  } as ServerContext;

  // a Claude catalog without the "[1m]" ids takes the stars and tags left on
  // them over to the plain ones it lists (ProjectStore.foldListedModels)
  ctx.models.onClaude = (ids) => {
    if (ctx.store.foldListedModels(new Set(ids))) announceRoles(ctx, ctx.store.modelRoles());
  };
  // The catalog names the models; ruri names none. Each list that lands
  // goes to the store — which hands a star or a role on to a newer model
  // of its line — and to the small-tasks layer's stand-ins; the default
  // may have moved with it (ProjectStore.setCatalog, server/modelCatalog.ts)
  ctx.models.onCatalog = (models) => {
    setModelCatalog(models);
    const was = ctx.store.defaultModel();
    if (ctx.store.setCatalog(models)) announceRoles(ctx, ctx.store.modelRoles());
    else if (ctx.store.defaultModel() !== was) {
      ctx.clients.broadcast({ type: "default_model", model: ctx.store.defaultModel() });
    }
  };
  ctx.models.probeModels();
  // each model's window as the chats' turns last reported it, so a relaunch
  // measures a chat switched onto a model against the window that model
  // really has, not a guess, before any turn on it has run this time
  for (const [model, window] of ctx.archive.reportedWindows(ctx.store.sessionIds())) {
    if (!ctx.models.windows.has(model)) ctx.models.windows.set(model, window);
  }

  ctx.usage.pushUsage(true);
  // who each account is signed in as, asked once at launch
  void refreshAccounts(true).then((changed) => {
    if (changed) broadcastAccounts(ctx);
  });

  const usageTimer = setInterval(() => {
    ctx.usage.pushUsage(true);
    pushContexts(ctx);
  }, 5 * 60_000);
  // what the team owes is looked at once a minute, besides after every turn;
  // and the projects still to switch to workers, one at a time and only
  // between jobs (docs/token-efficiency.md)
  const talkTimer = setInterval(() => sweepTalk(ctx), 60_000);
  talkTimer.unref?.();
  startMigration(ctx);
  // The uploads nothing mentions any more go, once things have settled
  // after launch and then twice a day (server/uploads.ts). Neither timer
  // holds the process open.
  const sweepTimer = setInterval(() => sweepUploads(), 12 * 60 * 60_000);
  sweepTimer.unref();
  const firstSweep = setTimeout(() => {
    const gone = sweepUploads();
    if (gone) console.log(`ruri: removed ${gone} upload${gone === 1 ? "" : "s"} nothing refers to`);
    const orphans = sweepOrphans();
    if (orphans)
      console.log(`ruri: removed ${orphans} file${orphans === 1 ? "" : "s"} left by closed sessions`);
  }, 30_000);
  firstSweep.unref();
  // every note the small model missed — a spent quota, a quit mid-call —
  // right after launch, so a chat is noted before anyone opens it, then
  // hourly (backfillNotes)
  const allNotes = () => backfillNotes(ctx, store.sessionIds());
  const firstNotes = setTimeout(allNotes, 5_000);
  firstNotes.unref();
  // every library held up against its code as it is now — picture marks
  // decided by what the code says, files that moved followed — just after
  // launch, in the background (server/handlers/components.ts)
  const libraries = setTimeout(() => void settleLibraries(ctx), 3_000);
  libraries.unref();
  const notesTimer = setInterval(allNotes, 60 * 60_000);
  notesTimer.unref();
  // turns that were waiting to be folded into a memory when ruri stopped
  resumeFolds(ctx);
  // every memory held up against its code, one project after another
  checkAllSoon(ctx);
  // each memory line's meaning as it changes, and every project's
  // exchanges and lines a little after launch — for the searches
  memory.onChange((_projectId, events) => {
    const current = events.flatMap((e) => (e.after.status === "current" ? [lineText(e.after)] : []));
    if (current.length) ctx.embedder.warm(current);
  });
  const firstWarm = setTimeout(() => {
    if (!ctx.embedder.usable()) return;
    for (const project of store.list()) warmProject(ctx, project.id);
  }, 120_000);
  firstWarm.unref();
  ctx.componentHost = createComponentHost(ctx);
  // every window hears who may message whom, and each message as it moves
  ctx.talk.onChange = () => pushTalk(ctx);

  // A project with no sheet of its own takes the one its clone brought,
  // which costs a file read. Nothing is read from a repo here: that waits
  // for someone to work in the project (catchupBrief.ts touchProject).
  for (const project of store.list()) adoptShared(ctx, project.id);

  ctx.turnTracker = createTurnTracker(ctx);

  ctx.manager = createChatManager(ctx);
  ctx.crewManager = createCrewManager(ctx);
  ctx.updater = new HarnessUpdater({
    busy: (id) => ctx.manager.busyOn(id) || ctx.crewManager.busyOn(id),
    retire: (id) => {
      ctx.manager.retireHarness(id);
      ctx.crewManager.retireHarness(id);
    },
    onChange: (harnesses, checking) =>
      ctx.clients.broadcast({ type: "harnesses", harnesses, ...(checking ? { checking } : {}) }),
  });
  if (options.updateHarnesses !== false) ctx.updater.start();
  // the vault's first read, off to the side: a second or two an item, and
  // nothing waits on it — a chat started before it lands has ruri's own
  ctx.vault.start();
  ctx.managerHost = createManagerHost(ctx);

  const server = createHttpServer(ctx);
  const wss = createSocketServer(ctx, server);
  // the door other devices come in by, open only if sharing was left on
  // (server/sharing.ts): the same routes and the same socket behind it
  const serve = createRequestHandler(ctx);
  ctx.sharing.start({
    serve: (req, res) => serve(req, res, true),
    sockets: (door) =>
      createSocketServer(ctx, door, {
        refusal: (origin, req) => ctx.sharing.refusal(origin, req),
        seat: (req) => ctx.sharing.deviceFor(req),
        compress: true,
        // a port carried to the device (server/tunnel.ts), from its shell,
        // and a screen's stream (server/desks.ts), from its page: a paired
        // device's own key, never one scoped to less — but a phone's, for
        // a screen, which it is let see (sharing.ts phoneScreenPath)
        upgrade: (req, socket, head) => {
          const pathname = (req.url ?? "/").split("?")[0];
          const tunnel = pathname === "/tunnel";
          if (!tunnel && !passedPath(req.url)) return false;
          const origin = req.headers.origin;
          const fromPage = origin !== undefined;
          const status = ctx.sharing.refusal(origin, req, tunnel ? undefined : "phone");
          if (status || (tunnel && fromPage)) {
            refuseUpgrade(socket, status || 403);
            return true;
          }
          if (tunnel) serveTunnel(req, socket, head);
          else ctx.desks.upgrade(req, socket, head);
          return true;
        },
      }),
    closeDevice: (deviceId) => {
      for (const ws of ctx.clients.sockets) {
        if (ctx.clients.seats.get(ws)?.deviceId === deviceId) ws.close(4003, "unpaired");
      }
      phonePushOf(ctx).forget(deviceId);
    },
    changed: (sharing) => ctx.clients.broadcast({ type: "sharing", sharing }),
    push: (req, res, deviceId) => {
      void servePhonePush(ctx, req, res, deviceId).catch((err: unknown) => {
        warn("push", err, "a phone's request");
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    },
  });
  // a paired phone hears when a project finishes or needs the user
  const stopPhonePush = startPhonePush(ctx);
  // what projects serve on this computer's ports, for a window to open —
  // looked at only while a window can be seen: a hidden or minimised one,
  // or none, costs no lsof at all
  ctx.ports = new PortWatch({
    projects: () => ctx.store.list(),
    watched: () => [...ctx.clients.views.values()].some((view) => view.awake),
    own: () => ({ pids: ctx.desks.pids(), ports: [ctx.listeningPort, ctx.sharing.info().port] }),
    changed: (ports) => ctx.clients.broadcast({ type: "ports", ports }),
  });
  ctx.ports.start();
  // the desk tools a chat is offered are read once, when there is a host
  // and they never have been; after that from disk, without waking anything
  if (ctx.desks.hasHosts() && !ctx.desks.cachedTools().length) {
    void ctx.desks.tools().catch((err: unknown) => warn("desk", err, "reading the desk tools"));
  }

  const host = options.host ?? "127.0.0.1";

  // The port is part of the app's identity, not an implementation detail: the
  // window is served from it, so a different port every launch means a
  // different origin every launch, and everything the window keeps for itself
  // (localStorage) starts empty. That is worth more than politeness about a
  // port, so a ruri that outlived its app is retired for it before the
  // fallback below is ever reached — see server/port.ts.
  let claim: PortClaim = { outcome: "free" };
  if (options.reclaimPort && options.port !== 0) {
    claim = await claimPort(options.port, host, options.appPid);
    if (claim.outcome === "reclaimed") {
      console.log(
        `ruri took port ${options.port} back from a server that outlived its app (pid ${claim.pid})`,
      );
    }
  }

  return new Promise((resolve, reject) => {
    // Only a port that is still in use after all that falls back to an
    // ephemeral one, and it says so: a window on the wrong origin looks like
    // a ruri that has forgotten its preferences, and silence about why is
    // what makes that a mystery instead of a message.
    let attempt = options.port;
    let fallback: { wanted: number; reason: string } | undefined;
    server.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE" && attempt !== 0) {
        fallback = {
          wanted: options.port,
          reason: claim.outcome === "held" ? claim.reason : "another program is using it",
        };
        console.warn(
          `ruri could not have port ${options.port}: ${fallback.reason}. ` +
            `Falling back to an ephemeral port — this window starts on a new origin, ` +
            `so anything it keeps for itself will look empty.`,
        );
        attempt = 0;
        server.listen(0, host);
        return;
      }
      reject(error);
    });
    server.listen(attempt, host, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : options.port;
      ctx.listeningPort = port;
      console.log(`ruri server listening on ws://127.0.0.1:${port}`);
      // for local tooling that wants in: the token, readable by this user only
      const tokenFile = configPath("token");
      try {
        writeTextAtomic(tokenFile, options.token, 0o600);
      } catch (err) {
        warn("server", err, "writing the token file");
      }
      // the letters between agents left in flight when ruri last stopped
      // go on — now that a session built for one is told the right port
      try {
        restoreTalk(ctx);
      } catch (err) {
        warn("talk", err, "restoring the letters in flight");
      }
      // the chats that were at work when ruri last closed or crashed carry
      // on, a moment after launch so their harnesses are ready for them
      const resumeTimer = setTimeout(() => {
        try {
          resumeTurns(ctx);
        } catch (err) {
          warn("resume", err, "carrying on the turns in flight");
        }
      }, 3000);
      resumeTimer.unref?.();
      resolve({
        port,
        ...(fallback ? { portFallback: fallback } : {}),
        flush: () => {
          archive.flushAll();
          agentLogs.flushAll();
          crew.flushAll();
          ledger.flush();
          briefs.flush();
        },
        close: () =>
          new Promise<void>((done) => {
            freezeResume();
            stopLiveComponents();
            clearInterval(usageTimer);
            clearInterval(sweepTimer);
            clearTimeout(firstSweep);
            ctx.usage.stop();
            clearInterval(talkTimer);
            stopMigration(ctx);
            ctx.updater.stop();
            ctx.vault.stop();
            ctx.terminals.closeAll();
            void options.bridge?.closeAll();
            ctx.manager.disposeAll();
            ctx.crewManager.disposeAll();
            archive.flushAll();
            agentLogs.flushAll();
            crew.flushAll();
            ledger.flush();
            briefs.flush();
            try {
              fs.rmSync(tokenFile, { force: true });
            } catch (err) {
              warn("server", err, "removing the token file");
            }
            relay.stop();
            ctx.meters.stop();
            stopPhonePush();
            ctx.ports.stop();
            ctx.desks.stop();
            ctx.localDesks.stop();
            void ctx.sharing.close();
            for (const client of ctx.clients.sockets) client.close();
            // and whatever is still open to it goes too: a window still on
            // the page — one moving to another computer (desktop/main.ts)
            // — holds a connection that close() would otherwise wait on
            // for as long as the window stays
            wss.close(() => {
              server.closeAllConnections();
              server.close(() => done());
            });
          }),
      });
    });
  });
}
