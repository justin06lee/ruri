import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import type { TranscriptEvent } from "../shared/protocol.js";
import { ReadableImages } from "./readable.js";

/**
 * A picture a reply or a tool showed outlives the file: agents put their
 * screenshots and GIFs in scratch folders they clear, and the transcript
 * still points there. ruri keeps a copy and serves it once the file is gone.
 */
let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-readable-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function get(images: ReadableImages, p: string): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => images.serveReadFile(req, res));
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      http
        .get(`http://127.0.0.1:${port}/readfile?p=${encodeURIComponent(p)}`, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) });
          });
        })
        .on("error", reject);
    });
  });
}

const reply = (text: string) => ({ kind: "assistant", id: "r", text, ts: 1 }) as TranscriptEvent;

describe("pictures that outlive their files", () => {
  test("a picture a reply drew is still served after its scratch folder is cleared", async () => {
    const scratch = path.join(dir, "season-cap");
    fs.mkdirSync(scratch);
    const gif = path.join(scratch, "spring.gif");
    fs.writeFileSync(gif, "GIF89a spring");
    const images = new ReadableImages(() => dir, path.join(dir, "kept"));
    images.allowReadImages("chat", [reply(`Spring\n\n![spring](${gif})`)]);
    await images.keep(gif);
    fs.rmSync(scratch, { recursive: true });
    const res = await get(images, gif);
    expect(res.status).toBe(200);
    expect(res.body.toString()).toBe("GIF89a spring");
  });

  test("the file itself while it is there, and the copy follows it when it changes", async () => {
    const png = path.join(dir, "shot.png");
    fs.writeFileSync(png, "first");
    const images = new ReadableImages(() => dir, path.join(dir, "kept"));
    images.allowReadImages("chat", [reply(`![shot](${png})`)]);
    await images.keep(png);
    fs.writeFileSync(png, "second, longer");
    expect((await get(images, png)).body.toString()).toBe("second, longer");
    await images.keep(png);
    fs.rmSync(png);
    expect((await get(images, png)).body.toString()).toBe("second, longer");
  });

  test("a picture a tool read is kept too, and nothing that isn't a picture", async () => {
    const png = path.join(dir, "read.png");
    const txt = path.join(dir, "notes.txt");
    fs.writeFileSync(png, "png");
    fs.writeFileSync(txt, "words");
    const images = new ReadableImages(() => dir, path.join(dir, "kept"));
    const tool = {
      kind: "tool",
      id: "t",
      name: "Read",
      summary: "",
      ts: 1,
      image: { url: `/readfile?p=${encodeURIComponent(png)}`, name: "read.png" },
    } as TranscriptEvent;
    images.allowReadImages("chat", [tool]);
    await images.keep(png);
    await images.keep(txt);
    expect(fs.existsSync(images.keptCopy(png))).toBe(true);
    expect(fs.existsSync(images.keptCopy(txt))).toBe(false);
    fs.rmSync(png);
    expect((await get(images, png)).status).toBe(200);
  });

  test("still nothing no transcript named, kept or not", async () => {
    const images = new ReadableImages(() => dir, path.join(dir, "kept"));
    expect((await get(images, path.join(dir, "secret.png"))).status).toBe(403);
  });
});

describe("room for the copies", () => {
  const shot = (name: string, size: number) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, Buffer.alloc(size, name));
    return file;
  };

  test("past the budget the oldest go, and nothing in the folder that isn't ruri's", async () => {
    const kept = path.join(dir, "kept");
    // a folder of the user's own, older than everything: deleting it threw,
    // and the copies then grew without end
    const theirs = path.join(kept, "walkthroughs");
    fs.mkdirSync(theirs, { recursive: true });
    fs.writeFileSync(path.join(theirs, "a.png"), "mine");
    fs.writeFileSync(path.join(kept, "notes.png"), "also mine");
    fs.utimesSync(theirs, 1, 1);
    const images = new ReadableImages(() => dir, kept, 10_000);
    const files = Array.from({ length: 20 }, (_, i) => shot(`s${i}.png`, 1_000));
    for (const [i, file] of files.entries()) {
      await images.keep(file);
      await images.settled();
      if (fs.existsSync(images.keptCopy(file))) fs.utimesSync(images.keptCopy(file), 100 + i, 100 + i);
    }
    const left = files.filter((file) => fs.existsSync(images.keptCopy(file)));
    expect(left.length).toBeGreaterThan(7);
    expect(left.length).toBeLessThanOrEqual(10);
    expect(left).toEqual(files.slice(-left.length));
    expect(fs.existsSync(path.join(theirs, "a.png"))).toBe(true);
    expect(fs.existsSync(path.join(kept, "notes.png"))).toBe(true);
  });

  test("a chat of thousands of pictures reads the folder once, a few files at a time", async () => {
    const kept = path.join(dir, "kept");
    const files = Array.from({ length: 400 }, (_, i) => shot(`p${i}.png`, 10));
    const { readdir, stat } = fs.promises;
    let reads = 0;
    let going = 0;
    let most = 0;
    fs.promises.readdir = ((...args: Parameters<typeof readdir>) => {
      reads += 1;
      return readdir(...args);
    }) as typeof readdir;
    fs.promises.stat = (async (...args: Parameters<typeof stat>) => {
      most = Math.max(most, (going += 1));
      try {
        return await stat(...args);
      } finally {
        going -= 1;
      }
    }) as typeof stat;
    try {
      const images = new ReadableImages(() => dir, kept);
      await Promise.all(files.map((file) => images.keep(file)));
      await images.settled();
      expect(files.every((file) => fs.existsSync(images.keptCopy(file)))).toBe(true);
    } finally {
      fs.promises.readdir = readdir;
      fs.promises.stat = stat;
    }
    expect(reads).toBeLessThanOrEqual(2);
    expect(most).toBeLessThanOrEqual(16);
  });
});
