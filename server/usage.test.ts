import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { accountKeychainService, addAccount } from "./accounts.js";
import { limitsForModel, matchingUsageGroup, providerOfModel } from "../shared/protocol.js";
import {
  EXPIRY_MARGIN_MS,
  fetchAllUsageLimits,
  needsRefresh,
  parseAntigravityUsage,
  resetUsageBackoff,
  setAgyUsageRunner,
  setSecurityRunner,
  type SecurityRunner,
} from "./usage.js";

/**
 * Every Claude sign-in is read, each with its own token: the work one
 * under "claude", as it always was, and every other beside it. Each Codex
 * account's windows come from the rollouts under its own home.
 */

let root: string;
const saved: Record<string, string | undefined> = {};
const VARS = [
  "CLAUDE_CONFIG_DIR",
  "RURI_PERSONAL_CLAUDE_DIR",
  "CODEX_HOME",
  "RURI_AGY_CLI",
  "RURI_ACCOUNT_HOMES",
  "RURI_CONFIG_DIR",
];
const realFetch = globalThis.fetch;
/** The bearer tokens the endpoint was asked with. */
let asked: string[];

function signIn(home: string, token: string): void {
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(
    path.join(home, ".credentials.json"),
    JSON.stringify({ claudeAiOauth: { accessToken: token } }),
  );
}

beforeEach(() => {
  for (const name of VARS) saved[name] = process.env[name];
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-usage-"));
  process.env["CLAUDE_CONFIG_DIR"] = path.join(root, "work");
  process.env["RURI_PERSONAL_CLAUDE_DIR"] = path.join(root, "personal");
  // no Codex rollouts or Antigravity CLI unless a test configures them
  process.env["CODEX_HOME"] = path.join(root, "codex");
  process.env["RURI_AGY_CLI"] = "";
  process.env["RURI_ACCOUNT_HOMES"] = path.join(root, "homes");
  process.env["RURI_CONFIG_DIR"] = path.join(root, "config");
  resetUsageBackoff();
  setAgyUsageRunner(null);
  // no keychain item for any account unless a test makes one
  setSecurityRunner(async () => ({ ok: false, stdout: "" }));
  asked = [];
  // each account's own numbers: 10% used for work, 70% for personal, 100
  // for any other
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>)["authorization"]).replace("Bearer ", "");
    asked.push(token);
    const percent = token === "work-token" ? 10 : token === "personal-token" ? 70 : 100;
    return new Response(JSON.stringify({ limits: [{ kind: "weekly_all", percent, resets_at: null }] }));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  setSecurityRunner(null);
  setAgyUsageRunner(null);
  for (const name of VARS) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test("each account's windows are read with its own sign-in, side by side", async () => {
  signIn(path.join(root, "work"), "work-token");
  signIn(path.join(root, "personal"), "personal-token");
  const limits = await fetchAllUsageLimits();
  expect(asked.sort()).toEqual(["personal-token", "work-token"]);
  expect(limits["claude"]?.weekly).toBe(10);
  expect(limits["claude-personal"]?.weekly).toBe(70);
});

test("with no personal sign-in on the machine, only work is asked — under claude, as before", async () => {
  signIn(path.join(root, "work"), "work-token");
  const limits = await fetchAllUsageLimits();
  expect(asked).toEqual(["work-token"]);
  expect(Object.keys(limits)).toEqual(["claude"]);
});

test("an added account is read with its own sign-in, under its own key", async () => {
  signIn(path.join(root, "work"), "work-token");
  const side = addAccount("claude", "Side");
  signIn(side.dir, "side-token");
  const limits = await fetchAllUsageLimits();
  expect(asked.sort()).toEqual(["side-token", "work-token"]);
  expect(limits["claude:side"]?.weekly).toBe(100);
});

