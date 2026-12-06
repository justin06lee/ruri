import { createElement, useEffect, useState } from "react";
import { HTTP_BASE, send, useRuri } from "../store";
import { usePresence } from "../lib/presence";

/** bangboo's element, loaded once from this window's own server
 *  (server/desks.ts passes it through from the screen helper). */
let loading: Promise<void> | undefined;
function loadElement(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    if (customElements.get("phaethon-desk")) return resolve();
    const script = document.createElement("script");
    script.src = `${HTTP_BASE}/desk/embed/phaethon-desk.js`;
    script.onload = () => void customElements.whenDefined("phaethon-desk").then(() => resolve());
    script.onerror = () => {
      loading = undefined;
      reject(new Error("The screen couldn't be loaded."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * The screen of the computer this window is onto, whole: seen live, and
 * driven with this device's own pointer and keys once clicked into — the
 * person at it always wins, and Hand back gives it back. Opened from the
 * computers menu (Computers.tsx). The stream and its take over are
 * bangboo's (<phaethon-desk>); what it needs from ruri is a token for this
 * one screen, asked for on the socket.
 */
export function Screen() {
  const screen = useRuri((s) => s.screen);
  const setScreen = useRuri((s) => s.setScreen);
  const name = useRuri((s) => s.sharing?.name ?? "");
  const { shown, leaving } = usePresence(screen.open, 220);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!screen.open) return;
    send({ type: "desk_open" });
    loadElement().then(
      () => setReady(true),
      (err: Error) => setFailed(err.message),
    );
  }, [screen.open]);

  if (!shown) return null;
  const error = screen.error ?? failed;
  return (
    <div className={`screen-sheet ${leaving ? "leaving" : ""}`} role="dialog" aria-label={`${name}'s screen`}>
      <div className="screen-head">
        <span className="screen-name">{name}</span>
        <button className="screen-close icon-button" title="Close" onClick={() => setScreen(false)}>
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
      </div>
      <div className="screen-body">
        {error ? (
          <p className="screen-said">{error}</p>
        ) : ready && screen.token ? (
          createElement("phaethon-desk", {
            class: "screen-desk",
            src: `${HTTP_BASE || location.origin}/desk`,
            desk: screen.desk,
            token: screen.token,
            controls: "",
          })
        ) : (
          <p className="screen-said">Connecting to {name}…</p>
        )}
      </div>
    </div>
  );
}
