import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { accountKeychainService, claudeHome, codexHome, codexHomes, listAccounts } from "./accounts.js";
import { configPath } from "./configDir.js";
import { DEFAULT_ACCOUNTS, usageKey, type UsageGroup, type UsageLimits } from "../shared/protocol.js";
import { writeTextAtomic } from "./atomic.js";
import { errorCode, errorMessage, isMissing, warn } from "./log.js";
import { findCommand } from "./projectHooks.js";

/**
 * The usage gauges' account side: each harness's own limit windows, keyed by
 * provider id so the dragons flanking the composer read the account the
 * active session actually spends from.
 *
 * Claude's come from the same endpoint Claude Code's own /usage uses,
 * authenticated with the user's existing Claude Code sign-in — each
 * account's own (server/accounts.ts): the work one under "claude", as it
 * always was, and every other beside it (usageKey). Codex writes its
 * windows into every session rollout on disk, so each Codex account's come
 * from the rollouts under its own home — no second sign-in, no network. Everything here is best-effort: an
 * unreadable source just leaves that harness's gauges empty.
 */

/** The sign-in Claude Code keeps: the OAuth part ruri reads, beside fields
 *  of its own (subscription, tier, …) that are carried through untouched. */
interface OAuth {
  accessToken?: string;
  refreshToken?: string;
  /** Epoch ms. */
  expiresAt?: number;
  scopes?: string[];
}
type Credentials = { claudeAiOauth?: OAuth } & Record<string, unknown>;

/** Where a sign-in was read from, so a refreshed one goes back there. */
type Source = { kind: "keychain"; service: string } | { kind: "file"; file: string };

interface Stored {
  data: Credentials;
  source: Source;
}

/** `security`, with its args and (for -i) what it reads on stdin. */
export type SecurityRunner = (args: string[], input?: string) => Promise<{ ok: boolean; stdout: string }>;

const runSecurity: SecurityRunner = (args, input) =>
  new Promise((resolve) => {
    const child = execFile("security", args, (err, stdout) =>
      resolve({ ok: !err, stdout: err ? "" : stdout }),
    );
    if (input !== undefined) child.stdin?.end(input);
  });
let security: SecurityRunner = runSecurity;

/** Swap the keychain out (tests); null puts the real one back. */
export function setSecurityRunner(next: SecurityRunner | null): void {
  security = next ?? runSecurity;
}

function parseCredentials(raw: string): Credentials | null {
  try {
    const data = JSON.parse(raw) as unknown;
    return data && typeof data === "object" ? (data as Credentials) : null;
  } catch (err) {
    warn("usage", err, "parseCredentials");
    return null;
  }
}

/** An account's Claude Code sign-in: keychain on macOS (the freshest copy —
 *  the CLI refreshes it there), under the item Claude Code names for that
 *  config dir; its .credentials.json as the fallback. */
async function readCredentials(account: string): Promise<Stored | null> {
  if (process.platform === "darwin") {
    const service = accountKeychainService(account);
    const { ok, stdout } = await security(["find-generic-password", "-s", service, "-w"]);
    // no item is no sign-in, not a broken one
    const data = ok && stdout ? parseCredentials(stdout) : null;
    if (data?.claudeAiOauth?.accessToken) return { data, source: { kind: "keychain", service } };
  }
  const file = path.join(claudeHome(account), ".credentials.json");
  try {
    const data = parseCredentials(fs.readFileSync(file, "utf8"));
    return data?.claudeAiOauth?.accessToken ? { data, source: { kind: "file", file } } : null;
  } catch (err) {
    if (!isMissing(err)) warn("usage", err, "readCredentials");
    return null;
  }
}

/**
 * An access token lives eight hours, and only the CLI ever refreshed one —
 * so an account whose config dir the CLI had not run under since was read
 * with a dead token, which the usage endpoint answers with 429 rather than
 * 401: five minutes' back-off, the same dead token again, and that
 * account's gauge never lit. A token at (or within a minute of) its expiry
 * is refreshed here instead, the way Claude Code itself does it — its own
 * token endpoint and public client id (read off Claude Code 2.1.325) — and
 * written back where it was read from, so the CLI picks up the new pair.
 *
 * Refresh tokens rotate: spending one twice signs the account out. So a
 * refresh happens only for an expired token, one at a time per config dir
 * in this process, under the CLI's own refresh lock across processes, and
 * after reading the sign-in again under that lock — the CLI may just have
 * refreshed it. A refresh token the endpoint refuses is not tried again:
 * the account stays quiet until a new sign-in replaces it.
 */
