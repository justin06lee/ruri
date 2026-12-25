import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import type { TranscriptEvent } from "../shared/protocol.js";
import { isHeic, jpegOf } from "./heic.js";
import { isMissing, warn } from "./log.js";
import { configPath } from "./configDir.js";
import { IMAGE_EXTS, IMAGE_MIME, mimeOf } from "./mime.js";

/** How many of each are kept. Both grew for the life of the process — every
 *  image every session ever read — so past this the oldest entry goes. A
 *  picture that old is off every screen; if a transcript asks again, its
 *  events are re-registered on the way out (allowArchived). */
const READABLE_MAX = 5_000;

/** How much disk ruri's copies of pictures may take, and how big one may
 *  be. Past it, the copies looked at least lately go. By size and not by
 *  count: one long chat can show more pictures than any count worth
 *  setting, and a chat past the count had its copies thrown away and made
 *  again every time it was opened. */
const KEPT_BUDGET = 2 * 1024 * 1024 * 1024;
const KEPT_MAX_BYTES = 50 * 1024 * 1024;
/** What room is made down to, as a share of the budget: once in a while,
 *  not on every picture. */
const KEPT_TRIM_TO = 0.9;
/** How many pictures are looked at or copied at once. A chat is registered
 *  whole when it opens, thousands of pictures in the long ones; all at
 *  once, they were this process's whole heap. */
const KEEP_AT_ONCE = 8;
/** A copy ruri made, by its name (keptCopy). Anything else in the folder
 *  is somebody else's, and is neither counted nor deleted. */
const KEPT_NAME = /^[0-9a-f]{24}\.[a-z0-9]+$/;

/** Runs `job` over `items`, a few at a time. */
async function fewAtOnce<T>(items: T[], job: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await job(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(KEEP_AT_ONCE, items.length) }, worker));
}

const MD_IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g;

/**
 * The local images a transcript may ask the HTTP server for. The agent can
 * read anything, but the server hands back nothing that a recorded event
 * did not already name — GET /readfile?p=… serves only what is registered
 * here.
 */
export class ReadableImages {
  /** Images a Read tool event pointed at, and so the only local paths the
   *  transcript may ask for. */
  private readonly readable = new Set<string>();
  /**
   * A picture a reply pointed at, by the path it wrote (which is what the
   * page asks for — see markdown.tsx) → the file that is. A relative path
   * is the project's; "~" is home. The last reply to write a given path
   * wins.
   */
  private readonly pictured = new Map<string, string>();

  /** Copies being made, so one picture is copied once at a time. */
  private readonly keeping = new Map<string, Promise<void>>();
  /** Copies waiting their turn, and how many are being made. */
  private readonly waiting: Array<() => void> = [];
  private copying = 0;
  /** What the copies take on disk, once counted; and the counting. */
  private keptBytes: number | undefined;
  private making: Promise<void> | undefined;

  /**
   * @param base Where a channel's relative paths start from.
   * @param keptDir Where ruri keeps its copies of the pictures transcripts
   *   show: an agent's screenshots and GIFs are mostly in /tmp scratch
   *   folders it clears, or macOS does, and a reply that pointed at one
   *   then drew a broken picture. Fixed when made, as every store's is.
   */
  constructor(
    private readonly base: (channelId: string) => string | undefined,
    private readonly keptDir = configPath("pictures"),
    private readonly budget = KEPT_BUDGET,
  ) {}

  /** Register a whole snapshot's worth of transcripts, then hand them back. */
  allowArchived(transcripts: Record<string, TranscriptEvent[]>): Record<string, TranscriptEvent[]> {
    for (const [channelId, events] of Object.entries(transcripts)) {
      this.allowReadImages(channelId, events);
    }
    return transcripts;
  }

