import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { configPath } from "./configDir.js";
import { drawable, isHeic, jpegOf } from "./heic.js";
import { mimeOf, UPLOAD_EXT, UPLOAD_MIME } from "./mime.js";
import { MODEL_IMAGE_TYPES, type Attachment, type AttachmentUpload } from "../shared/protocol.js";
import { isMissing, warn } from "./log.js";

/**
 * Prompt attachments: incoming base64 files (images, videos, pdfs, text,
 * anything) are persisted under ~/.config/ruri/uploads and served back over
 * /uploads/<file>, so transcript events carry small URLs instead of
 * megabytes of base64.
 */

export function uploadsDir(): string {
  return configPath("uploads");
}

/**
 * Where an upload lands on disk (pure — storeUpload does the writing).
 *
 * The id keeps it unique; the file's own name rides along so the path the
 * model is handed says what it is opening. Anything awkward in the name is
 * flattened to a dash, and it is trimmed, because this ends up in a prompt.
 */
function uploadPath(upload: AttachmentUpload): string {
  // arbitrary files keep their own extension (browsers often report no or
  // bogus MIME types for source files), sanitized down to alphanumerics
  const nameExt = path
    .extname(upload.name)
    .slice(1)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const ext = UPLOAD_EXT[upload.mediaType] ?? (nameExt || "bin");
  const stem = path
    .basename(upload.name, path.extname(upload.name))
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return path.join(uploadsDir(), `${upload.id}${stem ? `-${stem}` : ""}.${ext}`);
}

/** Absolute on-disk path of a stored upload, from its /uploads/<file> URL. */
export function storedFilePath(url: string): string {
  return path.join(uploadsDir(), path.basename(url));
}

/** Persist one upload; returns its serving URL and absolute file path. A
 *  HEIC is kept as the JPEG of it (server/heic.ts): the window can draw
 *  that, and the model can be shown it. */
export function storeUpload(given: AttachmentUpload): { url: string; filePath: string } {
  const upload = drawable(given);
  fs.mkdirSync(uploadsDir(), { recursive: true });
  const filePath = uploadPath(upload);
  fs.writeFileSync(filePath, Buffer.from(upload.data, "base64"));
  return { url: `/uploads/${path.basename(filePath)}`, filePath };
}

/** Persist every upload; returns the archived attachment list (small URLs). */
export function storeAttachments(uploads: AttachmentUpload[]): Attachment[] {
  return uploads.map((given) => {
    // the archive names what was kept: a HEIC's JPEG, not the HEIC
    const upload = drawable(given);
    const { url } = storeUpload(upload);
    const { data: _data, picture: _picture, regions, ...meta } = upload;
    // the crops were for the model; the boxes they were cut from stay with
    // the attachment, so a rewound prompt comes back with them drawn
    const boxes = (regions ?? []).flatMap((r) => (r.rect ? [{ ...r.rect, n: r.n }] : []));
    return { ...meta, url, ...(boxes.length ? { regions: boxes } : {}) };
  });
}

/**
 * The two forms of a prompt: the one the model reads and the one the user
 * wrote.
 *
 * Images (and the region crops cut from them) travel as pictures, so their
 * [image #1] marker is a reference to something the model can see and both
 * forms keep it. A video or any other file travels as a path — the model
 * only ever gets to open it — so in the model's copy the marker IS that
 * path, sitting in the sentence where it was written rather than as a
 * footnote under it. The user's copy keeps the marker, with the attachment
 * shown beneath the prompt as always. (Call storeAttachments first so the
 * paths exist.)
 */
export function modelPayload(
  text: string,
  uploads: AttachmentUpload[],
): { text: string; images: Array<{ data: string; mediaType?: string }> } {
  const images: Array<{ data: string; mediaType?: string }> = [];
  let outText = text;
  for (const given of uploads) {
    // a HEIC goes as the JPEG storeUpload kept of it
    const upload = drawable(given);
    // An SVG, a BMP, … is a picture to the user and not one the model will
    // take: sent as it is, the whole image fails to load on its side. It is
    // shown the composer's PNG of it instead, and handed the original too —
    // an SVG's source is often the very thing being asked about. With no
    // PNG (a type the composer could not draw either), it goes as a file.
    const takes = MODEL_IMAGE_TYPES.includes(upload.mediaType);
    if (upload.kind === "image" && (takes || upload.picture)) {
      images.push(
        takes
          ? { data: upload.data, mediaType: upload.mediaType }
          : { data: upload.picture!, mediaType: "image/png" },
      );
      // a region rides as its own image with its number drawn on it, so the
      // [region #n] the user wrote needs no explaining in their own prompt
      for (const region of upload.regions ?? []) {
        images.push({ data: region.data, mediaType: region.mediaType });
      }
      if (!takes) {
        outText += `\n[image #${upload.n}: ${upload.name}] is shown to you drawn as a PNG; the original is saved at ${uploadPath(upload)} — read it with tools if needed.`;
      }
      continue;
    }
    const marker = `[${upload.kind} #${upload.n}]`;
    const filePath = uploadPath(upload);
    if (outText.includes(marker)) {
      outText = outText.replaceAll(marker, filePath);
    } else {
      // the marker was edited away (or never typed): the file still has to
      // be findable, so it goes at the end the way it always did
      const verb = upload.kind === "video" ? "inspect" : "read";
      outText += `\n[${upload.kind} #${upload.n}: ${upload.name}] saved at ${filePath} — ${verb} it with tools if needed.`;
    }
  }
  return { text: outText, images };
}

