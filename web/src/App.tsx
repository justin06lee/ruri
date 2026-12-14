import { Screen } from "./components/Screen";
import { useEffect, useState } from "react";
import { ChatPane } from "./components/ChatPane";
import { CodePanel } from "./components/CodePanel";
import { Settings } from "./components/Settings";
import { RapidWaiting, useRapidFire } from "./components/RapidFire";
import { ProjectsPage } from "./components/HomeBoard";
import { Sidebar } from "./components/Sidebar";
import { SidebarToggle, useSidebar } from "./components/SidebarToggle";
import { Switcher } from "./components/Switcher";
import { prewarmMarkdown } from "./lib/markdownHtml";
import { connect, useRuri } from "./store";

let connectedOnce = false;

/** How many events of each chat to render ahead of being asked. */
const PREWARM_TAIL = 24;
/** How still the app has to be before it renders ahead. */
const PREWARM_QUIET_MS = 1200;

/**
 * Render the projects you haven't opened yet, on frames with nothing else
 * to do. Markdown is cached by its own text, so this is the whole trick
 * behind a project opening instantly the first time you click it: by then
 * its lead's last screenful is already HTML. (The window holds Home's and
 * the leads' transcripts only; a team's are the server's.)
 *
 * It reads the whole transcript map, which changes on every event any
 * session emits — so it renders nothing itself and lives in its own leaf
 * component, rather than making the sidebar and the open conversation
 * re-render along with it several times a second during a turn.
 */
function usePrewarm(): void {
  const transcripts = useRuri((s) => s.transcripts);
  const activeId = useRuri((s) => s.activeId);
  // The map changes with every event of every session, several times a
  // second during a turn, and walking all of them to build a list of text
  // to pre-render is not something to do at that rate. Rendering ahead is
  // only ever worth doing when nothing is happening, so it waits for a
  // pause — and a turn in progress simply keeps pushing the pause back.
  const [quiet, setQuiet] = useState(transcripts);
  useEffect(() => {
    const timer = setTimeout(() => setQuiet(transcripts), PREWARM_QUIET_MS);
    return () => clearTimeout(timer);
  }, [transcripts]);

  useEffect(() => {
    const pending = Object.entries(quiet)
      .filter(([channelId]) => channelId !== activeId)
      .flatMap(([, events]) =>
        events
          .slice(-PREWARM_TAIL)
          .flatMap((event) => (event.kind === "assistant" || event.kind === "user" ? [event.text] : [])),
      );
    if (pending.length === 0) return;
    let index = 0;
    let handle = 0;
    const pass = (deadline?: IdleDeadline) => {
      while (index < pending.length && (!deadline || deadline.timeRemaining() > 6)) {
        prewarmMarkdown(pending[index]!);
        index += 1;
      }
      if (index >= pending.length) return;
      schedule();
    };
    const schedule = () => {
      handle =
        typeof requestIdleCallback === "function"
          ? requestIdleCallback(pass, { timeout: 4000 })
          : window.setTimeout(pass, 50);
    };
    schedule();
    return () => {
      if (!handle) return;
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(handle);
      else clearTimeout(handle);
    };
  }, [quiet, activeId]);
}

function Prewarm(): null {
  usePrewarm();
  return null;
}

export function App() {
  useEffect(() => {
    if (!connectedOnce) {
      connectedOnce = true;
      connect();
    }
  }, []);

  // Rapid fire lives out here, above the pane it drives: the pane remounts on
  // every hand-off (fresh scroll, fresh composer, the fade replayed), and the
  // line has to outlive that.
  const rapid = useRapidFire();
  const showing = rapid.on ? rapid.current : undefined;
  const settingsOpen = useRuri((s) => s.settingsOpen);
  const setSettingsOpen = useRuri((s) => s.setSettingsOpen);
  const sidebarCollapsed = useSidebar((s) => s.collapsed);
  // ⌘\ (or Ctrl+\) folds the left sidebar smoothly away and brings it back
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === "\\") {
        if (useRuri.getState().settingsOpen) return;
        e.preventDefault();
        useSidebar.getState().toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // the projects page takes the pane the way settings does: it is not a
  // chat, and nothing about a chat should be underneath it
  const projectsOpen = useRuri((s) => s.projectsOpen);

  return (
    <div
      className={`app${settingsOpen ? " settings-open" : ""}${sidebarCollapsed && !settingsOpen ? " sidebar-collapsed" : ""}`}
    >
      <Prewarm />
      <Sidebar />
      <Switcher />
      {settingsOpen ? (
        <Settings onClose={() => setSettingsOpen(false)} />
      ) : projectsOpen ? (
        <main className="chat projects-pane">
          <SidebarToggle floating />
          <ProjectsPage />
        </main>
      ) : rapid.on && !showing ? (
        <RapidWaiting rapid={rapid} />
      ) : (
        <ChatPane key={showing ?? "active"} {...(showing ? { channelId: showing } : {})} rapid={rapid} />
      )}
      {/* the code sidebar: beside the pane, which gives way to it */}
      <CodePanel />
      {/* the hand-off card sits over the pane, not inside it: the pane
          remounts underneath while this is up, which is the point */}
      {rapid.intro && (
        <div className="rapid-intro" key={rapid.intro}>
          <div className="rapid-intro-name">{rapid.intro}</div>
        </div>
      )}
      {/* last, so its close button is last: macOS takes the window's drag
          regions in page order, not stacking order, so a drag region after
          it (the chat's header, under the sheet's head) swallowed the click */}
      <Screen />
    </div>
  );
}