test("each Codex account's windows come from its own rollouts", async () => {
  const rollout = (home: string, percent: number) => {
    const day = path.join(home, "sessions", "2026", "11", "17");
    fs.mkdirSync(day, { recursive: true });
    fs.writeFileSync(
      path.join(day, "rollout-a.jsonl"),
      `${JSON.stringify({ type: "event_msg", payload: { type: "token_count", rate_limits: { primary: { used_percent: percent }, secondary: { used_percent: percent } } } })}\n`,
    );
  };
  const side = addAccount("codex", "Side");
  rollout(path.join(root, "codex"), 20);
  rollout(side.dir, 90);
  const limits = await fetchAllUsageLimits();
  expect(limits["codex"]?.fiveHour).toBe(20);
  expect(limits["codex:side"]?.weekly).toBe(90);
});

test("Antigravity usage --json parses both Gemini and Claude/GPT quota pools", async () => {
  const sample = JSON.stringify({
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon",
            buckets: [
              {
                id: "gemini-weekly",
                window: "weekly",
                remaining_fraction: 0.9,
                reset_time: "2026-12-18T00:00:00Z",
              },
              {
                id: "gemini-5h",
                window: "5h",
                remaining_fraction: 0.75,
                reset_time: "2026-12-12T08:00:00Z",
              },
            ],
          },
          {
            name: "Claude and GPT models",
            description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
            buckets: [
              { id: "3p-weekly", window: "weekly", remaining_fraction: 1 },
              { id: "3p-5h", window: "5h", remaining_fraction: 0.6 },
            ],
          },
        ],
      },
    },
  });
  const parsed = parseAntigravityUsage(`spinner noise\n${sample}\n`);
  expect(parsed).toMatchObject({
    fiveHour: 25,
    weekly: 10,
    groups: [
      {
        id: "gemini",
        name: "Gemini",
        models: ["Gemini 4 Neon", "Gemini 4 Carbon"],
        fiveHour: 25,
        weekly: 10,
      },
      {
        id: "3p",
        name: "Claude & GPT",
        models: ["Claude Opus 5.5", "Claude Sonnet 5.5"],
        fiveHour: 40,
        weekly: 0,
      },
    ],
  });
  const fakeAgy = path.join(root, "agy");
  fs.writeFileSync(fakeAgy, "#!/bin/sh\n", { mode: 0o755 });
  process.env["RURI_AGY_CLI"] = fakeAgy;
  setAgyUsageRunner(async () => ({ ok: true, stdout: sample }));
  const all = await fetchAllUsageLimits();
  expect(all["antigravity"]?.fiveHour).toBe(25);
  expect(all["antigravity"]?.groups?.length).toBe(2);
  // per-model quota pool resolution: Gemini models read Gemini pool, Claude models read Claude & GPT pool
  expect(
    matchingUsageGroup(all["antigravity"], "antigravity:gemini-4-neon-high", "Gemini 4 Neon (High)")?.id,
  ).toBe("gemini");
  expect(limitsForModel(all["antigravity"], "antigravity:gemini-4-neon-high")?.fiveHour).toBe(25);
  expect(limitsForModel(all["antigravity"], "antigravity:claude-opus-5-5-high")?.fiveHour).toBe(40);
  expect(limitsForModel(all["antigravity"], "antigravity:claude-opus-5-5-high")?.weekly).toBe(0);
  expect(providerOfModel("antigravity:gemini-4-neon-high")).toBe("antigravity");
  expect(providerOfModel("codex:gpt-5.6-sol")).toBe("codex");
  expect(providerOfModel("opencode:ollama/bonsai-2:latest")).toBe("opencode");
});

/* ── an expired sign-in ───────────────────────────────────────────── */

const TOKEN_URL = "https://platform.claude.com/v1/oauth/token";

/** A sign-in whose access token is past its eight hours, with the fields
 *  Claude Code keeps beside it. */
function expiredSignIn(refreshToken = "refresh-1"): Record<string, unknown> {
  return {
    claudeAiOauth: {
      accessToken: "stale-token",
      refreshToken,
      expiresAt: Date.now() - 26 * 60 * 60 * 1000,
      scopes: ["user:inference", "user:profile"],
      subscriptionType: "max",
    },
    mcpOAuth: { kept: true },
  };
}