const TOKEN_URL = "https://platform.claude.com/v1/oauth/token";
const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
export const EXPIRY_MARGIN_MS = 60_000;
/** The folder Claude Code's proper-lockfile holds while it refreshes: made
 *  with mkdir, touched every 5s, and taken over once 60s stale. */
const REFRESH_LOCK = ".oauth_refresh.lock";
const REFRESH_LOCK_STALE_MS = 60_000;

const refreshing = new Map<string, Promise<string | null>>();
/** Refresh tokens the endpoint refused — never sent again. */
const refused = new Set<string>();
/** Refresh tokens already complained about, so a failing one is one line. */
const warned = new Set<string>();

/** True when a token is spent, or about to be. No stamp is no expiry known. */
export function needsRefresh(oauth: OAuth | undefined, now: number = Date.now()): boolean {
  return typeof oauth?.expiresAt === "number" && now + EXPIRY_MARGIN_MS >= oauth.expiresAt;
}

/** Take the CLI's refresh lock for a config dir; null while someone else
 *  holds it. A dir that is not there has no CLI to share it with. */
function holdRefreshLock(home: string): (() => void) | null {
  const lock = path.join(home, REFRESH_LOCK);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.mkdirSync(lock);
      return () => fs.rmSync(lock, { recursive: true, force: true });
    } catch (err) {
      if (isMissing(err)) return () => {};
      if (errorCode(err) !== "EEXIST") {
        warn("usage", err, "holdRefreshLock");
        return null;
      }
    }
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs < REFRESH_LOCK_STALE_MS) return null;
      // a holder that died mid-refresh: take it over, as the CLI would
      fs.rmSync(lock, { recursive: true, force: true });
    } catch (err) {
      // released between the mkdir and the stat — try again
      if (!isMissing(err)) {
        warn("usage", err, "holdRefreshLock");
        return null;
      }
    }
  }
  return null;
}

/** The keychain item's own account attribute: -U matches on it, and a
 *  different one would make a second item the CLI never reads. */
async function keychainAccount(service: string): Promise<string | null> {
  const { ok, stdout } = await security(["find-generic-password", "-s", service]);
  return ok ? (/"acct"<blob>="([^"]*)"/.exec(stdout)?.[1] ?? null) : null;
}

/** Put a sign-in back where it came from. The keychain write goes through
 *  `security -i` with the JSON hex-encoded, as the CLI writes it — on
 *  stdin, so the tokens never sit in a process list. */
async function writeCredentials(stored: Stored, acct: string | null): Promise<boolean> {
  const json = JSON.stringify(stored.data);
  if (stored.source.kind === "file") {
    try {
      writeTextAtomic(stored.source.file, json, 0o600);
      return true;
    } catch (err) {
      warn("usage", err, "writeCredentials");
      return false;
    }
  }
  const quote = (s: string) => `"${s.replace(/["\\]/g, "\\$&")}"`;
  const hex = Buffer.from(json, "utf8").toString("hex");
  const line = `add-generic-password -U -a ${quote(acct ?? "")} -s ${quote(stored.source.service)} -X ${quote(hex)}\n`;
  return (await security(["-i"], line)).ok;
}

/** One refresh's failure: said once per refresh token, then quiet. */
function refreshFailed(account: string, refreshToken: string, why: string): null {
  if (!warned.has(refreshToken)) {
    warned.add(refreshToken);
    warn("usage", why, `refresh ${account}`);
  }
  return null;
}

/** Refresh an account's sign-in under the lock; its new access token, or
 *  null to leave the account unread this time. */
