/**
 * Whose screen the screen helper should look at, on Linux.
 *
 * A ruri serving at boot or over SSH (a systemd user unit, `--serve`) runs
 * with no DISPLAY on purpose: it must outlive a logout. Its screen helper
 * inherited that, and could only guess `:0` with no key to it — "Authorization
 * required" from the X server of the very desktop somebody is logged in to.
 *
 * So the screen is looked for each time a window asks for it: the user's
 * own graphical session on this computer, from logind (its type, whether
 * it's the active one) and the systemd user manager's environment, where
 * Plasma, GNOME and most others put DISPLAY and XAUTHORITY as they start.
 * Nobody logged in, and there's no screen to show — said so, rather than an
 * X error. A Wayland session is shown through the desktop's portal (the
 * helper's ScreenCast + RemoteDesktop session, read with GStreamer), which
 * needs the session's D-Bus rather than its display: that goes into the
 * helper's environment too, with BANGBOO_DISPLAY=wayland so it never mistakes
 * the session's XWayland for the screen.
 */
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** What a screen is, for the helper. */
export interface ScreenSession {
  /** x11 and wayland: a graphical session found; inherited: ruri runs in one
   *  already, as it was started; none: nobody is at this computer's screen. */
  kind: "x11" | "wayland" | "inherited" | "none";
  /** What goes into the helper's environment for it. */
  env: Record<string, string>;
  /** The desktop, as logind names it (KDE, GNOME…), when it does. */
  desktop?: string;
}

/** `key=value` lines (loginctl show-session, systemctl show-environment). */
export function parseProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) out[line.slice(0, at)] = line.slice(at + 1).trim();
  }
  return out;
}

/** The session ids loginctl lists for a user. */
export function sessionIds(listing: string, user: string): string[] {
  const ids: string[] = [];
  for (const line of listing.split("\n")) {
    const cols = line.trim().split(/\s+/);
    // SESSION UID USER SEAT LEADER CLASS TTY IDLE SINCE (SEAT may be "-")
    if (cols.length >= 3 && cols[2] === user && /^\w+$/.test(cols[0]!)) ids.push(cols[0]!);
  }
  return ids;
}

/** The user's graphical session to show: the active one, else any local
 *  one, of logind's sessions' properties. */
export function pickSession(sessions: Array<Record<string, string>>): Record<string, string> | undefined {
  const graphical = sessions.filter(
    (s) =>
      (s["Type"] === "x11" || s["Type"] === "wayland") && s["Remote"] !== "yes" && s["State"] !== "closing",
  );
  return graphical.find((s) => s["Active"] === "yes") ?? graphical[0];
}

/** The X authority file for a display: the manager's word when the file is
 *  there, else where the usual display managers put it. */
export function findXauthority(
  told: string | undefined,
  runtimeDir: string,
  home: string,
  exists: (file: string) => boolean = fs.existsSync,
  list: (dir: string) => string[] = (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  },
): string | undefined {
  if (told && exists(told)) return told;
  const candidates = [
    // KWin's XWayland, and SDDM's X11 sessions
    ...list(runtimeDir)
      .filter((name) => name.startsWith("xauth_"))
      .map((name) => path.join(runtimeDir, name)),
    path.join(runtimeDir, "gdm", "Xauthority"),
    path.join(home, ".Xauthority"),
  ];
  return candidates.find(exists);
}

/** The session, from what logind and the user manager said. */
export function resolveSession(
  session: Record<string, string> | undefined,
  managerEnv: Record<string, string>,
  xauthority: (told: string | undefined) => string | undefined,
): ScreenSession {
  if (!session) return { kind: "none", env: {} };
  const kind = session["Type"] === "wayland" ? "wayland" : "x11";
  const env: Record<string, string> = {};
  const display = managerEnv["DISPLAY"] || session["Display"] || (kind === "x11" ? ":0" : "");
  if (display) env["DISPLAY"] = display;
  const auth = xauthority(managerEnv["XAUTHORITY"]);
  if (auth) env["XAUTHORITY"] = auth;
  if (kind === "wayland") {
    if (managerEnv["WAYLAND_DISPLAY"]) env["WAYLAND_DISPLAY"] = managerEnv["WAYLAND_DISPLAY"];
    env["BANGBOO_DISPLAY"] = "wayland";
  }
  // the portal answers on the session's bus
  for (const name of ["DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR"]) {
    const value = managerEnv[name];
    if (value) env[name] = value;
  }
  const desktop = session["Desktop"] || managerEnv["XDG_CURRENT_DESKTOP"];
  return { kind, env, ...(desktop ? { desktop } : {}) };
}

const run = (cmd: string, args: string[]) =>
  new Promise<string>((resolve) =>
    execFile(cmd, args, { timeout: 3000, encoding: "utf8" }, (err, stdout) => resolve(err ? "" : stdout)),
  );

/** This computer's screen as it is right now, for the helper. */
export async function screenSession(): Promise<ScreenSession> {
  if (process.platform !== "linux") return { kind: "inherited", env: {} };
  // started on a screen: that one, as it always was
  if (process.env["DISPLAY"] || process.env["WAYLAND_DISPLAY"]) {
    const wayland = process.env["XDG_SESSION_TYPE"] === "wayland" || !!process.env["WAYLAND_DISPLAY"];
    return { kind: wayland ? "wayland" : "inherited", env: {} };
  }
  const user = os.userInfo().username;
  const ids = sessionIds(await run("loginctl", ["list-sessions", "--no-legend"]), user);
  const sessions = await Promise.all(
    ids.map(async (id) => parseProperties(await run("loginctl", ["show-session", id]))),
  );
  const managerEnv = parseProperties(await run("systemctl", ["--user", "show-environment"]));
  const runtimeDir = process.env["XDG_RUNTIME_DIR"] || `/run/user/${os.userInfo().uid}`;
  return resolveSession(pickSession(sessions), managerEnv, (told) =>
    findXauthority(told, runtimeDir, os.homedir()),
  );
}

/** What to say when the screen couldn't be shown: the session's reason when
 *  it has one, the helper's own words otherwise. */
export function screenTrouble(session: ScreenSession, helperSaid: string | undefined): string {
  const name = os.hostname();
  if (session.kind === "none")
    return `Nobody is logged in to ${name}'s screen, so there's nothing to show. Log in there and try again.`;
  if (session.kind === "wayland" && helperSaid) {
    // the helper says what's missing (the portal, GStreamer's PipeWire
    // plugin) in a sentence of its own
    return helperSaid.charAt(0).toUpperCase() + helperSaid.slice(1);
  }
  return helperSaid ?? "This screen can't be shown.";
}