function writeSignIn(home: string, data: unknown): string {
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(home, ".credentials.json");
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

/** The token endpoint's answers, in order, and what it was sent. */
let refreshes: Array<Record<string, unknown>>;
function tokenEndpoint(answer: () => Response | Promise<Response>): void {
  refreshes = [];
  const usage = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (String(url) !== TOKEN_URL) return usage(url, init);
    refreshes.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return answer();
  }) as typeof fetch;
}
const fresh = () =>
  new Response(
    JSON.stringify({ access_token: "work-token", refresh_token: "refresh-2", expires_in: 28_800 }),
  );

test("a token is spent at its expiry, or within a minute of it — and one with no stamp is not", () => {
  const now = 1_000_000_000;
  expect(needsRefresh({ expiresAt: now - 1 }, now)).toBe(true);
  expect(needsRefresh({ expiresAt: now + EXPIRY_MARGIN_MS - 1 }, now)).toBe(true);
  expect(needsRefresh({ expiresAt: now + 10 * EXPIRY_MARGIN_MS }, now)).toBe(false);
  expect(needsRefresh({ accessToken: "t" }, now)).toBe(false);
});

test("an expired sign-in is refreshed, read with the new token, and written back whole", async () => {
  const file = writeSignIn(path.join(root, "work"), expiredSignIn());
  tokenEndpoint(fresh);
  const limits = await fetchAllUsageLimits();
  expect(refreshes).toEqual([
    {
      grant_type: "refresh_token",
      refresh_token: "refresh-1",
      client_id: "9d1c250a-e61b-44d9-88ed-5944d1962f5e",
      scope: "user:inference user:profile",
    },
  ]);
  // never the dead token
  expect(asked).toEqual(["work-token"]);
  expect(limits["claude"]?.weekly).toBe(10);
  const saved = JSON.parse(fs.readFileSync(file, "utf8")) as ReturnType<typeof expiredSignIn>;
  const oauth = saved["claudeAiOauth"] as Record<string, unknown>;
  expect(oauth["accessToken"]).toBe("work-token");
  expect(oauth["refreshToken"]).toBe("refresh-2");
  expect(oauth["expiresAt"] as number).toBeGreaterThan(Date.now() + 7 * 60 * 60 * 1000);
  expect(oauth["subscriptionType"]).toBe("max");
  expect(oauth["scopes"]).toEqual(["user:inference", "user:profile"]);
  expect(saved["mcpOAuth"]).toEqual({ kept: true });
  expect((fs.statSync(file).mode & 0o777).toString(8)).toBe("600");
  // the CLI's lock is let go
  expect(fs.existsSync(path.join(root, "work", ".oauth_refresh.lock"))).toBe(false);
});

test.skipIf(process.platform !== "darwin")(
  "a keychain sign-in goes back to its own item, under the account attribute it had",
  async () => {
    fs.mkdirSync(path.join(root, "work"), { recursive: true });
    const service = accountKeychainService("claude");
    let item = JSON.stringify(expiredSignIn());
    const calls: Array<{ args: string[]; input?: string }> = [];
    const keychain: SecurityRunner = async (args, input) => {
      calls.push({ args, input });
      if (args[0] === "find-generic-password" && args.includes("-w"))
        return { ok: true, stdout: `${item}\n` };
      if (args[0] === "find-generic-password") {
        return {
          ok: true,
          stdout: `keychain: "login.keychain-db"\n    "acct"<blob>="justin"\n    "svce"<blob>="${service}"\n`,
        };
      }
      if (args[0] === "-i") {
        const hex = /-X "([0-9a-f]+)"/.exec(input ?? "")?.[1] ?? "";
        item = Buffer.from(hex, "hex").toString("utf8");
        return { ok: true, stdout: "" };
      }
      return { ok: false, stdout: "" };
    };
    setSecurityRunner(keychain);
    tokenEndpoint(fresh);
    const limits = await fetchAllUsageLimits();
    expect(limits["claude"]?.weekly).toBe(10);
    const write = calls.find((c) => c.args[0] === "-i");
    // the tokens go on stdin, not in the argument list
    expect(write?.args).toEqual(["-i"]);
    expect(write?.input).toStartWith(`add-generic-password -U -a "justin" -s "${service}" -X "`);
    const saved = JSON.parse(item) as Record<string, Record<string, unknown>>;
    expect(saved["claudeAiOauth"]?.["accessToken"]).toBe("work-token");
    expect(saved["claudeAiOauth"]?.["refreshToken"]).toBe("refresh-2");
    expect(saved["claudeAiOauth"]?.["subscriptionType"]).toBe("max");
    expect(saved["mcpOAuth"]).toEqual({ kept: true });
  },
);

