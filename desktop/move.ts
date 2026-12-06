/**
 * A project moved from one computer to another, run from this shell
 * (server/moveProject.ts does each side's half). Either side may be this
 * computer, asked with the window's token at 127.0.0.1, or a paired one,
 * asked at its sharing door: TLS whose certificate must be the one pinned
 * at pairing, checked before this device's key is sent.
 *
 * The code goes as a stream from one to the other, never whole in memory
 * here; the rest (its chats, its memory) is a JSON file of a few MB at most.
 */
import * as http from "node:http";
import type { Readable } from "node:stream";
import { pinnedSocket } from "./forwards.js";
import type { Host } from "./remote.js";

/** One of the two computers in a move. */
export interface Side {
  /** As a person would say it. */
  name: string;
  request(method: string, path: string, body?: Buffer | Readable): Promise<http.IncomingMessage>;
}

/** How long a piece may take: the code of a big project is a while. */
const SLOW_MS = 30 * 60 * 1000;

function send(
  options: http.RequestOptions,
  body: Buffer | Readable | undefined,
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = http.request({ ...options, timeout: SLOW_MS }, resolve);
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("it stopped answering")));
    if (!body) req.end();
    else if (Buffer.isBuffer(body)) req.end(body);
    else {
      body.on("error", (err) => req.destroy(err));
      body.pipe(req);
    }
  });
}

/** This computer, through its server's own port. */
export function localSide(name: string, port: number, token: string): Side {
  return {
    name,
    request: (method, path, body) =>
      send(
        {
          host: "127.0.0.1",
          port,
          method,
          path,
          headers: { "x-ruri-token": token, ...(body ? { "transfer-encoding": "chunked" } : {}) },
        },
        body,
      ),
  };
}

/** A paired computer, at the address it answered on. */
export function remoteSide(host: Host, address: string): Side {
  return {
    name: host.name,
    request: async (method, path, body) => {
      const sock = await pinnedSocket(host, address);
      return send(
        {
          createConnection: () => sock,
          host: address,
          port: host.port,
          method,
          path,
          // no agent: an agent of any kind makes its own connection and
          // never asks this one
          headers: { "x-ruri-token": host.key, ...(body ? { "transfer-encoding": "chunked" } : {}) },
        },
        body,
      );
    },
  };
}

async function text(res: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of res) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** A JSON answer, or what went wrong as an Error. */
async function answer<T>(res: http.IncomingMessage, side: Side): Promise<T> {
  const body = await text(res);
  let parsed: { ok?: boolean; error?: string } & Record<string, unknown> = {};
  try {
    parsed = JSON.parse(body) as typeof parsed;
  } catch {
    // not JSON: said below by its status
  }
  if (res.statusCode !== 200 || parsed.ok === false) {
    if (res.statusCode === 401) throw new Error(`${side.name} didn't let this device in.`);
    if (res.statusCode === 404)
      throw new Error(`${side.name}'s ruri is too old to move projects. Update it first.`);
    throw new Error(parsed.error ?? `${side.name} answered ${res.statusCode}.`);
  }
  return parsed as T;
}

/** Hand a piece to the computer the project is going to; its id there. */
async function deliver(to: Side, body: Buffer | Readable): Promise<string> {
  const { id } = await answer<{ id: string }>(await to.request("POST", "/move/receive", body), to);
  return id;
}

/**
 * Move a project from one computer to the other: everything ruri keeps of
 * it, then its folder, then opened over there, then closed here. Says each
 * step as it starts. Resolves to what it is called and where it landed.
 */
export async function moveProject(
  from: Side,
  to: Side,
  projectId: string,
  step: (line: string) => void,
): Promise<{ name: string; path: string }> {
  const q = `?project=${encodeURIComponent(projectId)}`;
  step(`Reading the project on ${from.name}`);
  const { meta } = await answer<{ meta: { project: { name: string } } }>(
    await from.request("GET", `/move/meta${q}`),
    from,
  );
  const name = meta.project.name;
  step(`Sending ${name}'s chats to ${to.name}`);
  const metaId = await deliver(to, Buffer.from(JSON.stringify(meta)));
  step(`Sending ${name}'s code to ${to.name}`);
  const code = await from.request("GET", `/move/code${q}`);
  if (code.statusCode !== 200) await answer(code, from);
  const codeId = await deliver(to, code);
  step(`Opening ${name} on ${to.name}`);
  const done = await answer<{ path: string }>(
    await to.request("POST", "/move/import", Buffer.from(JSON.stringify({ meta: metaId, code: codeId }))),
    to,
  );
  step(`Closing ${name} on ${from.name}`);
  await answer(
    await from.request("POST", "/move/done", Buffer.from(JSON.stringify({ project: projectId }))),
    from,
  );
  return { name, path: done.path };
}
