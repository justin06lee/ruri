import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { clipPrompt } from "../../../shared/promptText";
import { HOME_ID, leadOf, type Project, type TranscriptEvent } from "../../../shared/protocol";
import { beat } from "../lib/beat";
import { StreamingMarkdown } from "../markdown";
import { railLabel } from "../lib/railLabel";
import { useSessionsMode } from "../lib/sessionsMode";
import { getPref, setPref } from "../prefs";
import {
  closeAgent,
  ensureTranscript,
  openAgent,
  requestHistory,
  send,
  useRuri,
  watchChannel,
} from "../store";
import { AgentsPage } from "./AgentsPage";
import { BridgeStrip } from "./Bridge";
import { Icon, TOOL_ICONS } from "./chat/Icon";
import { NO_EARLIER, NO_EVENTS, NO_QUEUED, NO_SUMMARIES } from "./chat/empty";
import { Components } from "./Components";
import { DesignSheet } from "./DesignSheet";
import { OpenPorts } from "./OpenPorts";
import { Composer } from "./Composer";
import { EmptyTop } from "./EmptyTop";
import { CompactionMark, EventView } from "./EventView";
import { Exchange, groupTurns, NO_EXCERPTS, turnExcerpts, type Half } from "./Exchange";
import { HomeDeck, type HomeTab } from "./HomeBoard";
import { AskCard } from "./PermissionBanner";
import { QueuedList, QueueStandby } from "./Queue";
import { RapidBar, type RapidFire } from "./RapidFire";
import { PromptRail } from "./PromptRail";
import { SidebarToggle } from "./SidebarToggle";
import { Steps } from "./Steps";
import { SelectionFlags } from "./Selection";
import { Sketch, type SketchBackground } from "./Sketch";
import { Skills } from "./Skills";
import { TeamPage } from "./TeamPage";
import { Thinking, WorkingLine } from "./Thinking";

/* The shell pane brings xterm with it — a quarter of the app's JavaScript,
   for something most sessions never open. It arrives when the `>_` button
   is pressed instead of on every launch. */
const ShellPane = lazy(() => import("./Terminal").then((m) => ({ default: m.ShellPane })));

/** Turns rendered before the first paint — more than fills a screen; the
 *  rest arrive behind it. */
const FIRST_TURNS = 6;
/** How many more each pass adds. */
const TURN_STEP = 30;
/** How long the pane gets to itself before the filling in starts. */
const SETTLE_MS = 120;
/** How long after a gesture a scroll still counts as the user's doing. */
const GESTURE_MS = 700;
/** Frames a freshly opened session is held at its bottom while it settles. */
const SETTLE_FRAMES = 8;
/** Turns at the tail that are always laid out for real: a session opens at
 *  its bottom, and the bottom cannot be an estimate. */
const LIVE_TURNS = 4;
/** How far below the view's top an opened exchange is brought to rest. */
const REVEAL_GAP = 16;
/** Where the quiet filling stops. Past this, turns arrive because you
 *  scrolled back for them — a pane that has quietly materialised its whole
 *  history is a pane that costs that much to take down again on the way
 *  out, and leaving a session is as common as entering one. */
const IDLE_CAP = 14;
/** Folded exchanges from before the newest compaction rendered at first.
 *  Each is one line, but a conversation can have hundreds of them, and
 *  React walks every one of them on every render of the pane. */
const EARLIER_FIRST = 24;
/** How many more each approach to the top adds. */
const EARLIER_STEP = 40;

/** Rapid fire's card fades in as it takes over and out as it hands on —
 *  the pane is the same one either way, so the classes ride on it. */
/** The toolbar's "…": the project's quieter pages, out of the bar until
 *  wanted. A dot on it says a turn named a new component. */
function PageMenu({
  fresh,
  onSkills,
  onComponents,
  onSheet,
}: {
  fresh: number;
  onSkills(): void;
  onComponents(): void;
  onSheet(): void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="page-menu" ref={ref}>
      <button
        className={`icon-button ${open ? "active" : ""}`}
        title="More"
        aria-haspopup="menu"
        onClick={() => setOpen(!open)}
      >
        <svg className="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
        {fresh > 0 && <span className="page-menu-dot" aria-label="new components" />}
      </button>
      {open && (
        <div className="dropdown-menu more-menu" role="menu">
          <button className="dropdown-item" role="menuitem" onClick={pick(onSkills)}>
            Skills
          </button>
          <button className="dropdown-item" role="menuitem" onClick={pick(onComponents)}>
            Components
            {fresh > 0 && <span className="page-menu-count">{fresh} new</span>}
          </button>
          <button className="dropdown-item" role="menuitem" onClick={pick(onSheet)}>
            Design sheet
          </button>
        </div>
      )}
    </div>
  );
}

function paneClass(base: string, rapid: RapidFire | undefined): string {
  return rapid?.on ? `${base} rapid-page${rapid.leaving ? " rapid-leaving" : ""}` : base;
}

/* ── chat pane ───────────────────────────────────────────────────── */

/**
 * The pane: which chat is open, and whether it is ready to show. Everything
 * per chat lives in ChatView below, keyed by the chat — so switching chats
 * starts its state (the page showing, the folds, how much is rendered)
 * over by construction rather than by a reset effect each.
 */