test("two reads at once spend the refresh token once", async () => {
  writeSignIn(path.join(root, "work"), expiredSignIn());
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  tokenEndpoint(async () => {
    await gate;
    return fresh();
  });
  const both = Promise.all([fetchAllUsageLimits(), fetchAllUsageLimits()]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  open();
  await both;
  expect(refreshes).toHaveLength(1);
});

test("while the CLI holds its refresh lock, ruri leaves the token to it", async () => {
  writeSignIn(path.join(root, "work"), expiredSignIn());
  fs.mkdirSync(path.join(root, "work", ".oauth_refresh.lock"));
  tokenEndpoint(fresh);
  expect(await fetchAllUsageLimits()).toEqual({});
  expect(refreshes).toHaveLength(0);
  expect(asked).toEqual([]);
});

test("a lock left behind by a dead holder is taken over", async () => {
  writeSignIn(path.join(root, "work"), expiredSignIn());
  const lock = path.join(root, "work", ".oauth_refresh.lock");
  fs.mkdirSync(lock);
  const old = new Date(Date.now() - 5 * 60_000);
  fs.utimesSync(lock, old, old);
  tokenEndpoint(fresh);
  expect((await fetchAllUsageLimits())["claude"]?.weekly).toBe(10);
  expect(refreshes).toHaveLength(1);
});

test.skipIf(process.platform !== "darwin")(
  "a sign-in the CLI refreshed meanwhile is read as it is, not refreshed again",
  async () => {
    fs.mkdirSync(path.join(root, "work"), { recursive: true });
    // the CLI's refresh lands between ruri's first read and its second,
    // under the lock
    const refreshed = expiredSignIn("refresh-cli");
    Object.assign(refreshed["claudeAiOauth"] as object, {
      accessToken: "work-token",
      expiresAt: Date.now() + 8 * 60 * 60 * 1000,
    });
    let reads = 0;
    setSecurityRunner(async (args) => {
      if (args[0] !== "find-generic-password" || !args.includes("-w")) return { ok: false, stdout: "" };
      reads++;
      return { ok: true, stdout: JSON.stringify(reads === 1 ? expiredSignIn() : refreshed) };
    });
    tokenEndpoint(fresh);
    expect((await fetchAllUsageLimits())["claude"]?.weekly).toBe(10);
    expect(reads).toBe(2);
    expect(refreshes).toHaveLength(0);
  },
);

test("a refused refresh is said once, then the account is quiet — no dead-token 429 loop", async () => {
  writeSignIn(path.join(root, "work"), expiredSignIn());
  tokenEndpoint(() => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
  const lines: string[] = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string) => (
    lines.push(String(chunk)),
    true
  )) as typeof process.stderr.write;
  try {
    expect(await fetchAllUsageLimits()).toEqual({});
    expect(await fetchAllUsageLimits()).toEqual({});
  } finally {
    process.stderr.write = write;
  }
  expect(refreshes).toHaveLength(1);
  expect(asked).toEqual([]);
  expect(lines.filter((l) => l.includes("token endpoint answered 400"))).toHaveLength(1);
  // a new sign-in (the CLI's /login) brings the account back
  writeSignIn(path.join(root, "work"), expiredSignIn("refresh-new"));
  tokenEndpoint(fresh);
  expect((await fetchAllUsageLimits())["claude"]?.weekly).toBe(10);
});

test("a token endpoint that is down backs the account off rather than retrying every poll", async () => {
  writeSignIn(path.join(root, "work"), expiredSignIn());
  tokenEndpoint(() => new Response("", { status: 503 }));
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = (() => true) as typeof process.stderr.write;
  try {
    expect(await fetchAllUsageLimits()).toEqual({});
    expect(await fetchAllUsageLimits()).toEqual({});
  } finally {
    process.stderr.write = write;
  }
  expect(refreshes).toHaveLength(1);
  expect(asked).toEqual([]);
});
