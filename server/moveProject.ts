/**
 * A project handed from one computer to another: its code, its chats and
 * everything ruri keeps of it, so it carries on over there as it was here.
 *
 * The desktop shell runs a move (desktop/move.ts), talking to both
 * computers' servers: this one's with its token, a paired one's at its
 * sharing door with this device's key. Each side does its half here:
 *
 *   GET  /move/meta?project=ID  the project as projects.json has it, and
 *                               every file ruri keeps of it (its chats'
 *                               transcripts, histories and turn records,
 *                               its memory, library and tracker, the
 *                               uploads those name), as JSON
 *   GET  /move/code?project=ID  its folder, as a gzipped tar
 *   POST /move/receive          either of those, kept to be imported
 *   POST /move/import           {meta, code}: the folder unpacked and the
 *                               project opened here, ids and all
 *   POST /move/done             {project}: closed on the computer it left
 *
 * The folder it leaves goes to that computer's Trash once it is open on
 * the other (stepAside): a hand-off, not a copy. One copy is the one
 * worked on, and a move back lands where it was rather than beside a stale
 * one. The Trash keeps it, should it be wanted.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import type * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import type { Project } from "../shared/protocol.js";
import { busy } from "./channel.js";
import { configPath } from "./configDir.js";
import type { ServerContext } from "./context.js";
import { closeProjectById } from "./handlers/projects.js";
import { errorMessage, isMissing, warn } from "./log.js";
import { computerName } from "./sharing.js";

/** What a project's move carries besides its code. */
export interface MoveMeta {
  /** The computer it came from, as a person would say it. */
  source: string;
  /** Its home folder there, so a path under it lands under this one's. */
  home: string;
  project: Project;
  /** Config-relative path → its bytes, base64. */
  files: Record<string, string>;
}

/** Folders a move leaves behind: what a build or an install makes again,
 *  and only that. Everything else goes, ignored by git or not — a .env
 *  is ignored and still the project's. */
export const SKIPPED = new Set([
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".parcel-cache",
  "DerivedData",
  ".gradle",
  "Pods",
]);

/** Where a move's pieces wait between arriving and being imported. */
function movesDir(): string {
  return configPath("moves");
}

/** How long an unclaimed piece is kept. */
const KEEP_MS = 60 * 60 * 1000;

/** Every file ruri keeps of a project, as paths under the config folder
 *  that exist. */
export function projectFiles(project: Project, root = configPath()): string[] {
  const wanted: string[] = [];
  const add = (rel: string) => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(path.join(root, rel));
    } catch {
      return;
    }
    if (stat.isFile()) wanted.push(rel);
    else if (stat.isDirectory()) {
      for (const name of fs.readdirSync(path.join(root, rel))) add(path.join(rel, name));
    }
  };
  for (const session of project.sessions) {
    add(path.join("sessions", `${session.id}.json`));
    add(path.join("history", `${session.id}.jsonl`));
    add(path.join("turns", session.id));
    add(path.join("tracker", `${session.id}.json`));
  }
  const id = project.id;
  for (const name of [`${id}.jsonl`, `${id}.folds.json`, `${id}.pairs.json`]) add(path.join("memory", name));
  add(path.join("charters", `${id}.md`));
  add(path.join("components", `${id}.json`));
  add(path.join("tracker", `${id}.json`));
  add(path.join("library", id));
  return wanted;
}

/** The uploads a text names (/uploads/<file>): the pictures in a chat, a
 *  library entry's screenshots. */
export function uploadsNamed(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\/uploads\/([\w.-]+)/g)) found.add(match[1]!);
  return [...found];
}

/** Why a folder can't be moved, if it can't: the home folder, the disk's
 *  root, or one holding ruri's own — handing those off would take far
 *  more than a project with them. */
export function unmovable(dir: string, home = os.homedir(), config = configPath()): string | undefined {
  const at = path.resolve(dir);
  if (at === path.parse(at).root || at === path.resolve(home)) return `${at} is too big to move.`;
  const holds = (inner: string) => inner === at || inner.startsWith(at + path.sep);
  if (holds(path.resolve(config))) return `${at} holds ruri's own files, so it stays.`;
  return undefined;
}

