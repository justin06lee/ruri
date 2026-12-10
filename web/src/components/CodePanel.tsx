import { useEffect, useRef, useState } from "react";
import { useCodePanel } from "../lib/codePanel";
import { usePresence } from "../lib/presence";
import { useRuri } from "../store";
import { DiffHunks } from "./Diff";

/** How narrow and how wide it may be dragged, in px and as a share of the
 *  window. */
const MIN_W = 320;
const MAX_SHARE = 0.6;

/**
 * The code sidebar: the left sidebar's twin on the window's right, a
 * rounded pane of glass its whole height, showing a file a turn changed —
 * the code and nothing else. Opened from a turn's changes (Changes.tsx);
 * it widens out from the window's edge, the chat giving way, and closes
 * the same way back. Its left edge drags it wider or narrower. caveira's,
 * as its desktop app has it.
 */
export function CodePanel() {
  const showing = useCodePanel((s) => s.showing);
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
  const [width, setWidth] = useState<number | undefined>();
  const drag = useRef<{ x: number; w: number } | null>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!here) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [here, close]);

  const file = (here ?? last)?.file;
  if (!shown || !file) return null;
  const cut = file.path.lastIndexOf("/");
  const name = cut === -1 ? file.path : file.path.slice(cut + 1);
  return (
    <aside
      ref={panel}
      className={`code-panel${leaving ? " leaving" : ""}`}
      aria-label={`${name}, as this turn changed it`}
      style={width ? { width } : undefined}
    >
      <div
        className="code-panel-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Drag to resize"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, w: panel.current?.offsetWidth ?? MIN_W };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const next = drag.current.w + (drag.current.x - e.clientX);
          setWidth(Math.round(Math.min(Math.max(next, MIN_W), window.innerWidth * MAX_SHARE)));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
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
          <button className="icon-button" title="Close" onClick={close}>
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
