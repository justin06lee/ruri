import { describe, expect, test } from "bun:test";
import { passedPath } from "./desks.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { openPorts, parseCwds, parseLsof, parseSs, portOf, projectFor, realFolder } from "./ports.js";
import { tunnelPort } from "./tunnel.js";

/**
 * The pieces of ruri's devices work that read what the system or a window
 * hands them: which ports a project serves, which port a tunnel asks for,
 * and which paths the screen helper may be asked for.
 */
describe("ports a project serves", () => {
  test("an address's port, however lsof or ss writes it", () => {
    expect(portOf("*:3000")).toBe(3000);
    expect(portOf("127.0.0.1:5173")).toBe(5173);
    expect(portOf("[::1]:5173")).toBe(5173);
    expect(portOf("*:*")).toBeUndefined();
    expect(portOf("host:70000")).toBeUndefined();
  });

  test("lsof's fields, one listener per pid and port", () => {
    const text = ["p101", "cnode", "n*:3000", "n[::1]:3000", "p202", "cvite", "n127.0.0.1:5173", ""].join(
      "\n",
    );
    expect(parseLsof(text)).toEqual([
      { pid: 101, command: "node", port: 3000 },
      { pid: 202, command: "vite", port: 5173 },
    ]);
  });

  test("ss's lines, each program on the port", () => {
    const text = [
      'LISTEN 0 511 0.0.0.0:3000 0.0.0.0:* users:(("node",pid=11,fd=20))',
      'LISTEN 0 511 [::]:3000 [::]:* users:(("node",pid=11,fd=21))',
      'LISTEN 0 128 127.0.0.1:8000 0.0.0.0:* users:(("python3",pid=12,fd=3),("python3",pid=13,fd=3))',
    ].join("\n");
    expect(parseSs(text)).toEqual([
      { pid: 11, command: "node", port: 3000 },
      { pid: 12, command: "python3", port: 8000 },
      { pid: 13, command: "python3", port: 8000 },
    ]);
  });

  test("each pid's folder", () => {
    expect(parseCwds("p1\nfcwd\nn/a/b\np2\nfcwd\nn/c\n")).toEqual(
      new Map([
        [1, "/a/b"],
        [2, "/c"],
      ]),
    );
  });

  test("the deepest project holding a folder", () => {
    const projects = [
      { id: "outer", path: "/code" },
      { id: "inner", path: "/code/app" },
      { id: "other", path: "/code/application" },
    ];
    expect(projectFor("/code/app/web", projects)).toBe("inner");
    expect(projectFor("/code/app", projects)).toBe("inner");
    expect(projectFor("/code/apples", projects)).toBe("outer");
    expect(projectFor("/elsewhere", projects)).toBeUndefined();
    expect(projectFor(undefined, projects)).toBeUndefined();
  });

  test("a project opened through a link still owns what runs in it", () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruri-ports-")));
    try {
      fs.mkdirSync(path.join(dir, "real"));
      fs.symlinkSync(path.join(dir, "real"), path.join(dir, "link"));
      expect(realFolder(path.join(dir, "link"))).toBe(path.join(dir, "real"));
      expect(realFolder(path.join(dir, "gone"))).toBe(path.join(dir, "gone"));
      const projects = [{ id: "p", path: realFolder(path.join(dir, "link")) }];
      expect(projectFor(path.join(dir, "real", "web"), projects)).toBe("p");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("only projects' ports, never ruri's own or the system's, each once, in order", () => {
    const projects = [{ id: "p", path: "/code/p" }];
    const found = [
      { pid: 5, command: "vite", port: 5173, cwd: "/code/p" },
      { pid: 6, command: "node", port: 3000, cwd: "/code/p/api" },
      { pid: 6, command: "node", port: 3000, cwd: "/code/p/api" },
      { pid: 7, command: "ruri", port: 7777, cwd: "/code/p" },
      { pid: 8, command: "helper", port: 9000, cwd: "/code/p" },
      { pid: 9, command: "httpd", port: 80, cwd: "/code/p" },
      { pid: 10, command: "else", port: 4000, cwd: "/tmp" },
    ];
    expect(openPorts(found, projects, new Set([7]), new Set([9000]))).toEqual([
      { port: 3000, projectId: "p", command: "node" },
      { port: 5173, projectId: "p", command: "vite" },
    ]);
  });
});

describe("a tunnel's port", () => {
  test("a port, and nothing that isn't one", () => {
    expect(tunnelPort("/tunnel?port=5173")).toBe(5173);
    expect(tunnelPort("/tunnel?port=0")).toBeUndefined();
    expect(tunnelPort("/tunnel?port=65536")).toBeUndefined();
    expect(tunnelPort("/tunnel?port=80a")).toBeUndefined();
    expect(tunnelPort("/tunnel?port=-1")).toBeUndefined();
    expect(tunnelPort("/tunnel")).toBeUndefined();
  });
});

describe("what reaches the screen helper", () => {
  test("its element and a desk's stream, and nothing else", () => {
    expect(passedPath("/desk/embed/phaethon-desk.js")).toBe("/embed/phaethon-desk.js");
    expect(passedPath("/desk/v1/desks/local/desktop/stream?token=x")).toBe(
      "/v1/desks/local/desktop/stream?token=x",
    );
    expect(passedPath("/desk/v1/desks")).toBeUndefined();
    expect(passedPath("/desk/v1/tokens")).toBeUndefined();
    expect(passedPath("/desk/v1/desks/local/desktop/input")).toBeUndefined();
    expect(passedPath("/desk/v1/desks/../desktop/stream")).toBeUndefined();
    expect(passedPath("/desk/v1/desks/local/../stream")).toBeUndefined();
    expect(passedPath("/v1/desks/local/desktop/stream")).toBeUndefined();
  });
});