export function ChatPane({
  channelId,
  rapid,
}: {
  /** The channel to show, when it isn't the app's active one — rapid fire
   *  hands it the session it has picked, leaving the sidebar where it is. */
  channelId?: string;
  rapid?: RapidFire;
} = {}) {
  const storeActive = useRuri((s) => s.activeId);
  const activeId = channelId ?? storeActive;
  const storeProject = useRuri((s) =>
    activeId ? s.projects.find((p) => p.sessions.some((x) => x.id === activeId)) : undefined,
  );
  const { workspaceDir, home } = useRuri(useShallow((s) => ({ workspaceDir: s.workspaceDir, home: s.home })));
  const isHome = activeId === HOME_ID;
  const session = storeProject?.sessions.find((x) => x.id === activeId);
  // What this chat runs on: its own model, effort and mode over the
  // project's defaults — the same merge the server makes, so the pickers,
  // the gauges and the working line all describe this chat, not its folder.
  // Kept as one object while its inputs stand still: every message on
  // screen takes it as a prop, and a fresh copy per render (several a
  // second while a reply streams) re-rendered all of them each time.
  const project = useMemo<Project | undefined>(
    () =>
      isHome
        ? { id: HOME_ID, name: "ruri", path: workspaceDir, sessions: [], ...home }
        : storeProject && {
            ...storeProject,
            ...(session?.model ? { model: session.model } : {}),
            ...(session?.permissionMode ? { permissionMode: session.permissionMode } : {}),
            ...(session?.effort ? { effort: session.effort } : {}),
          },
    [isHome, workspaceDir, home, storeProject, session],
  );
  // The snapshot only carries a chat's last few events; the whole history
  // is asked for when the chat opens. Until it arrives the pane shows what
  // it has — the tail, or the whole chat as held before a reconnect — at
  // the bottom, where the view is pinned: the rest fills in above, out of
  // sight, rather than the pane standing blank for a round trip that over
  // a network is long enough to see. (The pointer on a chat's row usually
  // has it here whole before the click: prefetchTranscript.)
  const { loaded, connected } = useRuri(
    useShallow((s) => ({ loaded: activeId ? s.loaded[activeId] === true : true, connected: s.connected })),
  );
  // On screen: this chat, and no other, is sent its conversation as it
  // happens, and keeps its agent process warm between turns. Before the
  // effect below, so the server knows before the history is asked for.
  useEffect(() => (activeId ? watchChannel(activeId) : undefined), [activeId]);
  useEffect(() => {
    if (activeId && connected && !loaded) ensureTranscript(activeId);
  }, [activeId, connected, loaded]);
  // the agents page belongs to its chat: going to another one puts it away
  useEffect(() => {
    const panel = useRuri.getState().agentPanel;
    if (panel && panel.projectId !== activeId) closeAgent();
  }, [activeId]);

  // Native-picker results land here (always mounted) and route by target.
  const { picked, clearPicked } = useRuri(
    useShallow((s) => ({ picked: s.picked, clearPicked: s.clearPicked })),
  );
  useEffect(() => {
    if (!picked) return;
    if (picked.target === "workspace") send({ type: "set_workspace", path: picked.path });
    clearPicked();
  }, [picked, clearPicked]);

  if (!project || !activeId) {
    return <main className={paneClass("chat empty", rapid)} />;
  }
  return (
    <ChatView
      key={activeId}
      activeId={activeId}
      project={project}
      isHome={isHome}
      {...(storeProject ? { boardId: storeProject.id } : {})}
      {...(rapid ? { rapid } : {})}
    />
  );
}