/** The project and everything ruri keeps of it, for another computer. */
export function exportMeta(ctx: ServerContext, projectId: string): MoveMeta {
  const project = ctx.store.get(projectId);
  if (!project) throw new Error("No such project.");
  if (project.folderAgent) throw new Error("A folder's agent stays with its folder.");
  const refused = unmovable(project.path);
  if (refused) throw new Error(refused);
  const working = project.sessions.filter((s) => busy(ctx, s.id));
  if (working.length) throw new Error(`${project.name} has a chat at work. Stop it or let it finish first.`);
  // what the archive still holds in hand goes to disk first
  ctx.archive.flushAll();
  const files: Record<string, string> = {};
  const named = new Set<string>();
  for (const rel of projectFiles(project)) {
    const bytes = fs.readFileSync(configPath(rel));
    files[rel] = bytes.toString("base64");
    if (!rel.startsWith("library")) for (const name of uploadsNamed(bytes.toString("utf8"))) named.add(name);
  }
  for (const name of named) {
    try {
      files[path.join("uploads", name)] = fs.readFileSync(configPath("uploads", name)).toString("base64");
    } catch (err) {
      if (!isMissing(err)) warn("move", err, "an upload");
    }
  }
  return { source: computerName(), home: os.homedir(), project, files };
}

/** Every path in a project's folder a move carries, folders included,
 *  relative to it ("./src/a.ts"). Links go as links. */
export function codeList(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch (err) {
      warn("move", err, `reading ${rel}`);
      return;
    }
    for (const entry of entries) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (SKIPPED.has(entry.name)) continue;
        out.push(child);
        walk(child);
      } else if (entry.isFile() || entry.isSymbolicLink()) out.push(child);
    }
  };
  walk(".");
  return out;
}

/** The project's folder, gzipped tar, written to `res`. */
function sendCode(ctx: ServerContext, projectId: string, res: http.ServerResponse): void {
  const project = ctx.store.get(projectId);
  if (!project) {
    fail(res, 404, "No such project.");
    return;
  }
  let list: string[];
  try {
    list = codeList(project.path);
  } catch (err) {
    fail(res, 500, errorMessage(err));
    return;
  }
  // the list on stdin, each name ended by a NUL: bsdtar and GNU tar both
  // read it that way, and neither goes into a folder it was only named
  const tar = spawn("tar", ["-czf", "-", "--no-recursion", "--null", "-T", "-"], {
    cwd: project.path,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let said = "";
  tar.stderr.on("data", (chunk: Buffer) => {
    said = (said + chunk.toString("utf8")).slice(-2000);
  });
  res.writeHead(200, { "content-type": "application/gzip" });
  tar.stdout.pipe(res);
  tar.on("close", (code) => {
    if (code !== 0) {
      warn("move", new Error(said.trim() || `tar exited ${code}`), "packing the code");
      res.destroy();
    }
  });
  res.on("close", () => {
    if (tar.exitCode === null) tar.kill();
  });
  tar.stdin.on("error", () => undefined);
  tar.stdin.end(list.map((p) => `${p}\0`).join(""));
}

/** A piece of a move, kept until it is imported (or an hour passes). */
function receive(req: http.IncomingMessage, res: http.ServerResponse): void {
  const dir = movesDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // the ones nobody came back for
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    try {
      if (Date.now() - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true });
    } catch {
      // gone already
    }
  }
  const id = randomBytes(12).toString("hex");
  const file = path.join(dir, id);
  const out = fs.createWriteStream(file, { mode: 0o600 });
  req.pipe(out);
  const failed = (err: unknown) => {
    out.destroy();
    fs.rmSync(file, { force: true });
    if (!res.headersSent) fail(res, 500, errorMessage(err));
  };
  req.on("error", failed);
  out.on("error", failed);
  out.on("finish", () => json(res, 200, { ok: true, id }));
}

/** A received piece's file, by the id it was given. */
function piece(id: unknown): string {
  if (typeof id !== "string" || !/^[0-9a-f]{24}$/.test(id)) throw new Error("No such piece.");
  const file = path.join(movesDir(), id);
  if (!fs.existsSync(file)) throw new Error("That piece of the move is gone. Try again.");
  return file;
}

