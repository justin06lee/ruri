/**
 * A chat put on another model or account by an agent — the switch
 * set_chat_model (or {"do": "switch"}) makes, and the window's pickers, the
 * phone's menus and the account chip make by hand — with what the agent
 * needs to choose one that will run: every account signed in, how full its
 * limit windows are and when each resets, and the models on offer
 * (list_accounts, {"do": "accounts"}). And the words a message's sender is
 * handed when the turn it started ran into a usage limit, so the sender
 * can switch the chat and send it again rather than tell the user.
 *
 * Who may switch whom is talk's rule (server/handlers/talk.ts, switchChat):
 * the chats an agent may message, asked about on a card outside bypass
 * mode. Only accounts already signed in, and only models the catalog
 * lists; the user signs in, never an agent.
 */
import { WebSocket } from "ws";
import {
  ACCOUNT_PROVIDERS,
  harnessLabel,
  isAccountProvider,
  limitsForModel,
  matchingUsageGroup,
  usageKey,
  type AccountProvider,
  type ModelChoice,
  type UsageLimits,
} from "../shared/protocol.js";
import { chatAccountOf, findAccount } from "./accounts.js";
import { accountInfos } from "./accountStatus.js";
import { channelProject } from "./channel.js";
import type { ClientConn, ServerContext } from "./context.js";
import { setChatAccount } from "./handlers/accounts.js";
import { settingHandlers } from "./handlers/settings.js";

/** Nobody's socket: a change made for an agent, or the phone, that every
 *  window hears of by broadcast. */
const nobody = { readyState: WebSocket.CLOSED, send() {} } as unknown as ClientConn;

/** A window at or past this is spent: a turn on it fails. */
const FULL = 100;

/**
 * One chat put on a model the catalog lists, or told a reasoning level,
 * the way the prompt box's pickers do it — the chat's own pick, every
 * window seeing it at once, a running turn left to finish on what it
 * started with.
 *
 * A level is only one the model takes. And a chat moved onto a model that
 * does not take the level it was on goes to that model's own: the window
 * does the same the moment it shows the chat, and a chat moved from
 * elsewhere may run before any window has.
 */
export function setChatModel(
  ctx: ServerContext,
  chat: string,
  pick: { model?: string; effort?: string },
): { ok: true } | { ok: false; error: string } {
  const catalog = ctx.models.allModels();
  const settings = ctx.store.effectiveSettings(chat);
  if (!settings) return { ok: false, error: "That chat is gone." };
  const model = catalog.find((m) => m.value === (pick.model ?? settings.model));
  if (pick.model !== undefined && !model)
    return { ok: false, error: "This computer doesn't list that model." };
  const levels = model?.reasoningEfforts?.map((effort) => effort.value) ?? [];
  if (pick.effort !== undefined && !levels.includes(pick.effort)) {
    return {
      ok: false,
      error: levels.length ? "That model doesn't take that level." : "That model has no reasoning levels.",
    };
  }
  if (pick.model !== undefined) {
    void settingHandlers.set_model(ctx, nobody, { type: "set_model", projectId: chat, model: pick.model });
  }
  const effort =
    pick.effort ??
    (pick.model !== undefined && levels.length > 0 && !levels.includes(settings.effort)
      ? (model?.defaultEffort ?? levels[0])
      : undefined);
  if (effort !== undefined) {
    void settingHandlers.set_effort(ctx, nobody, { type: "set_effort", projectId: chat, effort });
  }
  return { ok: true };
}

/** The harness a model id runs on: "claude" for Claude's own. */
export function harnessOfModel(ctx: ServerContext, model: string): string {
  // a stand-in context (the tests') may have no registry, or no catalog:
  // the catalog's word, else Claude's
  const models = (ctx as Partial<Pick<ServerContext, "models">>).models;
  if (models?.registry) return models.registry.parse(model).providerId ?? "claude";
  return models?.allModels().find((m) => m.value === model)?.provider ?? "claude";
}

/** What a model is called, by its id: its catalog name, else the id. */
export function modelName(ctx: ServerContext, model: string): string {
  return ctx.models.allModels().find((m) => m.value === model)?.displayName ?? model;
}

/** A chat's model as it runs now: its own, else the project's default. */
export function chatModel(ctx: ServerContext, chat: string): string {
  return channelProject(ctx, chat)?.model || ctx.store.defaultModel();
}

/** The account a chat runs a harness on, by its id — undefined for a
 *  harness that has no accounts (a local model, OpenCode, Gemini). */
export function chatAccount(ctx: ServerContext, chat: string, harness: string): string | undefined {
  if (!isAccountProvider(harness)) return undefined;
  const found = ctx.store.findSession(chat);
  return chatAccountOf(found?.project, found?.session, harness);
}