async function refreshAccessToken(account: string, home: string): Promise<string | null> {
  const release = holdRefreshLock(home);
  // the CLI is refreshing it right now; the next poll reads what it wrote
  if (!release) return null;
  try {
    const stored = await readCredentials(account);
    const oauth = stored?.data.claudeAiOauth;
    if (!stored || !oauth?.accessToken) return null;
    if (!needsRefresh(oauth)) return oauth.accessToken;
    const refreshToken = oauth.refreshToken;
    if (!refreshToken || refused.has(refreshToken)) return null;
    // where it goes back is settled before the old token is spent: a new
    // pair with nowhere to go would sign the CLI out
    const acct = stored.source.kind === "keychain" ? await keychainAccount(stored.source.service) : null;
    if (stored.source.kind === "keychain" && acct === null) {
      return refreshFailed(account, refreshToken, "the keychain item's account attribute is unreadable");
    }
    let res: Response;
    try {
      res = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: CLIENT_ID,
          ...(oauth.scopes?.length ? { scope: oauth.scopes.join(" ") } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      // the network, not the token: asked again after the back-off
      claudeQuietUntil.set(account, Date.now() + CLAUDE_BACKOFF_MS);
      return refreshFailed(account, refreshToken, errorMessage(err));
    }
    if (!res.ok) {
      // a 4xx is this refresh token refused for good; a 429 or 5xx is the
      // endpoint's trouble, tried again after the back-off
      if (res.status >= 400 && res.status < 500 && res.status !== 429) refused.add(refreshToken);
      else claudeQuietUntil.set(account, Date.now() + CLAUDE_BACKOFF_MS);
      return refreshFailed(account, refreshToken, `token endpoint answered ${res.status}`);
    }
    const body = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!body.access_token || typeof body.expires_in !== "number") {
      claudeQuietUntil.set(account, Date.now() + CLAUDE_BACKOFF_MS);
      return refreshFailed(account, refreshToken, "token endpoint answered without a token");
    }
    stored.data = {
      ...stored.data,
      claudeAiOauth: {
        ...oauth,
        accessToken: body.access_token,
        refreshToken: body.refresh_token ?? refreshToken,
        expiresAt: Date.now() + body.expires_in * 1000,
        ...(body.scope ? { scopes: body.scope.split(" ").filter(Boolean) } : {}),
      },
    };
    if (!(await writeCredentials(stored, acct))) {
      // the old refresh token may be spent now: the CLI will want a /login
      warn("usage", "the refreshed sign-in could not be written back", `refresh ${account}`);
    }
    return body.access_token;
  } catch (err) {
    warn("usage", err, `refresh ${account}`);
    return null;
  } finally {
    release();
  }
}

/** An account's Claude Code OAuth access token, refreshed first when it
 *  has expired; null when there is no sign-in or no live token to be had. */
async function accessToken(account: string): Promise<string | null> {
  const stored = await readCredentials(account);
  const oauth = stored?.data.claudeAiOauth;
  if (!oauth?.accessToken) return null;
  if (!needsRefresh(oauth)) return oauth.accessToken;
  // accounts sharing a folder share a sign-in, and so one refresh
  const home = claudeHome(account);
  let pending = refreshing.get(home);
  if (!pending) {
    pending = refreshAccessToken(account, home).finally(() => refreshing.delete(home));
    refreshing.set(home, pending);
  }
  return pending;
}

/** An ISO reset stamp as epoch ms; undefined for the ones reported null. */
function epoch(iso: string | null | undefined): number | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? undefined : ms;
}

/** The usage endpoint answers 429 to a client that asks too often — and a
 *  read that comes back empty used to be retried within seconds, which
 *  kept it answering 429 for hours: the gauges went blank, and the usage
 *  guard had no number. After a 429 it is left alone this long at least
 *  (longer when it says so), and never asked more often than CLAUDE_EVERY_MS.
 *  Each account is its own client to it, with its own back-off. */
export const CLAUDE_BACKOFF_MS = 5 * 60_000;
export const CLAUDE_EVERY_MS = 60_000;
const claudeQuietUntil = new Map<string, number>();
const claudeAskedAt = new Map<string, number>();

/** Forget the back-off (tests). */
export function resetUsageBackoff(): void {
  claudeQuietUntil.clear();
  claudeAskedAt.clear();
  refreshing.clear();
  refused.clear();
  warned.clear();
  agyQuietUntil = 0;
  agyAskedAt = 0;
}

/** Fetch an account's limit windows; null when unavailable — or not
 *  asked for now, while the endpoint wants to be left alone. */