/** Store + payload in one go — the plain non-split send path. The user's own
 *  wording comes back untouched as `display`, for the transcript. */
export function processAttachments(
  text: string,
  uploads: AttachmentUpload[],
): {
  text: string;
  display: string;
  images: Array<{ data: string; mediaType?: string }>;
  attachments: Attachment[];
} {
  const attachments = storeAttachments(uploads);
  return { ...modelPayload(text, uploads), display: text, attachments };
}

const CORS: Record<string, string> = { "access-control-allow-origin": "*" };

/**
 * GET /uploads/<file> — attachment payloads for transcript previews.
 *
 * `network`: asked for by a window on another device (server/sharing.ts),
 * which keeps it. A file here never changes under its name — the name is
 * the attachment's id, and a picture drawn on goes back under a new one —
 * so the window may keep it for good rather than fetch every picture in a
 * chat again each time the chat is drawn. This computer's own window is
 * left to read it off the disk as before: kept, it would only crowd the
 * page's own bundle out of the small cache that window has.
 */
export function serveUpload(req: http.IncomingMessage, res: http.ServerResponse, network = false): void {
  const name = (req.url ?? "").replace("/uploads/", "").split("?")[0] ?? "";
  const asked = path.join(uploadsDir(), path.basename(name));
  const send = (filePath: string): void => {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) throw new Error("not a file");
      res.writeHead(200, {
        ...CORS,
        "content-type": mimeOf(filePath, UPLOAD_MIME),
        "content-length": stat.size,
        ...(network ? { "cache-control": "private, max-age=31536000, immutable" } : {}),
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      if (!isMissing(err)) warn("uploads", err, "serveUpload");
      res.writeHead(404, CORS);
      res.end();
    }
  };
  // a HEIC kept before ruri converted them on the way in (or one nothing
  // could convert then) goes out as its JPEG: no window draws the original
  if (isHeic(asked)) void jpegOf(asked).then((jpeg) => send(jpeg ?? asked));
  else send(asked);
}

/** An upload younger than this is left alone whatever refers to it: it may
 *  be sitting in a composer that has not sent yet. */
const SWEEP_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Remove the uploads nothing refers to any more.
 *
 * A file lands here for every attachment ever sent, and it stayed for good
 * — a rewound prompt's pictures, a closed session's, a draft's that was
 * cleared — long after the last mention of it was gone. This reads every
 * text file under the config directory that could hold a mention (the
 * archives, drafts, notes, turn files, component and idea indexes) for
 * `uploads/<name>` and removes the rest, a day after they were written.
 * Returns how many went.
 */
export function sweepUploads(): number {
  const dir = uploadsDir();
  const root = path.dirname(dir);
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (!isMissing(err)) warn("uploads", err, "sweepUploads");
    return 0;
  }
  if (names.length === 0) return 0;

  const referenced = new Set<string>();
  const mention = /uploads\/([A-Za-z0-9._-]+)/g;
  // what holds pictures of its own rather than mentions of these
  const skip = new Set(["uploads", "bridge", "checkpoints"]);
  const walk = (at: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(at, { withFileTypes: true });
    } catch (err) {
      if (!isMissing(err)) warn("uploads", err, "walk");
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) {
        if (at !== root || !skip.has(entry.name)) walk(full);
        continue;
      }
      if (!entry.isFile() || !/\.(json|jsonl|md|txt)$/i.test(entry.name)) continue;
      let text: string;
      try {
        text = fs.readFileSync(full, "utf8");
      } catch (err) {
        if (!isMissing(err)) warn("uploads", err, "walk");
        continue;
      }
      for (const match of text.matchAll(mention)) referenced.add(match[1]!);
    }
  };
  walk(root);

  const cutoff = Date.now() - SWEEP_GRACE_MS;
  let removed = 0;
  for (const name of names) {
    if (name.startsWith(".") || referenced.has(name)) continue;
    const file = path.join(dir, name);
    try {
      if (fs.statSync(file).mtimeMs > cutoff) continue;
      fs.rmSync(file, { force: true });
      removed += 1;
    } catch (err) {
      if (!isMissing(err)) warn("uploads", err, "walk");
      // gone already, or not ours to remove
    }
  }
  return removed;
}
