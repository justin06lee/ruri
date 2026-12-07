import { useEffect, useRef, useState } from "react";
import { send, useRuri } from "../store";
import { usePresence } from "../lib/presence";
import { ruriShell, type ShellState } from "../lib/shell";

const CHECK = (
  <svg
    className="dropdown-check"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

/**
 * The computers menu, at the foot of the sidebar: the name of the computer
 * the window is onto, and a click away, every computer this device is
 * paired with — one more click and the window is onto it. Only the desktop
 * app can move its window (desktop/remote.ts); a browser's page shows the
 * name and nothing opens.
 */
export function Computers({ user }: { user: string }) {
  const sharing = useRuri((s) => s.sharing);
  const remoteDevice = useRuri((s) => s.remoteDevice);
  const setSettingsOpen = useRuri((s) => s.setSettingsOpen);
  const setScreen = useRuri((s) => s.setScreen);
  const agentDesks = useRuri((s) => s.agentDesks);
  // a project on its way to another computer: its step, said here
  const projectMove = useRuri((s) => s.projectMove);
  const setProjectMove = useRuri((s) => s.setProjectMove);
  const [open, setOpen] = useState(false);
  const [shell, setShell] = useState<ShellState | null>(null);
  /** Which paired computers answered, by host id — learned as the menu opens. */
  const [answering, setAnswering] = useState<Record<string, boolean>>({});
  const [moving, setMoving] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const { shown, leaving } = usePresence(open);

  useEffect(() => {
    let live = true;
    void ruriShell?.state().then((state) => live && setShell(state));
    return () => {
      live = false;
    };
  }, []);

  // what the shell knows, again each time the menu opens: a computer paired
  // in Settings since shows up
  useEffect(() => {
    if (!open || !ruriShell) return;
    let live = true;
    // the desks agents are working in now, on the computer the window is onto
    send({ type: "agent_desks_get" });
    void ruriShell.state().then((state) => live && setShell(state));
    void ruriShell.peers().then((peers) => {
      if (!live) return;
      const found: Record<string, boolean> = {};
      for (const peer of peers) if (peer.ruri?.hostId) found[peer.ruri.hostId] = peer.online;
      setAnswering(found);
    });
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      live = false;
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // until the shell has said, the server's own name for the computer
  const here = shell ? (shell.using?.name ?? shell.computer) : (sharing?.name ?? "");

  const move = (id: string | null) => {
    if (!ruriShell) return;
    const current = shell?.using?.id ?? null;
    setOpen(false);
    if (id === current) return;
    setMoving(id ?? "here");
    void ruriShell.use(id).finally(() => setMoving(null));
  };

  if (!ruriShell) {
    return (
      <span className="account-name">
        {user || "account"}
        {remoteDevice !== null && sharing?.name && <span className="account-where"> on {sharing.name}</span>}
      </span>
    );
  }

  const current = shell?.using?.id ?? null;
  // every screen there is to see from here: the computer the window is onto,
  // the other paired ones, and the desks agents have running
  const others = shell?.hosts.filter((h) => h.id !== current) ?? [];
  const screens = current !== null || others.length > 0 || agentDesks.length > 0;
  if (projectMove) {
    const said = projectMove.error ?? `${projectMove.step}…`;
    return (
      <div className="dropdown computers" ref={ref}>
        <button
          key={projectMove.error ? "stopped" : "moving"}
          className={`computers-trigger computers-move ${projectMove.error ? "stopped" : ""}`}
          title={projectMove.error ? `${said} Click to close.` : said}
          // a move under way can't be stopped from here; one that stopped is put away
          onClick={() => projectMove.error && setProjectMove(null)}
        >
          {said}
        </button>
      </div>
    );
  }
  return (
    <div className="dropdown computers" ref={ref}>
      <button
        className={`computers-trigger ${open ? "open" : ""}`}
        title="Your computers"
        onClick={() => setOpen(!open)}
      >
        <span className="computers-user">{user || "account"}</span>
        <span className="account-where"> on {moving ? "…" : here}</span>
      </button>
      {shown && (
        <div className={`dropdown-menu up computers-menu ${leaving ? "leaving" : ""}`} role="listbox">
          <button
            role="option"
            aria-selected={current === null}
            className={`dropdown-item computers-item ${current === null ? "selected" : ""}`}
            onClick={() => move(null)}
          >
            {CHECK}
            <span className="computers-name">{shell?.computer ?? "This computer"}</span>
            <span className="computers-dot on" aria-hidden />
          </button>
          {shell?.hosts.map((h) => (
            <button
              key={h.id}
              role="option"
              aria-selected={current === h.id}
              className={`dropdown-item computers-item ${current === h.id ? "selected" : ""}`}
              onClick={() => move(h.id)}
            >
              {CHECK}
              <span className="computers-name">{h.name}</span>
              <span
                className={`computers-dot ${answering[h.id] === true || current === h.id ? "on" : answering[h.id] === false ? "off" : ""}`}
                aria-hidden
              />
            </button>
          ))}
          {screens && <div className="dropdown-rule" />}
          {current !== null && (
            <button
              className="dropdown-item computers-item"
              onClick={() => {
                setOpen(false);
                setScreen(true);
              }}
            >
              {CHECK}
              {here}'s screen
            </button>
          )}
          {others.map((h) => (
            <button
              key={`screen:${h.id}`}
              className="dropdown-item computers-item"
              onClick={() => {
                setOpen(false);
                setScreen(true, { host: { id: h.id, name: h.name } });
              }}
            >
              {CHECK}
              {h.name}'s screen
            </button>
          ))}
          {agentDesks.map((d) => (
            <button
              key={`desk:${d.handle}`}
              className="dropdown-item computers-item"
              title={`An agent's desk on ${d.host}`}
              onClick={() => {
                setOpen(false);
                setScreen(true, { desk: d.handle, label: `${d.name} on ${d.host}` });
              }}
            >
              {CHECK}
              {d.name} on {d.host}
            </button>
          ))}
          <div className="dropdown-rule" />
          <button
            className="dropdown-item computers-item"
            onClick={() => {
              setOpen(false);
              setSettingsOpen(true, "devices");
            }}
          >
            {CHECK}
            Add a computer…
          </button>
        </div>
      )}
    </div>
  );
}