async function fetchUsageLimits(account: string): Promise<UsageLimits | null> {
  const now = Date.now();
  if (
    now < (claudeQuietUntil.get(account) ?? 0) ||
    now - (claudeAskedAt.get(account) ?? 0) < CLAUDE_EVERY_MS
  ) {
    return null;
  }
  const token = await accessToken(account);
  if (!token) return null;
  claudeAskedAt.set(account, now);
  try {
    const res = await fetch("https://api.anthropic.com/api/oauth/usage", {
      headers: {
        authorization: `Bearer ${token}`,
        "anthropic-beta": "oauth-2025-04-20",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 429) {
      const after = Number(res.headers.get("retry-after"));
      claudeQuietUntil.set(
        account,
        Date.now() + Math.max(CLAUDE_BACKOFF_MS, Number.isFinite(after) ? after * 1000 : 0),
      );
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as {
      five_hour?: { utilization?: number | null; resets_at?: string | null } | null;
      seven_day?: { utilization?: number | null; resets_at?: string | null } | null;
      /** The modern shape: one entry per window, the scoped one self-naming. */
      limits?: Array<{
        kind?: string;
        percent?: number | null;
        resets_at?: string | null;
        scope?: { model?: { display_name?: string | null } | null } | null;
      }> | null;
    };
    const limits: UsageLimits = {};
    const resets: NonNullable<UsageLimits["resets"]> = {};
    // the legacy top-level fields first, so an endpoint that drops `limits`
    // still lights the gauges
    if (typeof data.five_hour?.utilization === "number") limits.fiveHour = data.five_hour.utilization;
    if (typeof data.seven_day?.utilization === "number") limits.weekly = data.seven_day.utilization;
    resets.fiveHour = epoch(data.five_hour?.resets_at);
    resets.weekly = epoch(data.seven_day?.resets_at);
    for (const entry of data.limits ?? []) {
      if (typeof entry.percent !== "number") continue;
      const at = epoch(entry.resets_at);
      if (entry.kind === "session") {
        limits.fiveHour = entry.percent;
        resets.fiveHour = at;
      } else if (entry.kind === "weekly_all") {
        limits.weekly = entry.percent;
        resets.weekly = at;
      } else if (entry.kind === "weekly_scoped") {
        const label = entry.scope?.model?.display_name;
        if (label) {
          limits.scoped = { label, percent: entry.percent };
          resets.scoped = at;
        }
      }
    }
    if (resets.fiveHour !== undefined || resets.weekly !== undefined || resets.scoped !== undefined) {
      limits.resets = resets;
    }
    return limits;
  } catch (err) {
    warn("usage", err, `fetchUsageLimits ${account}`);
    return null;
  }
}

/* ── Codex ────────────────────────────────────────────────────────── */

/** An epoch-seconds reset stamp as epoch ms — Codex's unit, not Claude's. */
function seconds(at: number | undefined): number | undefined {
  return typeof at === "number" && at > 0 ? at * 1000 : undefined;
}

/** The tail of a file, which is where a rollout's latest counts live. */
function tail(file: string, bytes: number): string {
  const handle = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(handle).size;
    const length = Math.min(bytes, size);
    const buffer = Buffer.alloc(length);
    fs.readSync(handle, buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } finally {
    fs.closeSync(handle);
  }
}

/** The last token_count entry in a rollout: rate limits, context, window. */
export interface CodexCounts {
  limits: UsageLimits;
  /** Tokens in the window after the session's last turn. */
  tokens?: number;
  /** The model's context window, as Codex itself reports it. */
  window?: number;
}

interface TokenCount {
  info?: {
    total_token_usage?: { total_tokens?: number };
    model_context_window?: number;
  };
  rate_limits?: {
    /** `resets_at` is epoch SECONDS here, unlike Claude's ISO stamps. */
    primary?: { used_percent?: number; resets_at?: number } | null;
    secondary?: { used_percent?: number; resets_at?: number } | null;
  };
}

/** Every token_count entry in a rollout's tail, newest first. */
function tokenCounts(file: string): TokenCount[] {
  let text: string;
  try {
    text = tail(file, 64 * 1024);
  } catch (err) {
    if (!(err instanceof SyntaxError)) warn("usage", err, "tokenCounts");
    return [];
  }
  const entries: TokenCount[] = [];
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (!line.includes('"token_count"')) continue;
    try {
      const entry = JSON.parse(line) as { payload?: TokenCount } & TokenCount;
      const payload = entry.payload ?? entry;
      if (payload.rate_limits || payload.info) entries.push(payload);
    } catch (err) {
      if (!(err instanceof SyntaxError)) warn("usage", err, "tokenCounts");
      // a half-written last line is normal — keep walking back
    }
  }
  return entries;
}

/**
 * Codex's limit windows and last context reading. `session` names a specific
 * rollout (a channel's own session id, which is in the filename, under
 * whichever account's home it is); without it the recent rollouts under
 * `home` answer, newest first, which is what an account's windows want.
 *
 * Entries are walked back rather than read off the end: a turn that hits a
 * different limit bucket writes null percentages, and the last real reading
 * is the one worth showing — an empty dragon should mean "no source", not
 * "the newest line happened to be blank".
 */
export function readCodexCounts(session?: string, home: string = codexHome()): CodexCounts | null {
  const files = session ? [rolloutFor(session)] : recentRollouts(home, ROLLOUT_SCAN);
  const limits: UsageLimits = {};
  const resets: NonNullable<UsageLimits["resets"]> = {};
  let tokens: number | undefined;
  let window: number | undefined;
  let found = false;
  for (const file of files) {
    if (!file) continue;
    for (const entry of tokenCounts(file)) {
      found = true;
      const primary = entry.rate_limits?.primary?.used_percent;
      const secondary = entry.rate_limits?.secondary?.used_percent;
      if (limits.fiveHour === undefined && typeof primary === "number") {
        limits.fiveHour = primary;
        resets.fiveHour = seconds(entry.rate_limits?.primary?.resets_at);
      }
      if (limits.weekly === undefined && typeof secondary === "number") {
        limits.weekly = secondary;
        resets.weekly = seconds(entry.rate_limits?.secondary?.resets_at);
      }
      if (tokens === undefined && typeof entry.info?.total_token_usage?.total_tokens === "number") {
        tokens = entry.info.total_token_usage.total_tokens;
      }
      if (window === undefined && typeof entry.info?.model_context_window === "number") {
        window = entry.info.model_context_window;
      }
      if (limits.fiveHour !== undefined && limits.weekly !== undefined && tokens !== undefined) break;
    }
    // a named session answers for itself alone — its own file or nothing
    if (session || (limits.fiveHour !== undefined && limits.weekly !== undefined)) break;
  }
  if (!found) return null;
  if (resets.fiveHour !== undefined || resets.weekly !== undefined) limits.resets = resets;
  return {
    limits,
    ...(tokens !== undefined ? { tokens } : {}),
    ...(window !== undefined ? { window } : {}),
  };
}

/** How many recent rollouts to walk back through for a live reading. A run
 *  that hits the limit writes nothing but nulls, and a burst of those is
 *  exactly when the gauges matter — so the scan reaches past them. */
const ROLLOUT_SCAN = 24;

/** The newest day directories under sessions/YYYY/MM/DD, newest first. */
function recentDays(home: string, limit: number): string[] {
  const root = path.join(home, "sessions");
  let dirs = [root];
  for (let depth = 0; depth < 3; depth++) {
    const next: string[] = [];
    for (const dir of dirs) {
      for (const name of childrenDesc(dir, (n) => /^\d+$/.test(n))) {
        next.push(path.join(dir, name));
        if (next.length >= limit) break;
      }
      if (next.length >= limit) break;
    }
    if (next.length === 0) return [];
    dirs = next;
  }
  return dirs.slice(0, limit);
}

/** A directory's matching children, newest name first. */
function childrenDesc(dir: string, filter: (name: string) => boolean): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => !name.startsWith(".") && filter(name))
      .sort()
      .reverse();
  } catch (err) {
    if (!isMissing(err)) warn("usage", err, "childrenDesc");
    return [];
  }
}