/** One chat, from its opening to its composer. Mounted afresh per chat. */
function ChatView({
  activeId,
  project,
  boardId,
  isHome,
  rapid,
}: {
  activeId: string;
  project: Project;
  /** The project the boards (ideas, components) belong to; Home has none. */
  boardId?: string;
  isHome: boolean;
  rapid?: RapidFire;
}) {
  const pane = (base: string) => paneClass(base, rapid);
  // the chat's shell, a split at its foot while it is open (Terminal.tsx)
  const shellOpen = useRuri((s) => s.shellOpen[activeId] === true);
  const defaultEffort = useRuri((s) => s.defaultEffort);
  const shell = shellOpen && (
    <Suspense fallback={<div className="shell-pane" style={{ height: 300 }} />}>
      <ShellPane channelId={activeId} name={project.name} />
    </Suspense>
  );
  // everything the store keeps per chat, in one read
  const {
    transcript,
    draft,
    status,
    summaries,
    queuedItems,
    queueHeld,
    turn,
    stopping,
    unsent,
    crewAgents,
    earlier,
    history,
  } = useRuri(
    useShallow((s) => ({
      transcript: s.transcripts[activeId] ?? NO_EVENTS,
      draft: s.drafts[activeId],
      status: s.statuses[activeId] ?? "idle",
      summaries: s.summaries[activeId] ?? NO_SUMMARIES,
      queuedItems: s.queued[activeId] ?? NO_QUEUED,
      queueHeld: s.queueHeld[activeId],
      turn: s.turns[activeId],
      stopping: s.stopping[activeId] === true,
      unsent: Object.values(s.unsent).filter((id) => id === activeId).length,
      crewAgents: s.crew[activeId],
      // What a compaction left behind it: the live transcript opens on
      // the newest mark, and the exchanges before it come with it as an
      // outline (`earlier`) — shown above the mark, each folded to its
      // notes and opening on a click. Opening one (or an older mark's
      // brief) is what fetches the history's bodies.
      earlier: s.earlier[activeId] ?? NO_EARLIER,
      history: s.history[activeId],
    })),
  );
  const allPermissions = useRuri((s) => s.permissions);
  // a project's chat is its lead's, where its team's cards come up too:
  // nobody sees theirs
  const teamIds = useRuri(
    (s) =>
      s.projects
        .find((p) => p.id === boardId)
        ?.sessions.map((x) => x.id)
        .join(" ") ?? "",
  );
  const permissions = useMemo(() => {
    const team = new Set(teamIds.split(" "));
    return allPermissions.filter((p) => p.projectId === activeId || team.has(p.projectId));
  }, [allPermissions, activeId, teamIds]);
  // whose chat this is: the project's lead, which the user mostly talks
  // to — or a teammate, or the liaison, opened from the team page
  const seat = useRuri(
    useShallow((s) => {
      const board = s.projects.find((p) => p.id === boardId);
      const session = board?.sessions.find((x) => x.id === activeId);
      return {
        leadId: board ? leadOf(board)?.id : undefined,
        name: session?.title ?? "",
        duty: session?.duty ?? "",
        liaison: session?.liaison === true,
        watched: session?.watched === true,
      };
    }),
  );
  const isLead = isHome || seat.leadId === undefined || seat.leadId === activeId;
  const seatName = seat.liaison ? "Liaison" : seat.name || "untitled";
  // teammates at work, for the header's team button
  const teamWorking = useRuri(
    (s) =>
      (s.projects.find((p) => p.id === boardId)?.sessions ?? []).filter(
        (x) => x.id !== seat.leadId && s.statuses[x.id] === "working",
      ).length,
  );
  const { lastError, dismissError } = useRuri(
    useShallow((s) => ({ lastError: s.lastError, dismissError: s.dismissError })),
  );
  // Every agent this chat has — the model's, from its transcript, and the
  // ones you started yourself — for the header's count and the agents
  // page: the ones still working first, then the newest.
  const agents = useMemo(
    () =>
      [
        ...transcript.flatMap((e) => (e.kind === "tool" && e.agent ? [e.agent] : [])),
        ...(crewAgents ?? []),
      ].sort(
        (a, b) =>
          Number(b.status === "running") - Number(a.status === "running") || b.startedAt - a.startedAt,
      ),
    [transcript, crewAgents],
  );
  const agentsWorking = agents.filter((a) => a.status === "running").length;
  // The header's badges: numbers, not lists — a selector that mints a
  // fresh array every read spins useSyncExternalStore forever (React
  // error #185). Components named since the user last looked wear a star,
  // which is how you find out a turn named something without being taken
  // anywhere: the cards themselves are one click away.
  const { agentsOpen, freshComponents } = useRuri(
    useShallow((s) => ({
      agentsOpen: s.agentPanel !== null && s.agentPanel.projectId === activeId,
      freshComponents: boardId ? (s.components[boardId] ?? []).filter((i) => i.star).length : 0,
    })),
  );

  /**
   * The pane shows one thing at a time: the chat, or one of the project's
   * pages. No navigation and no overlay — the header's buttons swap this,
   * and pressing the lit one swaps it back. Sending a prompt extracts
   * tracker items, but it does not yank you onto the tracker page to look
   * at them — the toggle's badge is the whole notification.
   */
  const [page, setPage] = useState<"chat" | "components" | "sheet" | "skills" | "team">("chat");
  // One chat (the default) has no team behind the project chat, so no
  // Team page
  const oneChat = useSessionsMode();
  /**
   * Home is two pages under one strip — the agent's chat and the
   * statistics — and the strip remembers which one you were on across
   * launches. ("projects" is what the second one used to be; a window
   * that remembers it comes back to the chat, since the projects are
   * their own page off the sidebar now.)
   */
  const [homeTab, setHomeTabState] = useState<HomeTab>(() =>
    getPref("ruri-home-tab") === "stats" ? "stats" : "chat",
  );
  const setHomeTab = useCallback((tab: HomeTab) => {
    setHomeTabState(tab);
    setPref("ruri-home-tab", tab);
  }, []);
  // Home's pages slide past each other under one strip (HomeDeck); the
  // chat's side leaves the strip's height free at its top
  const homeDeck = isHome && !rapid?.on;

  // another of the project's pages takes the agents page's place, as it
  // would the chat's
  useEffect(() => {
    if (page !== "chat") closeAgent();
  }, [page]);

  // Rewind: pencil on a past prompt → a plain confirmation → the
  // conversation, what its turns did to the project (files, commits,
  // branches) and the context gauge go back to just before it ran, and the
  // prompt lands in the composer, exactly as it was written. Editing it is
  // then just typing; nothing sends until you press send. A project's
  // session only, and only while nothing is running.
  const { models, defaultModel } = useRuri(
    useShallow((s) => ({ models: s.models, defaultModel: s.defaultModel })),
  );
  const [rewindTarget, setRewindTarget] = useState<{ id: string; text: string } | null>(null);

  // The sketch pad takes the pane, like a page — blank, or on a picture
  // from the composer's strip. Leaving the channel leaves the pad.
  const [sketch, setSketch] = useState<{ background?: SketchBackground } | null>(null);
  const openSketch = useCallback(
    (background?: SketchBackground) => setSketch(background ? { background } : {}),
    [],
  );

  /**
   * How much of the transcript is on screen. A long session is hundreds of
   * messages of markdown, code and patches, and rendering all of it before
   * the first paint is what made switching sessions feel slow. The tail
   * paints immediately — that's what you're looking at — and the rest fills
   * in on idle frames behind it, so scrolling up finds it already there.
   */
  const [renderedTurns, setRenderedTurns] = useState(FIRST_TURNS);
  const [renderedEarlier, setRenderedEarlier] = useState(EARLIER_FIRST);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  /**
   * Follow the newest message, or stop following it. The scroller says so
   * too (`data-pinned`), which turns the browser's scroll anchoring off
   * while the view follows the bottom: the view is put back there after
   * every change anyway, and the anchoring, finding the node it held on to
   * replaced as a reply streams in, moved the scroll position in the middle
   * of a layout — which stalls the page until the compositor has caught up,
   * on every paragraph. Read back up the page, and the anchoring is back,
   * holding what you read in place as older turns land above it.
   */
  const pin = useCallback((next: boolean) => {
    pinnedRef.current = next;
    scrollRef.current?.toggleAttribute("data-pinned", next);
  }, []);
  useLayoutEffect(() => {
    scrollRef.current?.toggleAttribute("data-pinned", pinnedRef.current);
  }, []);

  // The rest of the transcript, a chunk at a time, on frames the app has
  // nothing better to do with. It lands above what you're reading, which the
  // browser's scroll anchoring holds in place. The wait before each pass is
  // what keeps it out of the way: the switch paints first, and a switch that
  // happens mid-fill cancels the fill rather than competing with it.
  useEffect(() => {
    if (renderedTurns >= transcript.length || renderedTurns >= IDLE_CAP) return;
    let idle = 0;
    const grow = () => setRenderedTurns((shown) => shown + TURN_STEP);
    const settle = setTimeout(() => {
      idle =
        typeof requestIdleCallback === "function"
          ? requestIdleCallback(grow, { timeout: 3000 })
          : window.setTimeout(grow, 0);
    }, SETTLE_MS);
    return () => {
      clearTimeout(settle);
      if (!idle) return;
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
      else clearTimeout(idle);
    };
  }, [renderedTurns, transcript.length]);

  /**
   * Put the view back on the newest message.
   *
   * Always now, never on the next frame, and never skipped because something
   * else already did it this frame. Both of those are tempting — reading
   * scrollHeight forces a layout of the whole transcript, and four things
   * ask for this — and both cost a frame painted at the wrong offset, which
   * is the flash on every session switch. The callers that matter run after
   * layout and before paint precisely so the correction lands invisibly; the
   * cheap part is the early return below, when the view is already there.
   * Stable: it reads the scroller through its ref, so the observers below
   * can hold it for the pane's whole life.
   */
  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 1) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  /**
   * When the view was last moved by a human.
   *
   * Half the scroll events in a session are nobody's doing: turns land above
   * what's rendered, markdown reflows, images decode, the composer changes
   * height. Reading "am I at the bottom?" off those and believing it is what
   * left a freshly opened session parked in the middle of itself — one racy
   * measurement during the switch set pinned to false, and from then on
   * nothing would re-bottom it.
   *
   * So only a gesture may unpin the view. Everything else may re-pin it, and
   * may never do the opposite.
   */
  const gestureRef = useRef(0);
  const noteGesture = () => {
    gestureRef.current = Date.now();
  };
  /** Where the view was last time, so a move upward can be recognised. */
  const lastTopRef = useRef(0);
  /** Whether this visit to the top has already asked for more turns. */
  const grewAtTop = useRef(false);
  /** The turn being read as more was asked for above it, and how far down
   *  the view it stood. */
  const heldRef = useRef<{ el: HTMLElement; top: number } | null>(null);

  // Scroll events arrive faster than the answer can change, and each one
  // reads three layout properties — measuring once a frame is enough.
  const scrollRead = useRef(false);
  /** The prompt being read, for the rail (PromptRail.tsx): the last turn
   *  whose top has passed under the pane's top. Found by halving, so a
   *  frame of scrolling measures a handful of turns, not all of them. */
  const [currentPrompt, setCurrentPrompt] = useState<string | undefined>();
  const readCurrentPrompt = () => {
    const el = scrollRef.current;
    if (!el) return;
    const turns = el.querySelectorAll<HTMLElement>(".turn[data-turn]");
    if (!turns.length) return;
    // at the foot of the chat the newest prompt is the one being read
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) return setCurrentPrompt(undefined);
    const line = el.getBoundingClientRect().top + el.clientHeight / 3;
    let low = 0;
    let high = turns.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (turns[mid]!.getBoundingClientRect().top <= line) low = mid;
      else high = mid - 1;
    }
    setCurrentPrompt(turns[low]!.dataset["turn"]);
  };
  const onScroll = () => {
    if (scrollRead.current) return;
    scrollRead.current = true;
    requestAnimationFrame(() => {
      scrollRead.current = false;
      const el = scrollRef.current;
      if (!el) return;
      readCurrentPrompt();
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      // A view that moved *up* was moved by someone: content landing above
      // pushes scrollTop down the page, never up, and content going away
      // only ever clamps it to the bottom (where nearBottom catches it).
      // This is what makes page-up work without the transcript having focus.
      const wentUp = el.scrollTop < lastTopRef.current - 2;
      lastTopRef.current = el.scrollTop;
      if (nearBottom) pin(true);
      else if (wentUp || Date.now() - gestureRef.current < GESTURE_MS) pin(false);
      setShowJump(!nearBottom && !pinnedRef.current);
      // Reading back through the session pulls the older turns in as you go
      // — one batch per approach to the top, not one per frame spent near
      // it. Resting at the top used to add thirty turns every frame, which
      // on a long session is the whole history rendered in a second.
      if (el.scrollTop >= 600) grewAtTop.current = false;
      else if (!grewAtTop.current && moreAbove.current) {
        grewAtTop.current = true;
        const from = el.getBoundingClientRect().top;
        for (const turn of el.querySelectorAll<HTMLElement>(".transcript-inner > .turn")) {
          const at = turn.getBoundingClientRect();
          if (at.bottom <= from) continue;
          heldRef.current = { el: turn, top: at.top };
          break;
        }
        setRenderedTurns((shown) => shown + TURN_STEP);
        // and the folded exchanges above them, by the same approach
        setRenderedEarlier((shown) => shown + EARLIER_STEP);
      }
    });
  };

  // Follow the conversation only while the user is at the bottom.
  useLayoutEffect(() => {
    if (pinnedRef.current) scrollToBottom();
  }, [scrollToBottom, transcript.length, draft?.text, permissions.length, status, queuedItems.length]);

  // Opening a session means opening it at the last thing said. The one
  // scroll at render time is not enough on its own: the tail is still
  // settling behind it — the window fills back in, markdown lays out, the
  // composer measures itself — so the bottom keeps moving for a few frames.
  // This holds it there until it stops moving, and stands down the moment
  // the user scrolls.
  const settleAtBottom = useCallback(() => {
    scrollToBottom();
    let frames = 0;
    let steady = 0;
    let was = -1;
    let raf = requestAnimationFrame(function settle() {
      if (!pinnedRef.current || frames++ > SETTLE_FRAMES) return;
      const el = scrollRef.current;
      // Two frames where the bottom hasn't moved means it has stopped
      // moving. Each of these frames costs a layout of the transcript, so
      // running the full count when the tail settled immediately is work
      // for nothing.
      if (el) {
        const height = el.scrollHeight;
        steady = height === was ? steady + 1 : 0;
        was = height;
        if (steady >= 2) return;
      }
      scrollToBottom();
      raf = requestAnimationFrame(settle);
    });
    return () => cancelAnimationFrame(raf);
  }, [scrollToBottom]);
  useLayoutEffect(() => settleAtBottom(), [settleAtBottom]);

  // Back from a page that took the whole pane — a script's or an agent's,
  // the team, the library. The transcript left the page while that one was
  // up and is a new element now, at its very top; nothing above runs again
  // for it, since the session never changed. So it was left there, the
  // whole conversation scrolled away, until the next thing said happened to
  // move it. Put back where it was: at the last thing said for a view that
  // was following it, and where the reader had got to for one read back up.
  const away = agentsOpen || page !== "chat";
  const wasAway = useRef(away);
  useLayoutEffect(() => {
    if (wasAway.current === away) return;
    wasAway.current = away;
    const el = scrollRef.current;
    if (away || !el) return;
    el.toggleAttribute("data-pinned", pinnedRef.current);
    if (!pinnedRef.current) {
      el.scrollTop = lastTopRef.current;
      return;
    }
    // a new element starts at its top: the first scroll it reports is not
    // somebody moving up the page
    lastTopRef.current = 0;
    return settleAtBottom();
  }, [away, settleAtBottom]);

  // Content keeps growing after the render-time scroll (images decode,
  // markdown settles) — while pinned, any growth re-bottoms the view, so a
  // relaunch opens at the latest message instead of partway up.
  const innerObserver = useRef<ResizeObserver | null>(null);
  const observeInner = useCallback(
    (node: HTMLDivElement | null) => {
      innerObserver.current?.disconnect();
      innerObserver.current = null;
      if (!node) return;
      const observer = new ResizeObserver(() => {
        if (pinnedRef.current) scrollToBottom();
      });
      observer.observe(node);
      innerObserver.current = observer;
    },
    [scrollToBottom],
  );

  // The composer floats over the transcript on no background of its own, so
  // the conversation runs behind it instead of stopping at a dead band. Two
  // measurements come off it: --composer-h, the whole dock (the tail's
  // padding and the fade), and --composer-box-h, the textbox alone (the jump
  // pill). The gauges stand taller than the box, so the pill rides the box
  // — it belongs a hair above what you type in, not above the gauges.
  const chatRef = useRef<HTMLElement>(null);
  const dockObserver = useRef<ResizeObserver | null>(null);
  const observeDock = useCallback(
    (node: HTMLDivElement | null) => {
      dockObserver.current?.disconnect();
      dockObserver.current = null;
      if (!node) return;
      const box = node.querySelector<HTMLElement>(".composer-box");
      // What was last written. A custom property set on the pane root
      // invalidates style for every node under it — the whole transcript — so
      // rewriting the same value on every observation is not free, and the
      // observer fires for every frame of a growing composer.
      let wrote = { dock: -1, boxTop: -1 };
      const measure = () => {
        const chat = chatRef.current;
        if (!chat) return;
        const dock = node.offsetHeight;
        // the dock's bottom is the pane's bottom, so this is exactly how far
        // up from the pane's floor the textbox starts
        const boxTop = Math.round(
          box ? node.getBoundingClientRect().bottom - box.getBoundingClientRect().top : dock,
        );
        if (dock === wrote.dock && boxTop === wrote.boxTop) return;
        wrote = { dock, boxTop };
        chat.style.setProperty("--composer-h", `${dock}px`);
        chat.style.setProperty("--composer-box-h", `${boxTop}px`);
      };
      const observer = new ResizeObserver(() => {
        measure();
        // a taller composer eats into the view — re-bottom so the newest
        // message stays put rather than sliding under it
        if (pinnedRef.current) scrollToBottom();
      });
      observer.observe(node);
      // the box grows on its own (a long prompt, an attachment strip) without
      // the dock following, whenever the gauges are still the taller pair
      if (box) observer.observe(box);
      dockObserver.current = observer;
      measure();
    },
    [scrollToBottom],
  );

  // Grouping walks the whole event stream, and the stream is long. It only
  // changes when the events do — not on every keystroke into the composer,
  // every token of a streaming reply, or every scroll that re-measures.
  const allTurns = useMemo(() => groupTurns(transcript), [transcript]);
  const shownTurns = useMemo(
    () => (renderedTurns >= allTurns.length ? allTurns : allTurns.slice(allTurns.length - renderedTurns)),
    [allTurns, renderedTurns],
  );
  // The rail's marks: every prompt of the live conversation.
  const railPrompts = useMemo(
    () =>
      allTurns.flatMap((turn) => {
        const head = turn.events[0];
        return !turn.solo && head?.kind === "user" ? [{ id: turn.turnId, label: railLabel(head.text) }] : [];
      }),
    [allTurns],
  );
  /** A mark clicked whose turn is not laid out yet: gone to once it is. */
  const [jumpTo, setJumpTo] = useState<string | undefined>();
  const goToTurn = useCallback(
    (id: string): boolean => {
      const turn = scrollRef.current?.querySelector<HTMLElement>(`.turn[data-turn="${CSS.escape(id)}"]`);
      if (!turn) return false;
      pin(false);
      turn.scrollIntoView({ block: "start", behavior: "smooth" });
      return true;
    },
    [pin],
  );
  const jumpToPrompt = (id: string) => {
    if (goToTurn(id)) return;
    const at = allTurns.findIndex((turn) => turn.turnId === id);
    if (at < 0) return;
    setRenderedTurns((shown) => Math.max(shown, allTurns.length - at));
    setJumpTo(id);
  };
  useEffect(() => {
    if (jumpTo && goToTurn(jumpTo)) setJumpTo(undefined);
  }, [jumpTo, shownTurns, goToTurn]);
  // Which halves of which exchanges are open, where that differs from how
  // each starts — open below the newest compaction, folded above it.
  const [opens, setOpens] = useState<Record<string, { prompt?: boolean; reply?: boolean }>>({});
  const [wantHistory, setWantHistory] = useState(false);
  /** The newest of the folded exchanges — the ones nearest the live
   *  conversation, which are what scrolling up reaches first. The rest
   *  arrive as the top is approached, as the live turns do. */
  const shownEarlier = useMemo(
    () => (renderedEarlier >= earlier.length ? earlier : earlier.slice(earlier.length - renderedEarlier)),
    [earlier, renderedEarlier],
  );

  const earlierIds = useMemo(
    () => new Set(earlier.flatMap((item) => (item.kind === "turn" ? [item.turnId] : []))),
    [earlier],
  );
  const needHistory =
    wantHistory ||
    Object.entries(opens).some(([id, open]) => (open.prompt || open.reply) && earlierIds.has(id));
  useEffect(() => {
    if (!history && needHistory) requestHistory(activeId);
  }, [activeId, history, needHistory]);
  // the history's turns by id — a mark's under `compaction-<id>`
  const historyTurns = useMemo(
    () => new Map((history ? groupTurns(history) : []).map((turn) => [turn.turnId, turn])),
    [history],
  );
  // What went in above goes in out of sight: what was being read stays
  // where it was. The browser's own anchoring does this everywhere but at
  // the very top, where it stands down — and the very top is where a fast
  // scroll up arrives. The view was left there, thirty turns further back
  // than the words that had been under it, and stuck: nothing more came
  // until it had been scrolled down again.
  const moreAbove = useRef(false);
  useLayoutEffect(() => {
    moreAbove.current = shownTurns.length < allTurns.length || shownEarlier.length < earlier.length;
    const held = heldRef.current;
    const scroller = scrollRef.current;
    if (!held || !scroller) return;
    heldRef.current = null;
    grewAtTop.current = false;
    if (pinnedRef.current || !held.el.isConnected) return;
    const moved = held.el.getBoundingClientRect().top - held.top;
    if (Math.abs(moved) < 1) return;
    scroller.scrollTop += moved;
    lastTopRef.current = scroller.scrollTop;
  }, [shownTurns, shownEarlier, allTurns, earlier]);

  /** What was just opened, for the view to go to the top of once it's on screen. */
  const revealRef = useRef<{ turnId: string; half: Half } | null>(null);
  const openHalf = useCallback(
    (turnId: string, half: Half) => {
      // reading back, not following: nothing may re-bottom the view now
      pin(false);
      revealRef.current = { turnId, half };
      setOpens((prev) => ({
        ...prev,
        [turnId]: half === "both" ? { prompt: true, reply: true } : { ...prev[turnId], [half]: true },
      }));
    },
    [pin],
  );
  const foldExchange = useCallback(
    (turnId: string) => setOpens((prev) => ({ ...prev, [turnId]: { prompt: false, reply: false } })),
    [],
  );
  /** A reply just folded, for the view to go back to if it was read past. */
  const foldedRef = useRef<string | null>(null);
  // one half back to its note; the other stays as it is (unset still means
  // how it starts, so a live reply stays open under a folded prompt)
  const foldHalf = useCallback((turnId: string, half: "prompt" | "reply") => {
    if (half === "reply") foldedRef.current = turnId;
    setOpens((prev) => ({ ...prev, [turnId]: { ...prev[turnId], [half]: false } }));
  }, []);
  const loadHistory = useCallback(() => setWantHistory(true), []);

  // Something just opened: the view goes to its top, to read it from the
  // start. Left alone, the view stayed put while the exchange grew — pinned
  // to the bottom it followed the growth to the end, and scrolled up the
  // browser's scroll anchoring held whatever was below in place, which comes
  // to the same thing. An earlier exchange waits here for its events.
  useLayoutEffect(() => {
    const want = revealRef.current;
    const scroller = scrollRef.current;
    if (!want || !scroller) return;
    const turn = scroller.querySelector<HTMLElement>(`[data-turn="${CSS.escape(want.turnId)}"]`);
    if (!turn) {
      revealRef.current = null;
      return;
    }
    const half = turn.querySelector<HTMLElement>(
      `[data-half="${want.half === "reply" ? "reply" : "prompt"}"]`,
    );
    if (!half) return;
    revealRef.current = null;
    // a reply with nothing in it (a stopped turn) has no top of its own
    const target = want.half === "both" || half.childElementCount === 0 ? turn : half;
    scroller.scrollTop +=
      target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - REVEAL_GAP;
  });

  // A reply folded from its pill halfway down: the reply goes, the view
  // stays where it was, and what's left there is whatever came after — the
  // fold happened somewhere out of sight. The view goes back up to the
  // note it folded to (the whole exchange, when its prompt is a note too).
  // Folded from where its note is still in view, nothing moves.
  useLayoutEffect(() => {
    const turnId = foldedRef.current;
    const scroller = scrollRef.current;
    if (!turnId || !scroller) return;
    foldedRef.current = null;
    const turn = scroller.querySelector<HTMLElement>(`[data-turn="${CSS.escape(turnId)}"]`);
    const note = turn?.querySelector<HTMLElement>(".msg.assistant.note");
    if (!turn || !note) return;
    const target = turn.querySelector('[data-half="prompt"]') ? note : turn;
    const past = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - REVEAL_GAP;
    if (past >= 0) return;
    pin(false);
    scroller.scrollTop += past;
  });

  const startRewind = useCallback(
    (event: Extract<TranscriptEvent, { kind: "user" }>) =>
      setRewindTarget({ id: event.id, text: event.text }),
    [],
  );

  const busy = status === "working" || status === "permission";

  // The model this chat runs on — an unset one is the crowned default —
  // and what the catalog says of it.
  const model = project.model || defaultModel;
  const modelChoice = models.find((m) => m.value === model);
  // Rewind works on every harness, and the project goes back the same way
  // on all of them (ruri's own checkpoints); what differs is the
  // conversation. Claude and Codex fork their own at the kept exchange;
  // other harnesses come back on a brief of what is kept.
  const providerRoute = modelChoice?.provider;
  const claudeRoute = !providerRoute;
  const canRewind = !isHome && !busy;
  const askRewind = canRewind ? startRewind : undefined;

  const viewEvent = useCallback(
    (event: TranscriptEvent) => (
      <EventView
        key={event.id}
        event={event}
        project={project}
        channelId={activeId}
        onRewind={askRewind}
      />
    ),
    [project, activeId, askRewind],
  );

  // Home keeps no header bar — the transcript starts at the top; the
  // tracker page still auto-opens there and closes from its own X.
  const pageName = agentsOpen
    ? "Agents"
    : page === "skills"
      ? "Skills"
      : page === "components"
        ? "Components"
        : page === "sheet"
          ? "Design sheet"
          : page === "team"
            ? "Team"
            : null;
  const header = !isHome ? (
    <header className="chat-header">
      <div className="chat-header-left">
        <SidebarToggle />
        {isLead && pageName ? (
          // a page of the project's own: its title is the project's, and it
          // goes back to the chat — no second heading naming the page
          <div className="chat-id">
            <button
              type="button"
              className="chat-title chat-title-link"
              title={`Back to ${project.name}`}
              onClick={() => (agentsOpen ? closeAgent() : setPage("chat"))}
            >
              {project.name}
            </button>
          </div>
        ) : isLead ? (
          <div className="chat-id">
            <div className="chat-title">{project.name}</div>
            {/* a folder's agent: the folder's chat, over every project in it */}
            {project.folderAgent && (
              <div className="chat-role">folder agent · minds every project in this folder</div>
            )}
          </div>
        ) : (
          <div className="chat-id seat">
            <button
              className="ghost chat-back"
              title={`Back to ${project.name}'s lead`}
              onClick={() => seat.leadId && useRuri.getState().setActive(seat.leadId)}
            >
              <Icon d="M15 18l-6-6 6-6" />
              {project.name}
            </button>
            <div className="chat-title">{seatName}</div>
            <div className="chat-role" title={seat.liaison ? undefined : seat.duty || undefined}>
              {seat.liaison
                ? `liaison of ${project.name} · other projects’ agents reach it`
                : `teammate of ${project.name}${seat.duty ? ` · ${seat.duty}` : ""}`}
            </div>
          </div>
        )}
      </div>
      {seat.watched && (
        // midna's to set and unset (set_chat_watch): only a word here
        <div className="chat-watch" title="midna hears when this chat is done or waiting on you">
          midna is watching
        </div>
      )}
      <div className="header-controls">
        <OpenPorts projectId={project.id} />
        {!oneChat && (
          <button
            className={`icon-button ${page === "team" ? "active" : ""} ${teamWorking > 0 ? "badged" : ""}`}
            title={
              teamWorking > 0
                ? `Team — ${teamWorking} at work behind the lead`
                : "Team — who works behind the lead, and the liaison other projects reach"
            }
            onClick={() => setPage(page === "team" ? "chat" : "team")}
          >
            {/* one figure ahead, two behind it: the lead and its team */}
            <Icon d="M12 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM7.5 19v-1.5a4.5 4.5 0 0 1 9 0V19M5 8.5a2 2 0 1 1 0 4M19 8.5a2 2 0 1 0 0 4M2.5 18v-1a3 3 0 0 1 3-3M21.5 18v-1a3 3 0 0 0-3-3" />
            {teamWorking > 0 && <span className="tracker-badge">{teamWorking}</span>}
          </button>
        )}
        <button
          className={`icon-button ${agentsOpen ? "active" : ""} ${agentsWorking > 0 ? "badged" : ""}`}
          title={
            agentsOpen
              ? "Back to the chat"
              : agentsWorking > 0
                ? `Agents — ${agentsWorking} still at work (agents and background scripts); watch one, or start one of your own`
                : "Agents — start one of your own, and see every agent and background script this chat has started"
          }
          onClick={() => {
            if (agentsOpen) closeAgent();
            else {
              setPage("chat");
              openAgent(activeId);
            }
          }}
        >
          <Icon d={TOOL_ICONS["agent"]!} />
          {agentsWorking > 0 && <span className="tracker-badge">{agentsWorking}</span>}
        </button>
        <PageMenu
          fresh={freshComponents}
          onSkills={() => {
            if (agentsOpen) closeAgent();
            setPage("skills");
          }}
          onComponents={() => {
            if (agentsOpen) closeAgent();
            setPage("components");
          }}
          onSheet={() => {
            if (agentsOpen) closeAgent();
            setPage("sheet");
          }}
        />
      </div>
    </header>
  ) : (
    <SidebarToggle floating />
  );

  // Home's tab strip steps aside while a pad is open (styles.css)
  const sketching = sketch !== null;
  useEffect(() => {
    if (!sketching) return;
    document.documentElement.toggleAttribute("data-sketching", true);
    return () => {
      document.documentElement.toggleAttribute("data-sketching", false);
    };
  }, [sketching]);

  // What the chat shows — on Home, the chat's side of the deck.
  const view = (() => {
    // The pad, wherever it was opened from — over a fresh session as much
    // as over a conversation.
    if (sketch) {
      return (
        <main className={pane("chat")}>
          {header}
          <Sketch
            channelId={activeId}
            {...(sketch.background ? { background: sketch.background } : {})}
            onClose={() => setSketch(null)}
          />
        </main>
      );
    }

    // The agents page takes the whole pane, the way the project's other pages do.
    if (agentsOpen) {
      return (
        <main className={pane("chat")}>
          {header}
          <AgentsPage channelId={activeId} project={project} agents={agents} />
        </main>
      );
    }

    // A header button swaps the whole pane for that page — no navigation,
    // just this branch; the lit button swaps it back. Ahead of the hero: a
    // fresh session has the same header, and its buttons have to go
    // somewhere before the first prompt as much as after it.
    if (page !== "chat") {
      return (
        <main className={pane("chat")}>
          {header}
          {page === "components" && boardId && <Components projectId={boardId} />}
          {page === "sheet" && boardId && <DesignSheet projectId={boardId} />}
          {page === "skills" && <Skills {...(boardId ? { projectId: boardId } : {})} />}
          {page === "team" && <TeamPage project={project} onClose={() => setPage("chat")} />}
        </main>
      );
    }

    // No conversation yet (Home or a fresh project): the marks of whoever
    // made its model, a big title, and the composer front and center.
    if (transcript.length === 0 && !draft && permissions.length === 0) {
      return (
        <main className={pane("chat home-hero")}>
          {lastError && (
            <div className="error-bar" role="status">
              <Icon d="M12 3l10 18H2L12 3zM12 9v5M12 17h.01" />
              <span>{lastError}</span>
              <button className="icon-button" aria-label="Dismiss error" onClick={dismissError}>
                <Icon d="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
          )}
          {/* a project chat's header — the agents, skills and boards — is
              there before its first prompt too; Home has none */}
          {header}
          <div className="hero">
            <EmptyTop
              home={isHome}
              model={model}
              {...(modelChoice ? { choice: modelChoice } : {})}
              {...(isHome ? {} : { title: isLead ? project.name : seatName })}
            />
            <div className="hero-composer">
              {rapid?.on && <RapidBar rapid={rapid} />}
              <Composer
                channelId={activeId}
                project={project}
                busy={busy}
                onSketch={openSketch}
                {...(rapid?.on ? { onSent: () => rapid.advance("sent") } : {})}
              />
            </div>
          </div>
          {shell}
        </main>
      );
    }

    return (
      <main className={pane("chat")} ref={chatRef}>
        {header}

        {lastError && (
          <div className="error-bar" role="status">
            <Icon d="M12 3l10 18H2L12 3zM12 9v5M12 17h.01" />
            <span>{lastError}</span>
            <button className="icon-button" aria-label="Dismiss error" onClick={dismissError}>
              <Icon d="M6 6l12 12M18 6L6 18" />
            </button>
          </div>
        )}

        {homeDeck && <div className="home-tabs-space" aria-hidden />}

        {/* the holder ends where the composer begins, so the jump pill always
            floats just above the composer no matter how tall it grows */}
        <div className="transcript-holder">
          <div
            className="transcript"
            ref={scrollRef}
            onScroll={onScroll}
            onWheel={noteGesture}
            onTouchMove={noteGesture}
            onPointerDown={noteGesture}
            onKeyDown={noteGesture}
          >
            <div className="transcript-inner" ref={observeInner}>
              {/* the earlier exchanges wait for every live turn below them to
                be laid out — until then the tail is what's on screen */}
              {shownTurns.length === allTurns.length &&
                shownEarlier.map((item) => {
                  if (item.kind === "compaction") {
                    const full = historyTurns.get(`compaction-${item.id}`)?.events[0];
                    return (
                      <div className="turn" key={`earlier-${item.id}`}>
                        <CompactionMark
                          event={
                            full?.kind === "compaction"
                              ? full
                              : {
                                  kind: "compaction",
                                  id: item.id,
                                  text: "",
                                  ts: item.ts,
                                  ...(item.cleared ? { cleared: true as const } : {}),
                                }
                          }
                          load={loadHistory}
                        />
                      </div>
                    );
                  }
                  const open = opens[item.turnId];
                  const promptOpen = open?.prompt ?? false;
                  const replyOpen = open?.reply ?? false;
                  return (
                    <Exchange
                      key={`earlier-${item.turnId}`}
                      turnId={item.turnId}
                      events={promptOpen || replyOpen ? historyTurns.get(item.turnId)?.events : undefined}
                      note={summaries[item.turnId]}
                      prompt={item.prompt}
                      reply={item.reply}
                      count={item.count}
                      promptOpen={promptOpen}
                      replyOpen={replyOpen}
                      replyFolds={replyOpen}
                      foldable
                      loading={(promptOpen || replyOpen) && !history}
                      project={project}
                      channelId={activeId}
                      onRewind={askRewind}
                      onOpen={openHalf}
                      onFold={foldExchange}
                      onFoldHalf={foldHalf}
                    />
                  );
                })}
              {shownTurns.map((turn, index) => {
                const head = turn.events[0];
                // far enough up that the browser may skip laying it out until
                // it comes near the viewport — see .turn.far
                const far = index < shownTurns.length - LIVE_TURNS;
                // a compaction mark, or what came before the first prompt
                if (turn.solo || head?.kind !== "user") {
                  return (
                    <div className={far ? "turn far" : "turn"} key={turn.turnId}>
                      <Steps
                        events={turn.events}
                        live={index === shownTurns.length - 1 && status === "working"}
                        view={viewEvent}
                      />
                    </div>
                  );
                }
                const open = opens[turn.turnId];
                const promptOpen = open?.prompt ?? true;
                const replyOpen = open?.reply ?? true;
                const cut = promptOpen && replyOpen ? NO_EXCERPTS : turnExcerpts(turn);
                return (
                  <Exchange
                    key={turn.turnId}
                    turnId={turn.turnId}
                    events={turn.events}
                    note={summaries[turn.turnId]}
                    prompt={cut.prompt}
                    reply={cut.reply}
                    count={turn.events.length}
                    promptOpen={promptOpen}
                    replyOpen={replyOpen}
                    replyFolds={open?.reply === true}
                    // below the newest mark nothing has notes to fold to
                    foldable={false}
                    far={far}
                    project={project}
                    channelId={activeId}
                    onRewind={askRewind}
                    onOpen={openHalf}
                    onFold={foldExchange}
                    onFoldHalf={foldHalf}
                  />
                );
              })}
              {draft && (
                <div className="msg assistant streaming">
                  <StreamingMarkdown text={draft.text} />
                  <span className="cursor" ref={beat("blink")} />
                </div>
              )}
              {status === "working" && (
                <div className="working">
                  {!draft && <Thinking />}
                  {stopping ? (
                    // the stop is heard; the harness is winding the turn down
                    <div className="working-line">
                      <span className="working-word">Stopping…</span>
                    </div>
                  ) : (
                    turn && <WorkingLine turn={turn} effort={project.effort || defaultEffort} />
                  )}
                </div>
              )}
              {unsent > 0 && (
                // on screen, and in the outbox: it goes the moment there is
                // a line to the server again (store.ts, sendPrompt)
                <div className="unsent-note">
                  {unsent === 1 ? "This prompt goes" : `These ${unsent} prompts go`} as soon as ruri is
                  reachable again.
                </div>
              )}
              {/* neither a question nor a naming is an allow/deny — each gets
                its own card, and only a real tool call gets allow/deny */}
              {permissions.map((request) => (
                <AskCard key={request.requestId} request={request} />
              ))}
              {queuedItems.length > 0 && (
                <QueuedList projectId={activeId} items={queuedItems} held={queueHeld !== undefined} />
              )}
              {queueHeld && queuedItems.length > 0 && (
                <QueueStandby projectId={activeId} count={queuedItems.length} hold={queueHeld} />
              )}
            </div>
          </div>

          <SelectionFlags scrollerRef={scrollRef} />
          <PromptRail prompts={railPrompts} active={currentPrompt} onJump={jumpToPrompt} />

          {showJump && (
            <button className="jump-latest" onClick={() => scrollToBottom("smooth")}>
              <Icon d="M12 5v14M5 12l7 7 7-7" /> Latest
            </button>
          )}
          {rapid?.on && <RapidBar rapid={rapid} floating />}
          <BridgeStrip channelId={activeId} stacked={rapid?.on} />
        </div>

        {rewindTarget && (
          <div className="confirm-overlay" onClick={() => setRewindTarget(null)}>
            <div
              className="confirm-card"
              role="alertdialog"
              aria-modal="true"
              aria-label="Rewind to this prompt"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Escape") setRewindTarget(null);
              }}
            >
              <div className="confirm-title">Rewind to this prompt?</div>
              <div className="confirm-quote">{clipPrompt(rewindTarget.text, 240, rewindTarget.text)}</div>
              <div className="confirm-body">
                {claudeRoute || providerRoute === "codex"
                  ? "The conversation goes back to the moment before this prompt ran — everything after it is discarded."
                  : "The conversation goes back to the moment before this prompt ran — everything after it is discarded, and the harness starts again from a brief of what's kept."}{" "}
                What those turns did to the project goes back too — the files they changed, the commits,
                branches and tags they made — while your own edits in between, and other chats' work, stay.
                The prompt itself lands in the composer, so you can edit it there and send when you're ready.
              </div>
              <div className="confirm-actions">
                <button className="ghost" onClick={() => setRewindTarget(null)}>
                  Cancel
                </button>
                <button
                  className="primary destructive"
                  autoFocus
                  onClick={() => {
                    send({ type: "rewind", projectId: activeId, eventId: rewindTarget.id });
                    setRewindTarget(null);
                  }}
                >
                  Rewind
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="composer-dock" ref={observeDock}>
          <Composer
            channelId={activeId}
            project={project}
            busy={busy}
            onSketch={openSketch}
            {...(rapid?.on ? { onSent: () => rapid.advance("sent") } : {})}
          />
        </div>
        {shell}
      </main>
    );
  })();

  // Home: the chat and the statistics on one track, the strip over both.
  if (homeDeck) return <HomeDeck tab={homeTab} onTab={setHomeTab} chat={view} />;
  return view;
}
