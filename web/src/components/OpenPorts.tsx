import { useEffect, useState } from "react";
import type { OpenPort } from "../../../shared/protocol";
import { useRuri } from "../store";
import { ruriShell } from "../lib/shell";

/** How long a port that went away takes to fade out. */
const LEAVE_MS = 160;

/**
 * The ports a project is serving, in its chat's top bar: a dev server a
 * chat or a terminal started, one click from the user's browser. On the
 * computer ruri runs on, that is its localhost; with the window onto
 * another computer, the desktop app carries the port to this device's own
 * localhost first (desktop/forwards.ts). A browser's page on another
 * device has no way to, so it shows none.
 */
export function OpenPorts({ projectId }: { projectId: string }) {
  const ports = useRuri((s) => s.ports);
  const remoteDevice = useRuri((s) => s.remoteDevice);
  const canOpen = Boolean(ruriShell?.openPort) || remoteDevice === null;
  const mine = canOpen ? ports.filter((p) => p.projectId === projectId) : [];
  const [failed, setFailed] = useState<Record<number, string>>({});

  // a port that went away fades rather than vanishing: noticed as the
  // list changes (state from the render before, as React allows)
  const key = mine.map((p) => p.port).join(",");
  const [last, setLast] = useState<{ key: string; ports: OpenPort[] }>({ key, ports: mine });
  const [leaving, setLeaving] = useState<OpenPort[]>([]);
  if (last.key !== key) {
    const now = new Set(mine.map((p) => p.port));
    const gone = last.ports.filter((p) => !now.has(p.port));
    setLeaving((l) => [...l.filter((p) => !now.has(p.port)), ...gone]);
    setLast({ key, ports: mine });
  }
  useEffect(() => {
    if (!leaving.length) return;
    const done = setTimeout(() => setLeaving([]), LEAVE_MS);
    return () => clearTimeout(done);
  }, [leaving]);
  const shown: Array<OpenPort & { leaving?: boolean }> = [
    ...mine,
    ...leaving.map((p) => ({ ...p, leaving: true })),
  ].sort((a, b) => a.port - b.port);

  const open = (port: number) => {
    setFailed(({ [port]: _gone, ...rest }) => rest);
    if (ruriShell?.openPort) {
      void ruriShell.openPort(port).then((answer) => {
        if (!answer.ok) setFailed((f) => ({ ...f, [port]: answer.error ?? "It wouldn't open." }));
      });
    } else window.open(`http://localhost:${port}/`, "_blank", "noopener");
  };

  if (!shown.length) return null;
  return (
    // more than the bar has room for scroll sideways, as tabs do; a wheel
    // turned up and down scrolls them too
    <div
      className="port-pills"
      onWheel={(e) => {
        if (e.deltaX === 0 && e.deltaY !== 0) e.currentTarget.scrollLeft += e.deltaY;
      }}
    >
      {shown.map((p) => (
        <button
          key={p.port}
          className={`port-pill ${p.leaving ? "leaving" : ""} ${failed[p.port] ? "failed" : ""}`}
          title={failed[p.port] ?? `Open localhost:${p.port} (${p.command}) in your browser`}
          onClick={() => open(p.port)}
        >
          localhost:{p.port}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M8 16L16 8M9 8h7v7" />
          </svg>
        </button>
      ))}
    </div>
  );
}
