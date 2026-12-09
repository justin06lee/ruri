import { createElement, useEffect, useState } from "react";
import { HTTP_BASE, LOCAL_DESK, send, useRuri } from "../store";
import { usePresence } from "../lib/presence";
import { ruriShell } from "../lib/shell";

/** How long another computer's screen page may take to load before the
 *  sheet says it hasn't. */
const FRAME_WAIT_S = 20;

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
 * A screen, whole: seen live, and driven with this device's own pointer and
 * keys once clicked into — the person at it always wins, and Hand back
 * gives it back. Opened from the computers menu (Computers.tsx): the
 * computer this window is onto's, one of its agents' desks, or another
 * paired computer's. The stream and its take over are bangboo's
 * (<phaethon-desk>). For the computer the window is onto, ruri gives a
 * token for the one screen, asked for on the socket; another computer's is
 * that computer's own page of it, framed, its key added by this device's
 * shell (desktop/main.ts).
 */
export function Screen() {
  const screen = useRuri((s) => s.screen);
  const setScreen = useRuri((s) => s.setScreen);
  const here = useRuri((s) => s.sharing?.name ?? "");
  const name = screen.label ?? screen.host?.name ?? here;
  const { shown, leaving } = usePresence(screen.open, 220);
  const [ready, setReady] = useState(false);
  const hostId = screen.host?.id;
  // what was heard is for the screen it was asked for: another asked for
  // since starts from nothing
  const asked = `${hostId ?? ""}|${screen.desk ?? ""}`;
  const [heard, setHeard] = useState<{ for: string; frame?: string; failed?: string } | null>(null);
  const frame = heard?.for === asked ? heard.frame : undefined;
  const failed = heard?.for === asked ? heard.failed : undefined;

  useEffect(() => {
    if (!screen.open) return;
    const key = `${hostId ?? ""}|${screen.desk ?? ""}`;
    if (hostId) {
      let live = true;
      const shell = ruriShell;
      if (!shell?.screenOf)
        queueMicrotask(() =>
          setHeard({ for: key, failed: "This ruri is too old to show another computer's screen." }),
        );
      else
        void shell.screenOf({ host: hostId, ...(screen.desk ? { desk: screen.desk } : {}) }).then((got) => {
          if (!live) return;
          setHeard(
            got.ok && got.src
              ? { for: key, frame: got.src }
              : { for: key, failed: got.error ?? "That computer didn't answer." },
          );
        });
      return () => {
        live = false;
      };
    }
    send({ type: "desk_open", ...(screen.desk ? { desk: screen.desk } : {}) });
    loadElement().then(
      () => setReady(true),
      (err: Error) => setHeard({ for: key, failed: err.message }),
    );
  }, [screen.open, hostId, screen.desk]);

  // another computer's page that doesn't load says why (the shell hears
  // the refusal or the network's error) — and one that never answers says
  // so too, rather than leaving the frame blank
  const [loaded, setLoaded] = useState<string | undefined>();
  useEffect(() => {
    if (!frame || failed) return;
    const key = asked;
    const fail = (error: string) => setHeard({ for: key, failed: error });
    const stop = ruriShell?.onScreenFailed?.((got) => {
      if (got.src === frame) fail(got.error);
    });
    const late =
      loaded === frame
        ? undefined
        : setTimeout(
            () => fail(`${name}'s screen hasn't loaded after ${FRAME_WAIT_S} seconds.`),
            FRAME_WAIT_S * 1000,
          );
    return () => {
      stop?.();
      if (late) clearTimeout(late);
    };
  }, [frame, failed, asked, loaded, name]);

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
        ) : hostId ? (
          frame ? (
            <iframe
              className="screen-desk screen-frame"
              src={frame}
              title={`${name}'s screen`}
              onLoad={() => setLoaded(frame)}
            />
          ) : (
            <p className="screen-said">Connecting to {name}…</p>
          )
        ) : ready && screen.token ? (
          createElement("phaethon-desk", {
            class: "screen-desk",
            src: `${HTTP_BASE || location.origin}/desk`,
            desk: screen.desk ?? LOCAL_DESK,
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