/** Whether a folder is missing, or there and empty. */
function free(dir: string): boolean {
  try {
    return fs.readdirSync(dir).length === 0;
  } catch (err) {
    if (isMissing(err)) return true;
    throw err;
  }
}

/**
 * Where a project from another computer goes on this one: the same path
 * — under this home folder, when it was under that one's — if nothing is
 * there; beside it, named for where it came from, if something is.
 */
export function landingPath(
  meta: Pick<MoveMeta, "home" | "source"> & { project: Pick<Project, "path"> },
  home = os.homedir(),
  isFree: (dir: string) => boolean = free,
): string {
  const from = path.resolve(meta.project.path);
  const theirs = path.resolve(meta.home);
  const wanted =
    from === theirs || from.startsWith(theirs + path.sep)
      ? path.join(home, path.relative(theirs, from))
      : from;
  if (isFree(wanted)) return wanted;
  const source = meta.source.replace(/[/\\:\0]/g, "-").trim() || "another computer";
  for (let n = 1; n < 100; n++) {
    const beside = `${wanted} (from ${source}${n > 1 ? ` ${n}` : ""})`;
    if (isFree(beside)) return beside;
  }
  throw new Error(`There's no free folder for ${path.basename(wanted)} here.`);
}

/** Unpack a tar into `dir`, which must not exist yet. */
function unpack(archive: string, dir: string): Promise<void> {
  const parent = path.dirname(dir);
  fs.mkdirSync(parent, { recursive: true });
  // unpacked beside it first and moved into place in one step: a move
  // that fails half way leaves nothing where the project should be
  const staging = fs.mkdtempSync(path.join(parent, `.${path.basename(dir)}.moving-`));
  return new Promise((resolve, reject) => {
    const tar = spawn("tar", ["-xzf", archive, "-C", staging], { stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    tar.stderr.on("data", (chunk: Buffer) => {
      said = (said + chunk.toString("utf8")).slice(-2000);
    });
    tar.on("error", reject);
    tar.on("close", (code) => {
      try {
        if (code !== 0) throw new Error(said.trim() || `tar exited ${code}`);
        // made private as a temporary folder; a project's is the usual kind
        fs.chmodSync(staging, 0o755);
        if (fs.existsSync(dir)) fs.rmdirSync(dir);
        fs.renameSync(staging, dir);
        resolve();
      } catch (err) {
        fs.rmSync(staging, { recursive: true, force: true });
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}

/** A config-relative path a move may write: under the folders projectFiles
 *  and exportMeta read from, and nowhere else. */
export function writable(rel: string): boolean {
  const normal = path.normalize(rel);
  if (path.isAbsolute(normal) || normal.startsWith("..")) return false;
  const top = normal.split(path.sep)[0];
  return [
    "sessions",
    "history",
    "turns",
    "tracker",
    "memory",
    "charters",
    "components",
    "library",
    "uploads",
  ].includes(top ?? "");
}

/** Open a project from another computer here: its folder unpacked, ruri's
 *  files of it written, the project added under the ids it had. */
export async function importMove(
  ctx: ServerContext,
  metaFile: string,
  codeFile: string,
): Promise<{ project: Project; path: string }> {
  const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as MoveMeta;
  const project = meta.project;
  if (!project?.id || !Array.isArray(project.sessions)) throw new Error("That isn't a project.");
  if (ctx.store.get(project.id)) throw new Error(`${project.name} is already on ${computerName()}.`);
  const taken = new Set(ctx.store.sessionIds());
  if (project.sessions.some((s) => taken.has(s.id)))
    throw new Error(`${project.name}'s chats are already here.`);
  const dir = landingPath(meta);
  await unpack(codeFile, dir);
  for (const [rel, base64] of Object.entries(meta.files ?? {})) {
    if (!writable(rel)) {
      warn("move", new Error(`not written: ${rel}`), "importMove");
      continue;
    }
    const file = configPath(rel);
    // an upload is named for its id: one already here is the same one
    if (rel.startsWith(`uploads${path.sep}`) && fs.existsSync(file)) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(base64, "base64"));
  }
  const moved = ctx.store.adopt(project, dir);
  // the harness sessions it ran on stay on the other computer: each chat's
  // next prompt starts a fresh one here, briefed on the conversation
  for (const session of moved.sessions) {
    for (const harness of ctx.archive.harnessesOf(session.id)) ctx.archive.dropHarness(session.id, harness);
    ctx.archive.append(session.id, {
      kind: "info",
      id: randomBytes(16).toString("hex"),
      text: `moved here from ${meta.source}; the next prompt starts a fresh session, briefed on the conversation`,
      ts: Date.now(),
    });
  }
  // the memory's log read, and briefs.json brought into line with it
  ctx.memory.state(moved.id);
  ctx.clients.broadcast({ type: "projects", projects: ctx.store.list() });
  ctx.clients.broadcast({ type: "sidebar", sidebar: ctx.store.sidebar() });
  return { project: moved, path: dir };
}

/**
 * A moved project's folder, out of the way: into the Trash, named as it
 * was (with the time, when the Trash has one of that name already). The
 * Trash is the Finder's on macOS and the freedesktop one on Linux; a
 * folder on another disk than the Trash, or a system with neither, keeps
 * its folder where it is. Says where it went, or undefined.
 */
export function stepAside(dir: string, home = os.homedir(), platform = process.platform): string | undefined {
  const name = path.basename(dir);
  const trash =
    platform === "darwin"
      ? path.join(home, ".Trash")
      : platform === "linux"
        ? path.join(process.env["XDG_DATA_HOME"] || path.join(home, ".local", "share"), "Trash")
        : undefined;
  if (!trash) return undefined;
  const files = platform === "linux" ? path.join(trash, "files") : trash;
  try {
    fs.mkdirSync(files, { recursive: true });
    let landed = path.join(files, name);
    if (fs.existsSync(landed)) {
      const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, ".");
      landed = path.join(files, `${name} ${stamp}`);
    }
    if (platform === "linux") {
      const info = path.join(trash, "info");
      fs.mkdirSync(info, { recursive: true });
      fs.writeFileSync(
        path.join(info, `${path.basename(landed)}.trashinfo`),
        `[Trash Info]\nPath=${encodeURI(dir)}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`,
      );
    }
    fs.renameSync(dir, landed);
    return landed;
  } catch (err) {
    warn("move", err, "stepAside");
    return undefined;
  }
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function fail(res: http.ServerResponse, status: number, error: string): void {
  json(res, status, { ok: false, error });
}

function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as unknown;
        resolve(body && typeof body === "object" ? (body as Record<string, unknown>) : {});
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    req.on("error", reject);
  });
}

/** Whether a request is one of a move's. */
export function isMovePath(pathname: string): boolean {
  return pathname.startsWith("/move/");
}

/** Serve one of a move's requests; the caller has checked the key. */
export function serveMove(ctx: ServerContext, req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = new URL(req.url ?? "/", "http://localhost");
  const route = `${req.method ?? "GET"} ${url.pathname}`;
  const projectId = url.searchParams.get("project") ?? "";
  try {
    switch (route) {
      case "GET /move/meta":
        json(res, 200, { ok: true, meta: exportMeta(ctx, projectId) });
        return;
      case "GET /move/code":
        sendCode(ctx, projectId, res);
        return;
      case "POST /move/receive":
        receive(req, res);
        return;
      case "POST /move/import":
        void readJson(req)
          .then(async (body) => {
            const metaFile = piece(body["meta"]);
            const codeFile = piece(body["code"]);
            try {
              const { project, path: dir } = await importMove(ctx, metaFile, codeFile);
              json(res, 200, { ok: true, project: project.id, name: project.name, path: dir });
            } finally {
              fs.rmSync(metaFile, { force: true });
              fs.rmSync(codeFile, { force: true });
            }
          })
          .catch((err: unknown) => fail(res, 400, errorMessage(err)));
        return;
      case "POST /move/done":
        void readJson(req)
          .then((body) => {
            const id = typeof body["project"] === "string" ? body["project"] : "";
            const project = ctx.store.get(id);
            if (!project) throw new Error("No such project.");
            closeProjectById(ctx, id);
            json(res, 200, { ok: true, trashed: stepAside(project.path) ?? null });
          })
          .catch((err: unknown) => fail(res, 400, errorMessage(err)));
        return;
      default:
        res.writeHead(404);
        res.end();
    }
  } catch (err) {
    fail(res, 400, errorMessage(err));
  }
}
