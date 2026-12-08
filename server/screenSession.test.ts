import { describe, expect, test } from "bun:test";
import {
  findXauthority,
  parseProperties,
  pickSession,
  resolveSession,
  screenTrouble,
  sessionIds,
} from "./screenSession.js";

/**
 * A ruri serving from a systemd unit has no DISPLAY of its own; the screen
 * it shows is the session somebody is logged in to, found each time.
 */
describe("the screen's session", () => {
  test("loginctl's listing gives the user's sessions only", () => {
    const listing = [
      "      1 1000 justin06lee -     655     manager       -    no   -",
      "    104    0 root        -     1452823 user          -    no   -",
      "      3 1000 justin06lee seat0 2242    user          tty2 no   -",
    ].join("\n");
    expect(sessionIds(listing, "justin06lee")).toEqual(["1", "3"]);
  });

  test("the active graphical session is picked over an SSH one", () => {
    const ssh = { Id: "9", Type: "tty", Remote: "yes", Active: "yes" };
    const x = { Id: "3", Type: "x11", Remote: "no", Active: "no" };
    const w = { Id: "4", Type: "wayland", Remote: "no", Active: "yes" };
    expect(pickSession([ssh, x, w])?.["Id"]).toBe("4");
    expect(pickSession([ssh, x])?.["Id"]).toBe("3");
    expect(pickSession([ssh])).toBeUndefined();
  });

  test("an X11 session gets the manager's DISPLAY and its authority file", () => {
    const session = parseProperties("Type=x11\nDisplay=:1\nDesktop=KDE\n");
    const got = resolveSession(session, { DISPLAY: ":0", XAUTHORITY: "/run/user/1000/xauth_a" }, (t) => t);
    expect(got).toEqual({
      kind: "x11",
      env: { DISPLAY: ":0", XAUTHORITY: "/run/user/1000/xauth_a" },
      desktop: "KDE",
    });
  });

  test("with nothing from the manager, logind's display is used", () => {
    const got = resolveSession({ Type: "x11", Display: ":1" }, {}, () => undefined);
    expect(got.env).toEqual({ DISPLAY: ":1" });
  });

  test("nobody logged in is no screen", () => {
    expect(resolveSession(undefined, { DISPLAY: ":0" }, () => undefined)).toEqual({ kind: "none", env: {} });
  });

  test("the authority file is looked for where display managers put it", () => {
    const files = new Set(["/run/user/1000/xauth_unWwBa", "/home/u/.Xauthority"]);
    const exists = (f: string) => files.has(f);
    const list = () => ["bus", "xauth_unWwBa"];
    // what the manager said, when it's there
    expect(findXauthority("/home/u/.Xauthority", "/run/user/1000", "/home/u", exists, list)).toBe(
      "/home/u/.Xauthority",
    );
    // a stale word is passed over for the file that is
    expect(findXauthority("/run/user/1000/xauth_gone", "/run/user/1000", "/home/u", exists, list)).toBe(
      "/run/user/1000/xauth_unWwBa",
    );
    expect(
      findXauthority(
        undefined,
        "/run/user/1000",
        "/nowhere",
        () => false,
        () => [],
      ),
    ).toBeUndefined();
  });

  test("a Wayland session goes through the portal, on the session's bus", () => {
    const session = parseProperties("Type=wayland\nDesktop=KDE\n");
    const got = resolveSession(
      session,
      {
        DISPLAY: ":0",
        WAYLAND_DISPLAY: "wayland-1",
        DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus",
        XDG_RUNTIME_DIR: "/run/user/1000",
      },
      () => undefined,
    );
    expect(got).toEqual({
      kind: "wayland",
      env: {
        DISPLAY: ":0",
        WAYLAND_DISPLAY: "wayland-1",
        BANGBOO_DISPLAY: "wayland",
        DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus",
        XDG_RUNTIME_DIR: "/run/user/1000",
      },
      desktop: "KDE",
    });
    // told it's Wayland even when the manager doesn't name the display
    expect(resolveSession({ Type: "wayland" }, {}, () => undefined).env).toEqual({
      BANGBOO_DISPLAY: "wayland",
    });
  });

  test("what a Wayland screen lacks is said in the helper's words", () => {
    const said = screenTrouble(
      { kind: "wayland", env: {}, desktop: "KDE" },
      "showing a Wayland screen needs GStreamer's PipeWire plugin, and it is not installed: install gst-plugin-pipewire (Arch)",
    );
    expect(said).toStartWith("Showing a Wayland screen needs");
    expect(said).toContain("gst-plugin-pipewire");
    expect(screenTrouble({ kind: "wayland", env: {} }, undefined)).toBe("This screen can't be shown.");
    expect(screenTrouble({ kind: "none", env: {} }, undefined)).toContain("Nobody is logged in");
    expect(screenTrouble({ kind: "x11", env: {} }, "no picture")).toBe("no picture");
  });
});