/** The most recently written rollouts, newest first, across recent days. */
function recentRollouts(home: string, count: number): string[] {
  const files: string[] = [];
  for (const dir of recentDays(home, 3)) {
    for (const name of childrenDesc(dir, (n) => n.endsWith(".jsonl"))) {
      files.push(path.join(dir, name));
      if (files.length >= count) return files;
    }
  }
  return files;
}

/** The rollout file for one session id — its name carries the uuid —
 *  under whichever Codex account's home has it. */
function rolloutFor(session: string): string | undefined {
  const stack = codexHomes().map((home) => path.join(home, "sessions"));
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      if (!isMissing(err)) warn("usage", err, "rolloutFor");
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.includes(session) && entry.name.endsWith(".jsonl")) return full;
    }
  }
  return undefined;
}

/* ── Antigravity ──────────────────────────────────────────────────── */

export type AgyUsageRunner = (cli: string) => Promise<{ ok: boolean; stdout: string }>;

const runAgyUsage: AgyUsageRunner = (cli) =>
  new Promise((resolve) => {
    execFile(cli, ["usage", "--json"], { timeout: 15_000, maxBuffer: 1024 * 1024 }, (err, stdout) =>
      resolve({ ok: !err, stdout: err ? "" : String(stdout) }),
    );
  });
