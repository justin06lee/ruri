import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Project } from "../shared/protocol.js";
import {
  codeList,
  landingPath,
  projectFiles,
  stepAside,
  unmovable,
  uploadsNamed,
  writable,
} from "./moveProject.js";

/**
 * A project handed to another computer: what goes with it, where it lands
 * there, and where the folder it left goes.
 */
let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-move-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const put = (rel: string, text = "x") => {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

describe("what goes with it", () => {
  test("its chats' files, its memory and library, and nothing of another project", () => {
    const project: Project = { id: "p1", name: "demo", path: "/x", sessions: [{ id: "s1" }, { id: "s2" }] };
    for (const rel of [
      "sessions/s1.json",
      "sessions/s2.json",
      "history/s1.jsonl",
      "turns/s1/001.md",
      "turns/s1/002.md",
      "tracker/s2.json",
      "memory/p1.jsonl",
      "memory/p1.folds.json",
      "charters/p1.md",
      "components/p1.json",
      "library/p1/skills/a/SKILL.md",
      // another project's
      "sessions/s9.json",
      "memory/p9.jsonl",
      "turns/s9/001.md",
    ])
      put(rel);
    expect(projectFiles(project, dir).sort()).toEqual(
      [
        "charters/p1.md",
        "components/p1.json",
        "history/s1.jsonl",
        "library/p1/skills/a/SKILL.md",
        "memory/p1.folds.json",
        "memory/p1.jsonl",
        "sessions/s1.json",
        "sessions/s2.json",
        "tracker/s2.json",
        "turns/s1/001.md",
        "turns/s1/002.md",
      ].sort(),
    );
  });

  test("the uploads a chat names, each once", () => {
    expect(
      uploadsNamed('{"url":"/uploads/a-1.png"} and /uploads/b_2.jpg, /uploads/a-1.png; /elsewhere/c.png'),
    ).toEqual(["a-1.png", "b_2.jpg"]);
  });

  test("its folder, ignored files and all, but not what an install makes again", () => {
    put("src/index.ts");
    put(".env");
    put(".git/HEAD");
    put("node_modules/x/index.js");
    put("web/node_modules/y/index.js");
    put(".venv/bin/python");
    put("build/icon.png");
    fs.mkdirSync(path.join(dir, "empty"));
    fs.symlinkSync("src/index.ts", path.join(dir, "link.ts"));
    expect(codeList(dir).sort()).toEqual(
      [
        "./.env",
        "./.git",
        "./.git/HEAD",
        "./build",
        "./build/icon.png",
        "./empty",
        "./link.ts",
        "./src",
        "./src/index.ts",
        "./web",
      ].sort(),
    );
  });

  test("never the home folder, the disk's root, or a folder holding ruri's own", () => {
    expect(unmovable("/", "/Users/me", "/Users/me/.config/ruri")).toContain("too big");
    expect(unmovable("/Users/me", "/Users/me", "/Users/me/.config/ruri")).toContain("too big");
    expect(unmovable("/Users/me/.config", "/Users/me", "/Users/me/.config/ruri")).toContain("ruri's own");
    expect(unmovable("/Users/me/code/app", "/Users/me", "/Users/me/.config/ruri")).toBeUndefined();
  });
});

describe("where it lands", () => {
  const meta = (p: string) => ({ source: "charizard", home: "/Users/them", project: { path: p } });

  test("the same place under this home, when it was under that one", () => {
    expect(landingPath(meta("/Users/them/code/app"), "/Users/me", () => true)).toBe("/Users/me/code/app");
    expect(landingPath(meta("/opt/work/app"), "/Users/me", () => true)).toBe("/opt/work/app");
  });

  test("beside something already there, named for where it came from", () => {
    const taken = new Set(["/Users/me/code/app", "/Users/me/code/app (from charizard)"]);
    expect(landingPath(meta("/Users/them/code/app"), "/Users/me", (d) => !taken.has(d))).toBe(
      "/Users/me/code/app (from charizard 2)",
    );
  });

  test("ruri's files are written only where a move's files belong", () => {
    expect(writable("sessions/s1.json")).toBe(true);
    expect(writable("library/p1/skills/a/SKILL.md")).toBe(true);
    expect(writable("uploads/a.png")).toBe(true);
    expect(writable("projects.json")).toBe(false);
    expect(writable("secrets.json")).toBe(false);
    expect(writable("sessions/../secrets.json")).toBe(false);
    expect(writable("../elsewhere")).toBe(false);
    expect(writable("/etc/passwd")).toBe(false);
  });
});

describe("the folder it left", () => {
  test("into the Finder's Trash on macOS, kept apart from one of the same name", () => {
    const home = path.join(dir, "home");
    for (let i = 0; i < 2; i++) put(`home/code/app/f${i}`);
    expect(stepAside(path.join(home, "code/app"), home, "darwin")).toBe(path.join(home, ".Trash/app"));
    put("home/code/app/again");
    const second = stepAside(path.join(home, "code/app"), home, "darwin");
    expect(second).toMatch(/\/\.Trash\/app \d\d\.\d\d\.\d\d$/);
    expect(fs.existsSync(path.join(home, "code/app"))).toBe(false);
    expect(fs.readdirSync(path.join(home, ".Trash")).length).toBe(2);
  });

  test("into the freedesktop Trash on Linux, with where it came from", () => {
    const home = path.join(dir, "home");
    put("home/code/app/f");
    const before = process.env["XDG_DATA_HOME"];
    delete process.env["XDG_DATA_HOME"];
    try {
      const landed = stepAside(path.join(home, "code/app"), home, "linux");
      expect(landed).toBe(path.join(home, ".local/share/Trash/files/app"));
      const info = fs.readFileSync(path.join(home, ".local/share/Trash/info/app.trashinfo"), "utf8");
      expect(info).toContain(`Path=${path.join(home, "code/app")}`);
    } finally {
      if (before !== undefined) process.env["XDG_DATA_HOME"] = before;
    }
  });

  test("left where it is where there is no Trash to put it in", () => {
    put("home/code/app/f");
    expect(stepAside(path.join(dir, "home/code/app"), path.join(dir, "home"), "win32")).toBeUndefined();
    expect(fs.existsSync(path.join(dir, "home/code/app/f"))).toBe(true);
  });
});
