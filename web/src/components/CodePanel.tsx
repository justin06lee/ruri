import { useEffect, useRef, useState } from "react";
import { useCodePanel } from "../lib/codePanel";
import { usePresence } from "../lib/presence";
import { useRuri } from "../store";
import { DiffHunks } from "./Diff";

/** Persisted width of the right code sidebar. */
const WIDTH_KEY = "ruri.code-panel-width";
const MIN_W = 320;
/** Minimum room kept for the conversation beside the sidebar. */
const MIN_CHAT = 480;
/** Drag distance past max width before smooth-snapping to fill the pane. */
const FILL_SNAP = 88;
const SNAP_MS = 280;

function readSavedWidth(): number | undefined {
  try {
    const raw = Number(localStorage.getItem(WIDTH_KEY));
    return raw >= MIN_W ? Math.round(raw) : undefined;
  } catch {
    return undefined;
  }
}

function saveWidth(w: number | undefined): void {
  try {
    if (w) localStorage.setItem(WIDTH_KEY, String(w));
    else localStorage.removeItem(WIDTH_KEY);
  } catch {
    // ignore storage errors
  }
}

function widest(containerWidth: number): number {
  return Math.max(MIN_W, Math.min(Math.round(containerWidth * 0.62), containerWidth - MIN_CHAT));
}

function baseName(filePath: string): string {
  const cut = filePath.lastIndexOf("/");
  return cut === -1 ? filePath : filePath.slice(cut + 1);
}

/**
 * The code sidebar: the left sidebar's twin on the window's right, a
 * rounded pane of Liquid Glass its whole height, showing the files a turn
 * changed. Dragging its left edge past the limit smooth-snaps it to fill
 * the pane (still floating 8px off every edge), and dragging back returns
 * it smoothly under the pointer; double-clicking the handle resets width.
 */
export function CodePanel() {
  const showing = useCodePanel((s) => s.showing);
  const pick = useCodePanel((s) => s.pick);
  const close = useCodePanel((s) => s.close);
  const activeId = useRuri((s) => s.activeId);
  const settingsOpen = useRuri((s) => s.settingsOpen);
  // it belongs to the chat it was opened from: gone with that chat
  const here = showing && showing.channelId === activeId && !settingsOpen ? showing : null;
  useEffect(() => {
    if (showing && !here) close();
  }, [showing, here, close]);
  const { shown, leaving } = usePresence(here !== null, 240);
  // what it showed, kept while it closes
  const [last, setLast] = useState(here);
  if (here && here !== last) setLast(here);

  const [width, setWidth] = useState<number | undefined>(() => readSavedWidth());
  const [filled, setFilled] = useState(false);
  const [over, setOver] = useState(false);
  const [snap, setSnap] = useState(false);
  const snapTimer = useRef<number | undefined>(undefined);
  const overTimer = useRef<number | undefined>(undefined);
  const panel = useRef<HTMLElement>(null);

  useEffect(
    () => () => {
      window.clearTimeout(snapTimer.current);
      window.clearTimeout(overTimer.current);
    },
    [],
  );

  // Reset full-screen snap once the panel has fully closed.
  if (!shown && (filled || over || snap)) {
    setFilled(false);
    setOver(false);
    setSnap(false);
  }

  useEffect(() => {
    if (!here) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [here, close]);

  const glide = () => {
    setSnap(true);
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(() => setSnap(false), SNAP_MS);
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = panel.current;
    const host = el?.parentElement;
    if (!el || !host || e.button !== 0) return;
    e.preventDefault();
    const right = el.getBoundingClientRect().right;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    let filling = filled;
    let settled = 0;

    const move = (ev: PointerEvent) => {
      const hostW = host.clientWidth;
      const max = widest(hostW);
      const want = right - ev.clientX;
      const shouldFill = filling ? want > max + FILL_SNAP / 2 : want > max + FILL_SNAP;
      if (shouldFill && !filling && performance.now() >= settled) {
        filling = true;
        settled = performance.now() + SNAP_MS;
        glide();
        window.clearTimeout(overTimer.current);
        setOver(true);
        setFilled(true);
        return;
      }
      if (!shouldFill && filling) {
        filling = false;
        settled = performance.now() + SNAP_MS;
        glide();
        setFilled(false);
        window.clearTimeout(overTimer.current);
        overTimer.current = window.setTimeout(() => setOver(false), SNAP_MS);
      }
      if (filling) return;
      const next = Math.round(Math.min(Math.max(want, MIN_W), max));
      setWidth(next);
      saveWidth(next);
    };

    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  const active = here ?? last;
  const file = active?.file;
  const files = active?.files ?? [];
  if (!shown || !file) return null;
  const name = baseName(file.path);

  return (
    <aside
      ref={panel}
      className={`code-panel${filled ? " full" : ""}${over ? " over" : ""}${snap ? " snap" : ""}${leaving ? " leaving" : ""}`}
      aria-label={`${name}, as this turn changed it`}
      style={!filled && width ? { width } : undefined}
    >
      <div
        className="code-panel-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Drag to resize — drag past the limit to fill, double-click to reset"
        title="Drag to resize — double-click to reset"
        onPointerDown={startResize}
        onDoubleClick={() => {
          glide();
          setFilled(false);
          window.clearTimeout(overTimer.current);
          overTimer.current = window.setTimeout(() => setOver(false), SNAP_MS);
          setWidth(undefined);
          saveWidth(undefined);
        }}
      />
      <div className="code-panel-inner">
        <header className="code-panel-head">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
            <path d="M14 3v5h5" />
          </svg>
          <span className="code-panel-name" title={file.path}>
            {name}
          </span>
          <span className="diff-added">+{file.added}</span>
          <span className="diff-removed">−{file.removed}</span>
          <button className="icon-button" title="Close (Esc)" onClick={close}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>
        {files.length > 1 && (
          <div className="code-panel-tabs" role="tablist" aria-label="Changed files in this turn">
            {files.map((item) => (
              <button
                key={item.path}
                type="button"
                role="tab"
                aria-selected={item.path === file.path}
                className={`code-panel-tab${item.path === file.path ? " active" : ""}`}
                title={item.path}
                onClick={() => pick(item.path)}
              >
                {baseName(item.path)}
              </button>
            ))}
          </div>
        )}
        <div className="code-panel-body">
          {file.diffs.map((diff, i) => (
            <div className="code-panel-patch" key={i}>
              <DiffHunks diff={diff} />
              {diff.truncated && <div className="diff-more">patch trimmed — the rest is not shown</div>}
            </div>
          ))}
        </div>
        <div className="diff-path" title={file.path}>
          {file.path}
        </div>
      </div>
    </aside>
  );
}