let agyRunner: AgyUsageRunner = runAgyUsage;

/** Swap the `agy usage` runner (tests); null puts the real one back. */
export function setAgyUsageRunner(next: AgyUsageRunner | null): void {
  agyRunner = next ?? runAgyUsage;
}

export const AGY_EVERY_MS = 60_000;
export const AGY_BACKOFF_MS = 5 * 60_000;
let agyQuietUntil = 0;
let agyAskedAt = 0;

/** Shorten Antigravity's verbose pool headings for gauges and mobile rows. */
function shortAgyGroupName(name: string): string {
  const trimmed = name.trim();
  if (/^gemini\s+models$/i.test(trimmed)) return "Gemini";
  if (/^claude\s+and\s+gpt\s+models$/i.test(trimmed)) return "Claude & GPT";
  return trimmed.replace(/\s+models$/i, "");
}

/** Pull model display names from "Models within this group: A, B, C". */
function agyGroupModels(description: string | undefined): string[] | undefined {
  if (!description) return undefined;
  const match = /models within this group:\s*(.+)$/i.exec(description);
  if (!match) return undefined;
  const items = match[1]!
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function usedPercentFromRemaining(remaining: number): number {
  const clamped = Math.max(0, Math.min(1, remaining));
  return Math.round((1 - clamped) * 1000) / 10;
}

/** Parse `agy usage --json` stdout into ruri's UsageLimits shape (including
 *  multi-pool `groups` for Gemini vs Claude/GPT quotas). */
export function parseAntigravityUsage(raw: string): UsageLimits | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end < start) return null;
  let data: {
    status?: string;
    command?: {
      data?: {
        groups?: Array<{
          name?: string;
          description?: string;
          buckets?: Array<{
            id?: string;
            window?: string;
            remaining_fraction?: number;
            reset_time?: string;
          }>;
        }>;
      };
    };
  };
  try {
    data = JSON.parse(raw.slice(start, end + 1)) as typeof data;
  } catch (err) {
    warn("usage", err, "parseAntigravityUsage");
    return null;
  }
  const rawGroups = data.command?.data?.groups;
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) return null;
  const groups: UsageGroup[] = [];
  for (const g of rawGroups) {
    if (!g || !Array.isArray(g.buckets)) continue;
    let fiveHour: number | undefined;
    let weekly: number | undefined;
    const resets: { fiveHour?: number; weekly?: number } = {};
    let groupId = "";
    for (const b of g.buckets) {
      if (typeof b.remaining_fraction !== "number" || !Number.isFinite(b.remaining_fraction)) continue;
      if (!groupId && typeof b.id === "string" && b.id) {
        groupId = b.id.replace(/-(?:5h|weekly)$/i, "");
      }
      const used = usedPercentFromRemaining(b.remaining_fraction);
      const resetAt = epoch(b.reset_time);
      if (b.window === "5h") {
        fiveHour = used;
        if (resetAt !== undefined) resets.fiveHour = resetAt;
      } else if (b.window === "weekly") {
        weekly = used;
        if (resetAt !== undefined) resets.weekly = resetAt;
      }
    }
    if (fiveHour === undefined && weekly === undefined) continue;
    const name = shortAgyGroupName(g.name || groupId || "Antigravity");
    const models = agyGroupModels(g.description);
    groups.push({
      id: groupId || name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name,
      ...(models ? { models } : {}),
      ...(fiveHour !== undefined ? { fiveHour } : {}),
      ...(weekly !== undefined ? { weekly } : {}),
      ...(resets.fiveHour !== undefined || resets.weekly !== undefined ? { resets } : {}),
    });
  }
  if (groups.length === 0) return null;
  const primary = groups[0]!;
  return {
    ...(primary.fiveHour !== undefined ? { fiveHour: primary.fiveHour } : {}),
    ...(primary.weekly !== undefined ? { weekly: primary.weekly } : {}),
    ...(primary.resets ? { resets: primary.resets } : {}),
    groups,
  };
}