/** An account by its id or the name the user gave it, any case. */
export function accountNamed(
  asked: string,
): { id: string; name: string; provider: AccountProvider; signedIn?: boolean } | undefined {
  const want = asked.trim().toLowerCase();
  const all = accountInfos();
  return all.find((a) => a.id.toLowerCase() === want) ?? all.find((a) => a.name.toLowerCase() === want);
}

/** An account's name, by its id. */
export function accountName(id: string | undefined): string {
  return (id && findAccount(id)?.name) || id || "its default";
}

/** A moment to come, as an agent can act on it: how long from now, and
 *  the clock time on this computer. */
export function whenWords(at: number, now = Date.now()): string {
  const left = Math.max(0, at - now);
  const minutes = Math.round(left / 60_000);
  const span =
    minutes < 1
      ? "any moment"
      : minutes < 60
        ? `in ${minutes}m`
        : minutes < 48 * 60
          ? `in ${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`
          : `in ${Math.round(minutes / (24 * 60))} days`;
  const clock = new Date(at).toLocaleString("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${span} (${clock})`;
}

/** One window, said: "5-hour 34%, resets in 2h 10m (Fri 6:00 PM)". */
function windowWords(
  label: string,
  percent: number | undefined,
  resets: number | undefined,
  now: number,
): string[] {
  if (percent === undefined) return [];
  const full = percent >= FULL;
  return [
    `${label} ${Math.round(percent)}%${full ? " — FULL" : ""}${resets && resets > now ? `, resets ${whenWords(resets, now)}` : ""}`,
  ];
}

/** An account's windows, in a line — or that none has been read. */
export function limitsWords(limits: UsageLimits | undefined, now = Date.now()): string {
  if (!limits) return "no reading of its limits yet";
  if (limits.groups && limits.groups.length > 1) {
    const parts = limits.groups
      .map((g) => {
        const w = [
          ...windowWords("5-hour", g.fiveHour, g.resets?.fiveHour, now),
          ...windowWords("weekly", g.weekly, g.resets?.weekly, now),
        ];
        return w.length ? `${g.name}: ${w.join("; ")}` : "";
      })
      .filter(Boolean);
    if (parts.length) return parts.join(" | ");
  }
  const said = [
    ...windowWords("5-hour", limits.fiveHour, limits.resets?.fiveHour, now),
    ...windowWords("weekly", limits.weekly, limits.resets?.weekly, now),
    ...(limits.scoped
      ? windowWords(`weekly ${limits.scoped.label} only`, limits.scoped.percent, limits.resets?.scoped, now)
      : []),
  ];
  return said.length ? said.join("; ") : "no reading of its limits yet";
}

/** The windows an account has spent: every model when a shared window is
 *  full, or the one model family its scoped window is for. */
export function spent(limits: UsageLimits | undefined): { all: boolean; scoped?: string } {
  if (!limits) return { all: false };
  const all = (limits.fiveHour ?? 0) >= FULL || (limits.weekly ?? 0) >= FULL;
  const scoped = limits.scoped && limits.scoped.percent >= FULL ? limits.scoped.label : undefined;
  return { all, ...(scoped ? { scoped } : {}) };
}

/** Whether a model would run on an account, as far as its windows say. */
export function roomFor(limits: UsageLimits | undefined, model: ModelChoice | string): boolean {
  const id = typeof model === "string" ? model : model.value;
  const display = typeof model === "string" ? undefined : model.displayName;
  const effective = limitsForModel(limits, id, display);
  const gone = spent(effective);
  if (gone.all) return false;
  if (!gone.scoped) return true;
  const name = typeof model === "string" ? model : `${model.displayName} ${model.value}`;
  return !name.toLowerCase().includes(gone.scoped.toLowerCase());
}

/** The limits ruri last read for an account. */
export function limitsOf(ctx: ServerContext, provider: AccountProvider, id: string): UsageLimits | undefined {
  const limits = (ctx as Partial<Pick<ServerContext, "usage">>).usage?.limits as
    Record<string, UsageLimits | undefined> | undefined;
  return limits?.[usageKey(provider, id)];
}

/** The models a chat can be put on, as an agent is shown them: what the
 *  user's picker offers (their stars), and the default — all of the
 *  catalog when nothing is starred. */
function offeredModels(ctx: ServerContext): ModelChoice[] {
  const catalog = ctx.models.allModels();
  const starred = new Set(ctx.store.starredModels());
  const fallback = ctx.store.defaultModel();
  const offered = catalog.filter((m) => starred.has(m.value) || m.value === fallback);
  return offered.length > 0 ? offered : catalog;
}

/**
 * What list_accounts answers: for each harness that has accounts, every
 * account with who it is, whether it is signed in, how full each window is
 * and when it resets, and the models the user offers on that harness —
 * then this chat's own model and account, for a start.
 */
export function accountsReport(ctx: ServerContext, channelId: string, now = Date.now()): string {
  const infos = accountInfos();
  const models = offeredModels(ctx);
  const lines: string[] = [
    "Accounts signed in on this computer, by harness, with how full each limit window is (a window at 100% fails every turn on it until it resets):",
  ];
  for (const provider of ACCOUNT_PROVIDERS) {
    const here = infos.filter((a) => a.provider === provider);
    if (here.length === 0) continue;
    lines.push("", `${harnessLabel(provider)}:`);
    for (const account of here) {
      const who = [account.who, account.plan].filter(Boolean).join(", ");
      const state =
        account.signedIn === false
          ? "NOT signed in — the user has to sign in on the Accounts page; it can't be used"
          : limitsWords(limitsOf(ctx, provider, account.id), now);
      lines.push(`  ${account.name} (account: "${account.id}")${who ? ` — ${who}` : ""}: ${state}`);
    }
    const onIt = models.filter((m) => harnessOfModel(ctx, m.value) === provider);
    if (onIt.length > 0) {
      lines.push(
        `  models: ${onIt
          .map((m) => {
            const levels = m.reasoningEfforts?.map((e) => e.value) ?? [];
            return `${m.displayName} ("${m.value}"${levels.length ? `; effort ${levels.join("/")}` : ""})`;
          })
          .join(", ")}`,
      );
    }
  }
  const others = models.filter((m) => !isAccountProvider(harnessOfModel(ctx, m.value)));
  if (others.length > 0) {
    lines.push(
      "",
      `Models with no account to pick (local, or another harness): ${others.map((m) => `${m.displayName} ("${m.value}")`).join(", ")}`,
    );
  }
  const mine = chatModel(ctx, channelId);
  const myAccount = chatAccount(ctx, channelId, harnessOfModel(ctx, mine));
  lines.push(
    "",
    `This chat runs ${modelName(ctx, mine)} ("${mine}")${myAccount ? ` on ${accountName(myAccount)}` : ""}.`,
    "Put a chat on one with set_chat_model (to: its handle, or leave it out for this chat; model, account, effort — any of them). A model is any in the catalog, by its name or id, not only those listed. An account is only for its own harness: a Claude account with a Claude model.",
  );
  return lines.join("\n");
}

/** What a switch asked for, worked out against the catalog and the
 *  accounts — or why it can't be done. */
export interface SwitchPlan {
  /** The model to put it on, when that changes. */
  model?: string;
  effort?: string;
  /** The account to put it on, for the harness it will run on. */
  account?: { provider: AccountProvider; id: string };
  /** The switch as the card and the chat say it. */
  words: string;
}

/**
 * Work out a switch: the model by its name or id (findModel), the account
 * by its name or id among those signed in, for the harness the chat will
 * run on — the new model's, else its own.
 */
export function planSwitch(
  ctx: ServerContext,
  chat: string,
  asked: { model?: string; account?: string; effort?: string },
  findModel: (asked: string) => { value: string; name: string } | string,
): SwitchPlan | string {
  if (asked.model === undefined && asked.account === undefined && asked.effort === undefined)
    return "Say what to switch: a model, an account, an effort — or any of them together. list_accounts shows what there is.";
  let model: { value: string; name: string } | undefined;
  if (asked.model !== undefined) {
    const found = findModel(asked.model);
    if (typeof found === "string") return found;
    model = found;
  }
  const now = model?.value ?? chatModel(ctx, chat);
  const harness = harnessOfModel(ctx, now);
  let account: SwitchPlan["account"];
  if (asked.account !== undefined) {
    const found = accountNamed(asked.account);
    if (!found)
      return `No account "${asked.account}" is set up in ruri. list_accounts shows every one; only the user can add or sign in to one.`;
    if (found.signedIn === false)
      return `${found.name} isn't signed in, so nothing can run on it. Only the user can sign it in (Settings → Accounts). Pick another: list_accounts shows them.`;
    if (!isAccountProvider(harness))
      return `${modelName(ctx, now)} runs on ${harnessLabel(harness)}, which has no accounts to pick: leave the account out, or pick a ${harnessLabel(found.provider)} model with it.`;
    if (found.provider !== harness)
      return `${found.name} is a ${harnessLabel(found.provider)} account, and ${modelName(ctx, now)} runs on ${harnessLabel(harness)}: pick a model of its harness with it, or an account of ${harnessLabel(harness)}'s.`;
    account = { provider: found.provider, id: found.id };
  }
  if (asked.effort !== undefined) {
    const levels =
      ctx.models
        .allModels()
        .find((m) => m.value === now)
        ?.reasoningEfforts?.map((e) => e.value) ?? [];
    if (!levels.includes(asked.effort))
      return levels.length
        ? `${modelName(ctx, now)} takes effort ${levels.join(", ")} — not "${asked.effort}".`
        : `${modelName(ctx, now)} has no effort levels: leave effort out.`;
  }
  const said = [
    ...(model ? [model.name] : []),
    ...(asked.effort !== undefined ? [`${asked.effort} effort`] : []),
    ...(account ? [`the ${accountName(account.id)} account`] : []),
  ];
  return {
    ...(model ? { model: model.value } : {}),
    ...(asked.effort !== undefined ? { effort: asked.effort } : {}),
    ...(account ? { account } : {}),
    words: said.join(", on "),
  };
}

/**
 * Make a switch worked out by planSwitch. The model and level land once a
 * running turn is over (the session waits for idle); a new account needs a
 * new process, so the chat's own is retired as soon as it is idle and the
 * next prompt starts one on that account, resuming the conversation there.
 * A queue standing by because the chat hit a limit moves again: the limit
 * was the old account's or model's.
 */
export function applySwitch(ctx: ServerContext, chat: string, plan: SwitchPlan): string | undefined {
  if (plan.model !== undefined || plan.effort !== undefined) {
    const done = setChatModel(ctx, chat, {
      ...(plan.model !== undefined ? { model: plan.model } : {}),
      ...(plan.effort !== undefined ? { effort: plan.effort } : {}),
    });
    if (!done.ok) return done.error;
  }
  if (plan.account) {
    const before = chatAccount(ctx, chat, plan.account.provider);
    if (!setChatAccount(ctx, chat, plan.account.provider, plan.account.id))
      return "That account isn't here any more.";
    if (before !== plan.account.id) ctx.manager.retire(chat);
  }
  if (ctx.queues.held.get(chat)?.by === "limit") ctx.queues.releaseQueue(chat);
  return undefined;
}

/**
 * What a message's sender is handed when the turn it started stopped on a
 * usage limit: which model and account hit it, when it lifts, and the
 * accounts with room now — then how to get it done without the user.
 * `via`: how the sender talks to ruri, its tools or HTTP.
 */
export function limitWords(
  ctx: ServerContext,
  chat: string,
  who: string,
  error: string | undefined,
  resetsAt: number | undefined,
  via: "tool" | "http",
  now = Date.now(),
): string {
  const model = chatModel(ctx, chat);
  const harness = harnessOfModel(ctx, model);
  const account = chatAccount(ctx, chat, harness);
  const lines = [
    `${who}'s turn on your message failed: it hit a usage limit${error ? ` ("${error.replace(/\.$/, "")}")` : ""}.`,
    `It runs ${modelName(ctx, model)} ("${model}")${account ? ` on the ${accountName(account)} account ("${account}")` : ""}; that limit lifts ${resetsAt ? whenWords(resetsAt, now) : "when its window resets (it didn't say when)"}.`,
  ];
  if (isAccountProvider(harness)) {
    const catalogModel = ctx.models.allModels().find((m) => m.value === model);
    const room = accountInfos()
      .filter((a) => a.provider === harness && a.signedIn !== false)
      .map((a) => ({ a, limits: limitsOf(ctx, harness, a.id) }))
      .filter(({ a, limits }) => a.id !== account && roomFor(limits, catalogModel ?? model));
    const currentLimits = account ? limitsOf(ctx, harness, account) : undefined;
    const scoped = spent(currentLimits).scoped;
    const hitGroup = matchingUsageGroup(currentLimits, model, catalogModel?.displayName);
    const otherGroup =
      hitGroup &&
      currentLimits?.groups?.find(
        (g) => g.id !== hitGroup.id && (g.fiveHour ?? 0) < FULL && (g.weekly ?? 0) < FULL,
      );
    lines.push(
      room.length > 0
        ? `Accounts with room for it now: ${room.map(({ a, limits }) => `${a.name} ("${a.id}": ${limitsWords(limits, now)})`).join("; ")}.`
        : `No other ${harnessLabel(harness)} account has room for it as far as ruri can tell.`,
    );
    if (scoped)
      lines.push(`Only its weekly ${scoped} window is spent: another model on the same account runs.`);
    if (otherGroup)
      lines.push(
        `Only its ${hitGroup.name} pool is spent: models in ${otherGroup.name} still have room on this account.`,
      );
  }
  const handle = ctx.talk.handleOf(chat);
  lines.push(
    via === "tool"
      ? `To get it done now, put it on one with room — set_chat_model with to "${handle}" and an account, a model, or both (list_accounts shows them all) — then send your message again. Or tell the user it waits until the limit lifts.`
      : `To get it done now, put it on one with room — {"do": "switch", "to": "${handle}", "account": "...", "model": "..."} ({"do": "accounts"} shows them all) — then send your message again. Or tell the user it waits until the limit lifts.`,
  );
  return lines.join("\n");
}