  /** Register any image paths carried by these events (fresh or archived):
   *  what a Read showed, and what a reply drew by path in its markdown. */
  allowReadImages(channelId: string, events: TranscriptEvent[]): void {
    const base = this.base(channelId);
    for (const event of events) {
      if (event.kind === "tool" && event.image) {
        const p = new URL(event.image.url, "http://localhost").searchParams.get("p");
        if (p) this.remember(p);
        continue;
      }
      if (event.kind !== "assistant") continue;
      for (const match of event.text.matchAll(MD_IMAGE)) {
        const raw = match[1]!;
        if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("/readfile?")) continue;
        const expanded = raw.startsWith("~/") ? path.join(os.homedir(), raw.slice(2)) : raw;
        const abs = path.isAbsolute(expanded) ? expanded : base ? path.resolve(base, expanded) : undefined;
        if (!abs) continue;
        this.remember(abs);
        this.rememberPicture(raw, abs);
      }
    }
  }

  /** Where ruri's copy of a picture is (or would be). */
  keptCopy(file: string): string {
    const name = createHash("sha256").update(file).digest("hex").slice(0, 24);
    return path.join(this.keptDir, `${name}${path.extname(file).toLowerCase()}`);
  }

  /**
   * A copy of a picture a transcript shows, made while the picture is
   * there to copy, and made again when it has changed since; served once
   * the picture itself is gone (serveReadFile). In the background: the
   * transcript is not held up for it.
   */
  keep(file: string): Promise<void> {
    if (!IMAGE_EXTS.has(path.extname(file).toLowerCase())) return Promise.resolve();
    const going = this.keeping.get(file);
    if (going) return going;
    const copy = this.keptCopy(file);
    const made = this.turn(async () => {
      const source = await fs.promises.stat(file).catch(() => undefined);
      if (!source?.isFile() || source.size > KEPT_MAX_BYTES) return;
      const kept = await fs.promises.stat(copy).catch(() => undefined);
      if (kept && kept.mtimeMs >= source.mtimeMs && kept.size === source.size) {
        // looked at again: kept the longest of the copies when room is made
        const now = new Date();
        await fs.promises.utimes(copy, now, now).catch(() => undefined);
        return;
      }
      await fs.promises.mkdir(this.keptDir, { recursive: true });
      // copied beside and moved in, so a copy is never seen half written
      const part = `${copy}.${process.pid}.part`;
      await fs.promises.copyFile(file, part);
      await fs.promises.rename(part, copy);
      if (this.keptBytes !== undefined) this.keptBytes += source.size - (kept?.size ?? 0);
      this.makeRoom();
    })
      .catch((err: unknown) => warn("server", err, "keeping a picture"))
      .finally(() => this.keeping.delete(file));
    this.keeping.set(file, made);
    return made;
  }

  /** `job`, once there is room for it among the few going at a time. */
  private async turn(job: () => Promise<void>): Promise<void> {
    if (this.copying >= KEEP_AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    else this.copying += 1;
    try {
      await job();
    } finally {
      // its place goes straight to the next one waiting
      const next = this.waiting.shift();
      if (next) next();
      else this.copying -= 1;
    }
  }

  /** Past the budget, the copies looked at least lately go. One pass at a
   *  time, however many pictures ask for it: each reads the whole folder. */
  private makeRoom(): void {
    if (this.making || (this.keptBytes !== undefined && this.keptBytes <= this.budget)) return;
    this.making = this.trim()
      .catch((err: unknown) => warn("server", err, "making room for pictures"))
      .finally(() => (this.making = undefined));
  }

  /** Resolves once no room is being made — for the tests. */
  async settled(): Promise<void> {
    await this.making;
  }

  private async trim(): Promise<void> {
    const names = (await fs.promises.readdir(this.keptDir)).filter((name) => KEPT_NAME.test(name));
    const copies: Array<{ file: string; at: number; size: number }> = [];
    await fewAtOnce(names, async (name) => {
      const file = path.join(this.keptDir, name);
      const stat = await fs.promises.stat(file).catch(() => undefined);
      if (stat?.isFile()) copies.push({ file, at: stat.mtimeMs, size: stat.size });
    });
    let total = copies.reduce((sum, copy) => sum + copy.size, 0);
    if (total > this.budget) {
      copies.sort((a, b) => a.at - b.at);
      for (const { file, size } of copies) {
        if (total <= this.budget * KEPT_TRIM_TO) break;
        await fs.promises.rm(file, { force: true });
        total -= size;
      }
    }
    this.keptBytes = total;
  }

  /** Sets and Maps iterate in insertion order, so the first key is the oldest. */
  private remember(key: string): void {
    void this.keep(key);
    if (this.readable.has(key)) this.readable.delete(key);
    this.readable.add(key);
    if (this.readable.size > READABLE_MAX) this.readable.delete(this.readable.keys().next().value!);
  }

  private rememberPicture(raw: string, abs: string): void {
    if (this.pictured.has(raw)) this.pictured.delete(raw);
    this.pictured.set(raw, abs);
    if (this.pictured.size > READABLE_MAX) this.pictured.delete(this.pictured.keys().next().value!);
  }

  /** Serve one image a tool event read. Anything unregistered is a 403. */
  serveReadFile(req: http.IncomingMessage, res: http.ServerResponse): void {
    const asked = new URL(req.url ?? "/", "http://localhost").searchParams.get("p") ?? "";
    const filePath = this.readable.has(asked) ? asked : this.pictured.get(asked);
    if (!asked || !filePath) {
      res.writeHead(403);
      res.end();
      return;
    }
    const send = (file: string): void => {
      try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) throw new Error("not a file");
        res.writeHead(200, {
          "content-type": mimeOf(file, IMAGE_MIME),
          "content-length": stat.size,
          // the file can be overwritten in place between reads
          "cache-control": "no-cache",
        });
        fs.createReadStream(file).pipe(res);
      } catch (err) {
        if (!isMissing(err)) warn("server", err, "serveReadFile");
        res.writeHead(404);
        res.end();
      }
    };
    // gone since it was shown (a scratch folder cleared): ruri's copy
    const copy = this.keptCopy(filePath);
    const file = fs.existsSync(filePath) || !fs.existsSync(copy) ? filePath : copy;
    // a HEIC is drawn by no window: its JPEG goes in its place
    if (isHeic(file)) void jpegOf(file).then((jpeg) => send(jpeg ?? file));
    else send(file);
  }
}