/** Fetch Antigravity's quota pools through `agy usage --json`; null when `agy`
 *  isn't installed, isn't signed in, or is in its poll back-off. */
async function fetchAntigravityUsage(): Promise<UsageLimits | null> {
  const now = Date.now();
  if (now < agyQuietUntil || now - agyAskedAt < AGY_EVERY_MS) return null;
  const cli = findCommand("agy", "RURI_AGY_CLI");
  if (!cli) return null;
  agyAskedAt = now;
  try {
    const result = await agyRunner(cli);
    if (!result.ok || !result.stdout) {
      agyQuietUntil = Date.now() + AGY_BACKOFF_MS;
      return null;
    }
    const parsed = parseAntigravityUsage(result.stdout);
    if (!parsed) agyQuietUntil = Date.now() + AGY_BACKOFF_MS;
    return parsed;
  } catch (err) {
    warn("usage", err, "fetchAntigravityUsage");
    agyQuietUntil = Date.now() + AGY_BACKOFF_MS;
    return null;
  }
}

/** Every account's windows, keyed by usageKey, for the usage gauges. */
export async function fetchAllUsageLimits(): Promise<Record<string, UsageLimits>> {
  const limits: Record<string, UsageLimits> = {};
  const at = Date.now();
  const accounts = listAccounts();
  // an account other than work only once its folder is there: the folder
  // is made by its first sign-in (or by adding it), and one with no
  // sign-in in it has no token, so nothing is asked for it either
  const claude = accounts.filter(
    (a) => a.provider === "claude" && (a.id === DEFAULT_ACCOUNTS.claude || fs.existsSync(a.dir)),
  );
  const [read, agy] = await Promise.all([
    Promise.all(claude.map((a) => fetchUsageLimits(a.id))),
    fetchAntigravityUsage(),
  ]);
  claude.forEach((a, i) => {
    const reading = read[i];
    if (reading) limits[usageKey("claude", a.id)] = { ...reading, at };
  });
  // the same home twice (an account added over the default's folder)
  // is read once
  const seen = new Set<string>();
  for (const a of accounts.filter((x) => x.provider === "codex")) {
    if (seen.has(a.dir)) continue;
    seen.add(a.dir);
    const codex = readCodexCounts(undefined, a.dir);
    if (codex && (codex.limits.fiveHour !== undefined || codex.limits.weekly !== undefined)) {
      limits[usageKey("codex", a.id)] = { ...codex.limits, at };
    }
  }
  if (agy) {
    limits[usageKey("antigravity", DEFAULT_ACCOUNTS.antigravity)] = { ...agy, at };
  }
  return limits;
}

/* ── the last good reading ────────────────────────────────────────── */

/**
 * A relaunch used to open on four dashes: nothing is known until the first
 * read comes back, and a read that fails (the token mid-refresh, the network
 * not up yet) left them blank until the next poll minutes later. The last
 * good reading is kept on disk instead, so the gauges open on numbers and
 * the fresh read only corrects them.
 */

/** Past this, a kept reading says more about yesterday than about now — the
 *  5-hour window has turned over, so it is dropped rather than shown. */
const KEEP_FOR_MS = 6 * 60 * 60 * 1000;

function cacheFile(): string {
  return configPath("usage.json");
}

/** The reading the last run ended on, if it is still worth showing. */
export function loadCachedLimits(): Record<string, UsageLimits> {
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile(), "utf8")) as Record<string, UsageLimits>;
    const fresh: Record<string, UsageLimits> = {};
    for (const [provider, limits] of Object.entries(raw)) {
      if (!limits || typeof limits !== "object") continue;
      if (typeof limits.at !== "number" || Date.now() - limits.at > KEEP_FOR_MS) continue;
      fresh[provider] = limits;
    }
    return fresh;
  } catch (err) {
    if (!isMissing(err)) warn("usage", err, "loadCachedLimits");
    // first run, or a file worth starting over from
    return {};
  }
}

export function saveCachedLimits(limits: Record<string, UsageLimits>): void {
  try {
    fs.mkdirSync(path.dirname(cacheFile()), { recursive: true });
    fs.writeFileSync(cacheFile(), JSON.stringify(limits));
  } catch (err) {
    warn("usage", err, "saveCachedLimits");
    // the gauges just start blank next launch
  }
}
