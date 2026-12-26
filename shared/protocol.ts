/** Types (and the one shared constant) between the ruri server and the web UI. */
import type { SidebarLayout } from "./sidebar.js";

/** The pseudo-project id of the Home view — the workspace-manager agent. */
export const HOME_ID = "home";

/** How many of a channel's latest events the connect snapshot carries, and
 *  how many the window keeps of a chat it is not showing. */
export const TRANSCRIPT_TAIL = 12;

/** The most events the Home chat keeps. It is ephemeral anyway, and an
 *  orchestrator's long history is exactly what nobody scrolls back through. */
export const HOME_TRANSCRIPT_MAX = 50;

/**
 * The newest `max` events, cut where a turn starts when one does — so the
 * list opens on a prompt rather than halfway through somebody's reply. A
 * single turn longer than `max` is simply cut at `max`.
 */
export function keepRecent<T extends { kind: string }>(events: T[], max: number): T[] {
  if (events.length <= max) return events;
  let cut = events.length - max;
  const start = events.findIndex((e, i) => i >= cut && (e.kind === "user" || e.kind === "compaction"));
  if (start !== -1) cut = start;
  return events.slice(cut);
}

/**
 * What an unset model means before any catalog has been read: Claude
 * Code's own alias for the model it recommends. ruri names no model of its
 * own — the default is the one crowned in Settings, else the one the
 * catalog marks as its default (shared/modelLine.ts catalogDefault), kept
 * from the last time it was read — so this stands only for the first
 * seconds of a first launch.
 */
export const HARNESS_DEFAULT_MODEL = "default";

/** The model that keeps the projects' memory until the user hands the
 *  role to another (server/smallmodel.ts memoryModel). */
export const DEFAULT_MEMORY_MODEL = "sonnet";

/** The two roles a starred model can hold: the small-tasks model (notes,
 *  titles, splitting, the tracker) and the default new chats start on. */
export type ModelRole = "small" | "default" | "memory";

/**
 * One live coding session inside a project. Transcripts, statuses,
 * drafts, summaries, and tracker items are keyed by the session id (the
 * protocol's `projectId` fields carry session ids for project sessions).
 *
 * A project is a team (server/team.ts): its lead — always its first
 * session — is the one chat the user sees and talks to, and every other
 * session is a member the lead hands work to, out of the sidebar, asleep
 * between jobs — but one: its liaison, a second lead out of the user's
 * sight that other projects' agents reach, made the first time one writes.
 */
export interface SessionInfo {
  id: string;
  /** What it goes by: a lead is "Lead"; a member's is its name on the
   *  team, given when it joined (and changed by the lead). */
  title?: string;
  /** The project's lead: the chat the user talks to. */
  lead?: boolean;
  /** The project's liaison: the lead other projects' agents talk to. Not
   *  a member, never in the sidebar; it hands work to the same team. */
  liaison?: boolean;
  /** A member's duty: what part of the project it looks after, in the
   *  lead's words. */
  duty?: string;
  /** The layer sheets a member owns (their handles), when the project has
   *  a layered stack. */
  layers?: string[];
  /** This chat's own model, effort and permission mode. Unset means the
   *  project's — which is only ever what a NEW chat starts on: picking one
   *  in a chat sets it here, for this chat, and never reaches another. */
  model?: string;
  permissionMode?: PermissionMode;
  effort?: string;
  /** A /btw side chat from before that was taken out: kept on file but
   *  out of every list — never the lead, never a member. */
  side?: boolean;
  /** Put away by the user in Sessions mode: out of the project's list
   *  (kept under "archived"), its transcript untouched. */
  archived?: boolean;
  /** Watched by midna (set_chat_watch): its project's idle and blocked
   *  events go to midna's own hook when this chat is in them. midna hears
   *  of no chat it hasn't asked about. */
  watched?: true;
  /** This chat's own account per harness, over its project's
   *  (Project.accounts): unset follows the project, whatever it is put on
   *  later. Read at every start (server/accounts.ts channelAccounts). */
  accounts?: Partial<Record<AccountProvider, string>>;
}

/** The pref that switches a project between a list of chats ("sessions",
 *  the default) and a lead with a team ("team"). */
export const SESSIONS_MODE_PREF = "ruri-sessions-mode";

/** The pref that has sessions hold UI work to the user's design taste
 *  through gusteau ("on"); off when unset (server/gusteau.ts). */
export const GUSTEAU_PREF = "ruri-gusteau";
/** The pref that puts mycelium under the component library ("on") — for
 *  every project that doesn't say for itself (Project.mycelium): entries
 *  tied to their root in the code, shown and rendered from it; off when
 *  unset (server/mycelium.ts). */
export const MYCELIUM_PREF = "ruri-mycelium";
/** Whether a component's root (`file#Symbol`) is one a browser can render:
 *  mycelium's playground shows React, and says of Go and SwiftUI that it
 *  can't. */
export function rendersLive(root: string | undefined): boolean {
  if (!root) return false;
  const at = root.lastIndexOf("#");
  return /\.(tsx|jsx|ts|js|mjs)$/i.test(at < 0 ? root : root.slice(0, at));
}
/** Long prompts cut into tasks and sent one at a time, unless "off". */
export const SPLIT_PREF = "ruri-split-long-prompts";

export type PermissionMode = "default" | "acceptEdits" | "plan" | "bypassPermissions";

/** What can be done to a member: its running turn stopped, its process
 *  closed (the conversation kept), its conversation compacted, refreshed (a
 *  fresh session that keeps only its name, duty and layers — "clear" is the
 *  old name for it), or the member retired. */
export type TeamAction = "stop" | "restart" | "compact" | "refresh" | "clear" | "retire";

/** Reasoning-effort levels, yagami's shared vocabulary: Claude takes them
 *  natively, Codex maps them to model_reasoning_effort; harnesses without
 *  the knob ignore them. */
export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;

/** The effort a session runs at when none is picked and no default has
 *  been chosen in Settings (set_default_effort): no ambiguous "default"
 *  entry — unset simply means the default, and the default means this. */
export const DEFAULT_EFFORT = "xhigh";

/** Whether a word names a reasoning effort a chat can be set to. */
export function isEffort(value: string | undefined): value is (typeof EFFORT_LEVELS)[number] {
  return (EFFORT_LEVELS as readonly string[]).includes(value ?? "");
}

/** The permission mode a project's sessions run in when it hasn't picked
 *  one. Like DEFAULT_MODEL and DEFAULT_EFFORT, unset simply means this —
 *  and here that is Bypass: ruri is a workspace you drive, and being asked
 *  to approve every read is not what it's for. "Ask first" is one pick away
 *  in the composer for a project that wants it. */
export const DEFAULT_PERMISSION_MODE: PermissionMode = "bypassPermissions";

export interface Project {
  id: string;
  name: string;
  path: string;
  /** What a new member of its team starts on — the last pick made in the
   *  lead's composer, or for a member. A session that has picked its own
   *  carries it on itself (SessionInfo); these are the fallback, never an
   *  override. */
  model?: string;
  /** Permission mode a new member starts in (DEFAULT_PERMISSION_MODE when unset). */
  permissionMode?: PermissionMode;
  /** Reasoning effort a new member starts at (EFFORT_LEVELS);
   *  DEFAULT_EFFORT (xhigh) when unset. */
  effort?: string;
  /** Bookmarked: a filled star on its row, and what rapid fire's "starred
   *  only" keeps. Where it stands in the sidebar is the layout's to say
   *  (shared/sidebar.ts), not the star's. */
  starred?: boolean;
  /** Tucked away: out of the sidebar, rapid fire, the switcher and the
   *  projects board, but still open — its team and transcripts intact —
   *  and one click (or the Home agent) brings it back. */
  hidden?: boolean;
  /** Not a project of the user's but a sidebar folder's agent: the chat
   *  that minds every project in that folder (server/folderAgents.ts),
   *  by the folder's id. Always hidden, never in the sidebar's layout;
   *  opened from the folder's row. */
  folderAgent?: string;
  /** A folder's agent the user asked to be told when a project in its
   *  folder finishes or gets stuck — never told otherwise. */
  folderWatch?: boolean;
  /** Its teammates are charters run as workers: each job a fresh session
   *  and a task on the project's list (server/workers.ts). Set when the
   *  project switches; false only when switched back by hand. */
  workers?: boolean;
  /** Which account each harness spends from, by provider (accountPick):
   *  an AccountInfo id, its provider's default (DEFAULT_ACCOUNTS) when
   *  unset. Read at every spawn, so a change reaches the next one and leaves
   *  a running session alone (server/accounts.ts). */
  accounts?: Partial<Record<AccountProvider, string>>;
  /** The Claude account, as projects said it before any provider had one
   *  of its own: read, never written (accounts.claude is). */
  account?: string;
  /** Live components for this project, said for itself: on or off whatever
   *  the setting in Settings says. Unset, it follows the setting
   *  (liveComponentsFor; server/mycelium.ts). It is the project's, so it
   *  holds for every chat in it — the library is one per project. */
  mycelium?: "on" | "off";
  /** Its lead first, then the members of its team. */
  sessions: SessionInfo[];
}

/** Whether mycelium is under a project's component library: the project's
 *  own word when it has one, else the setting (MYCELIUM_PREF). */
export function liveComponentsFor(
  project: Pick<Project, "mycelium"> | undefined,
  setting: string | null | undefined,
): boolean {
  return project?.mycelium ? project.mycelium === "on" : setting === "on";
}

/**
 * The harnesses that have a sign-in ruri tracks and manages. Claude Code
 * (CLAUDE_CONFIG_DIR) and Codex (CODEX_HOME) support multiple accounts side by
 * side on one machine; Antigravity tracks its single machine sign-in (`agy`).
 */
export type AccountProvider = "claude" | "codex" | "antigravity";
export const ACCOUNT_PROVIDERS: readonly AccountProvider[] = ["claude", "codex", "antigravity"];
/** Harnesses whose CLI supports multiple side-by-side sign-in folders. */
export const MULTI_ACCOUNT_PROVIDERS: readonly AccountProvider[] = ["claude", "codex"];

/** What a project runs each harness on until it says otherwise: each harness's
 *  own default sign-in, as ruri itself was started with it. */
export const DEFAULT_ACCOUNTS: Readonly<Record<AccountProvider, string>> = {
  claude: "work",
  codex: "codex",
  antigravity: "antigravity",
};
export const DEFAULT_CLAUDE_ACCOUNT = DEFAULT_ACCOUNTS.claude;

export function isAccountProvider(provider: string | undefined): provider is AccountProvider {
  return provider === "claude" || provider === "codex" || provider === "antigravity";
}

export function supportsMultipleAccounts(provider: string | undefined): boolean {
  return provider === "claude" || provider === "codex";
}

/** Human-readable display names for known coding harnesses. */
export const HARNESS_LABELS: Readonly<Record<string, string>> = {
  claude: "Claude",
  "claude-acp": "Claude",
  codex: "Codex",
  "codex-acp": "Codex",
  antigravity: "Antigravity",
  opencode: "OpenCode",
  gemini: "Gemini",
  goose: "Goose",
  qwen: "Qwen",
  kimi: "Kimi",
  grok: "Grok",
  cursor: "Cursor",
  copilot: "Copilot",
  kilo: "Kilo",
  cline: "Cline",
  auggie: "Auggie",
  amp: "Amp",
  droid: "Droid",
};

/** Display name for any harness id ("claude" → "Claude", "antigravity" → "Antigravity"). */
export function harnessLabel(provider: string): string {
  const known = HARNESS_LABELS[provider];
  if (known) return known;
  return provider ? provider.charAt(0).toUpperCase() + provider.slice(1) : "Claude";
}

/** Which harness a model value belongs to: catalog first, else its `provider:`
 *  prefix or bare harness id, else "claude". Never defaults an unlisted
 *  prefixed model to Claude. */
export function providerOfModel(
  model: string | undefined,
  models?: readonly Pick<ModelChoice, "value" | "provider">[],
): string {
  if (!model) return "claude";
  const listed = models?.find((m) => m.value === model);
  if (listed) return listed.provider ?? "claude";
  const colon = model.indexOf(":");
  if (colon > 0) return model.slice(0, colon);
  if (model in HARNESS_LABELS && model !== "claude") return model;
  return "claude";
}

/**
 * One sign-in, as the Accounts page and the account chip show it. "work",
 * "personal" and "codex" are built in (renamed, and any but a harness's
 * default — DEFAULT_ACCOUNTS — taken off the list, its folder kept); any
 * others are the user's own, each with a folder of its own.
 */
export interface AccountInfo {
  id: string;
  /** What the user calls it. */
  name: string;
  provider: AccountProvider;
  /** The folder its sign-in lives in, on the machine ruri runs on. */
  dir: string;
  builtIn?: boolean;
  /** Whether it is signed in — unset until it has been looked at. */
  signedIn?: boolean;
  /** Who it is signed in as: an email, when the harness says. */
  who?: string;
  /** Its plan: "max", "pro", "plus"… */
  plan?: string;
  /** The organization it signs in under, when it has one. */
  org?: string;
  /** Where its limit windows sit in `usage` (usageKey). */
  usage: string;
}

/** The account a project says it runs a harness on — its pick for that
 *  provider, the Claude pick from before there were others, else the
 *  default. Whether that account still exists is the caller's to check
 *  (server/accounts.ts accountOf; the web's channelAccount). */
export function accountPick(
  project: Pick<Project, "account" | "accounts"> | HomeSettings | undefined | null,
  provider: AccountProvider,
): string {
  const legacy = provider === "claude" && project && "account" in project ? project.account : undefined;
  return project?.accounts?.[provider] || legacy || DEFAULT_ACCOUNTS[provider];
}

/**
 * Where a harness's limit windows sit in `usage`: under its provider id for
 * its default account, as ever — so a client that knows nothing of accounts
 * reads the one it always did — "claude-personal" for the personal one, as
 * before, and `<provider>:<id>` for any other.
 */
export function usageKey(provider: string, account?: string): string {
  if (!isAccountProvider(provider) || !account || account === DEFAULT_ACCOUNTS[provider]) return provider;
  if (provider === "claude" && account === "personal") return "claude-personal";
  return `${provider}:${account}`;
}

/** A project's lead: the session marked so, else its first — never its
 *  liaison, which is never marked lead and never the user's chat. */
export function leadOf(project: Pick<Project, "sessions">): SessionInfo | undefined {
  return (
    project.sessions.find((session) => session.lead && !session.liaison) ??
    project.sessions.find((session) => !session.liaison && !session.side)
  );
}

/** Whether a session is one of its project's members, not its lead or
 *  its liaison. */
export function isMember(project: Pick<Project, "sessions">, sessionId: string): boolean {
  return (
    leadOf(project)?.id !== sessionId &&
    project.sessions.some((session) => session.id === sessionId && !session.liaison && !session.side)
  );
}

/** A project's liaison, once an outside agent has written to it. */
export function liaisonOf(project: Pick<Project, "sessions">): SessionInfo | undefined {
  return project.sessions.find((session) => session.liaison);
}

/** How a member stands right now, as the team page shows it. */
export type MemberState =
  /** No process: it costs nothing, and the next message wakes it. */
  | "asleep"
  /** Its process is up between turns, about to close. */
  | "idle"
  | "working"
  /** In a turn, but holding on an answer from another agent. */
  | "waiting"
  /** Something for it is waiting on a free slot (TeamBudget: only ever
   *  with RURI_TEAM_MAX set). */
  | "queued"
  /** Waiting on the user at a card. */
  | "permission";

/** One member of a project's team, for the team page. */
export interface TeamMember {
  id: string;
  name: string;
  duty: string;
  layers: string[];
  model: string;
  state: MemberState;
  /** How full its context is, when a turn has reported it. */
  context?: ContextUsage;
  /** When its last turn ended (epoch ms). */
  lastActive?: number;
  /** Its exchanges so far. */
  exchanges: number;
  /** The start of the last thing it said. */
  lastWords?: string;
}

/** A message in flight, for the team page: the chat at its other end,
 *  when it went, and how it starts. */
export interface TeamLetter {
  /** The other end: "project · title", or its title alone in this
   *  project. */
  who: string;
  ts: number;
  text: string;
}

/** A project's liaison, for the team page: how it stands, as a member
 *  does, what it is doing in words, and the messages it is answering and
 *  waiting on. */
export interface TeamLiaison extends Omit<TeamMember, "name" | "duty" | "layers"> {
  /** What it is doing right now, as list_agents says it. */
  doing: string;
  /** Messages from other projects' agents it owes an answer to. */
  answering: TeamLetter[];
  /** Messages it has handed on and is waiting on the answers to. */
  waitingOn: TeamLetter[];
}

/**
 * Members at work across ruri. Every member may work at once; only the
 * user's RURI_TEAM_MAX, when set, caps them (server/team.ts).
 */
export interface TeamBudget {
  /** Members at work now (not counting ones holding on an answer). */
  atWork: number;
  /** Members waiting on a slot, oldest first (their chat ids) — only ever
   *  with a cap. */
  waiting: string[];
  /** The most that may work at once, when RURI_TEAM_MAX sets it; unset,
   *  there is no limit. */
  cap?: number;
}

export type ProjectStatus = "idle" | "working" | "permission" | "error";

/** A model in the device-wide catalog. Claude models are bare ids; other
 *  harnesses use yagami's "provider:model" convention. */
export interface ModelChoice {
  value: string;
  /** The model's own name, no provider prefix ("Opus", "GPT-5.6-Sol"). */
  displayName: string;
  /** Provider id when the model belongs to a non-Claude harness. */
  provider?: string;
  /** Human name of that harness ("Codex CLI"), for tags and placeholders. */
  providerLabel?: string;
  /**
   * The harness runs this model as a real agentic session, so it has an
   * approval flow ruri can drive — which is what decides whether the
   * permission-mode dropdown means anything. Claude models leave it unset;
   * they always have one.
   */
  agentic?: boolean;
  /**
   * Set when the model runs on this machine rather than at a provider: the
   * name of what serves it ("Ollama"). No account, no limits and no cost —
   * and only as fast and as able as the machine and the model are.
   */
  local?: string;
  /** Reasoning levels this exact model reports, not a global provider guess. */
  reasoningEfforts?: Array<{ value: string; description?: string }>;
  defaultEffort?: string;
  inputModalities?: string[];
  supportsAdaptiveThinking?: boolean;
  supportsFastMode?: boolean;
  supportsAutoMode?: boolean;
  supportsPersonality?: boolean;
  multiAgent?: string;
  serviceTiers?: Array<{ value: string; label: string; description?: string }>;
  defaultServiceTier?: string;
  providerDefault?: boolean;
}

/** A file attached to a prompt — image, video, or any other file (pdf,
 *  text, source, …); "file" kinds are saved to disk and read via tools. */
export interface Attachment {
  id: string;
  kind: "image" | "video" | "file";
  mediaType: string;
  name: string;
  /** Marker number as shown in the prompt text ([image #2] → 2). */
  n: number;
  /** Streaming URL once the server stored it (/uploads/…). */
  url?: string;
  /** The boxes drawn on an image, kept with it so a prompt that comes back
   *  to the composer (a rewind) brings its regions back too. */
  regions?: DraftRegion[];
}

/** The picture types every harness's model takes as they are. Any other
 *  image (an SVG, a BMP, an AVIF, …) is shown to it as a PNG drawn by the
 *  composer — see `AttachmentUpload.picture`. */
export const MODEL_IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Wire form when sending: base64 payload plus optional region annotations. */
export interface AttachmentUpload extends Omit<Attachment, "regions"> {
  data: string;
  /** A PNG of an image whose own type the model cannot take (base64): the
   *  model is shown this, and handed the original's path to open. */
  picture?: string;
  /** Region crops of an image, each numbered as the prompt's [region #n]
   *  names it (the crop carries that number drawn on it). `rect` is the box
   *  itself, in fractions of the image, so the archive can hand it back. */
  regions?: Array<{ n: number; data: string; mediaType: string; rect?: Omit<DraftRegion, "n"> }>;
}

/** A box the user drew on a composer image, in fractions of it, with the
 *  number the prompt refers to it by. */
export interface DraftRegion {
  x: number;
  y: number;
  w: number;
  h: number;
  n: number;
}

/** An attachment parked in a composer, stored like any other upload — the
 *  marker number and the drawn regions ride along so the strip comes back
 *  exactly as it was left. */
export interface DraftAttachment extends Attachment {
  regions?: DraftRegion[];
}

/** Wire form when saving a draft: bytes only for what the server does not
 *  already hold, so a keystroke re-sends metadata and not a video. */
export interface DraftAttachmentUpload extends Attachment {
  data?: string;
  regions?: DraftRegion[];
}

/** A channel's unsent prompt: the text and whatever is clipped to it. */
export interface ComposerDraftState {
  text: string;
  attachments?: DraftAttachment[];
}

/** Tick state of a tracker item: open → liked (check) → rejected (x) → open. */
export type TrackerStatus = "open" | "liked" | "rejected";

/** One entry on the feature/prompt tracker checklist. */
export interface TrackerItem {
  id: string;
  text: string;
  note: string;
  status: TrackerStatus;
  /** "auto" = extracted from a turn by the small model; "manual" = user-added. */
  source: "auto" | "manual";
  /** Prompt (user-event id) this item was split from, when auto — the item
   *  follows its prompt: a rewind/edit that discards the prompt takes the
   *  item with it, and the edited prompt re-extracts fresh ones. */
  turnId?: string;
  /** Marked needs-work in a past review — shown pinned with a repeat mark. */
  repeat?: boolean;
  /** Files pasted into the note — referenced by path in the review prompt. */
  attachments?: Attachment[];
  ts: number;
}

/**
 * One line on a project's ideas board — a want, not a task. Nothing writes
 * these but the user: the board is where a thought goes so it stops taking
 * up room, and it stays there until it's done or it's dropped.
 *
 * Ideas are keyed by PROJECT id, not by session — an idea belongs to the
 * thing being built, not to whichever chat happened to be open.
 */
export interface Idea {
  id: string;
  /** In the user's words — as many lines as it takes, with an [image #n]
   *  marker wherever a picture was put in. */
  text: string;
  done: boolean;
  ts: number;
  /** Pictures (or any file) clipped to it, stored like a prompt's; the arrow
   *  hands them to the composer along with the words. */
  attachments?: Attachment[];
}

/** Where an unsent idea waits: the composer-draft store, under this key
 *  rather than a channel id — so it outlives leaving the page, and a
 *  relaunch, the way a half-written prompt does. */
export function ideaDraftKey(projectId: string): string {
  return `idea:${projectId}`;
}

/**
 * One piece of a project's interface in its component library: the words
 * the user actually uses for it, the handle the library knows it by, its
 * code, and what it looks like.
 *
 * The point is the gap between "the dragon gauges" and
 * `web/src/components/Dragon.tsx` — the user names things by what they see
 * — and, past that, a library the agents build up and draw from: each
 * entry can be looked up (`ruri search`), read (`ruri show`), and copied
 * into place (`ruri add`), shadcn-style. ruri writes the library into the
 * project as `.ruri/components.md` for any harness to read, as a skill for
 * Claude, and hands the matching entries to the model alongside a prompt
 * that names one. Interface only: screens, panels, controls — never the
 * backend. Keyed by PROJECT id; every project has its own library.
 */
/* ── the design sheet (mycelium's: `myc sheet --json`, /api/sheet) ──── */

/** What the user says of an item on the design sheet. */
export type DesignVerdict = "approve" | "change" | "discuss";
/** The sheet's levels, smallest first; an item with none is unsorted. */
export const DESIGN_LEVELS = ["atom", "molecule", "organism", "template", "page"] as const;
export type DesignLevel = (typeof DESIGN_LEVELS)[number];

/** One message in an item's thread: the user's ("you") or an agent's.
 *  `images` are data URLs, or names the playground serves at
 *  /api/design/shot?name=. */
export interface DesignNote {
  author: string;
  text: string;
  at: string;
  images?: string[];
}

/** A component on the sheet, as mycelium hands it over. */
export interface DesignItem {
  slug: string;
  name: string;
  note: string;
  level: DesignLevel | null;
  kind?: string;
  status: string;
  /** Where the playground renders it (`/c/<slug>`), when a browser can. */
  render?: string;
  /** Why it doesn't render, when it doesn't. */
  why?: string;
  examples: string[];
  verdict: DesignVerdict | null;
  thread: DesignNote[];
  /** The version the user last approved. */
  approved?: { snapshot: string; at: string };
  /** What changed since then, and where the approved version renders. */
  changed?: { own: string[]; other: string[]; before?: string };
}

/** One group of the project's design tokens. */
export interface DesignTokenGroup {
  id: string;
  title: string;
  tokens: Array<{ name: string; value: string }>;
  verdict: DesignVerdict | null;
  thread: DesignNote[];
}

export interface DesignSheet {
  name: string;
  levels: Array<{ level: DesignLevel; title: string }>;
  tokens: DesignTokenGroup[];
  items: DesignItem[];
  /** Components in the code that aren't on the sheet yet. */
  inbox: Array<{ file: string; symbol: string; kind: string; suggested: string }>;
}

export interface NamedComponent {
  id: string;
  /** What the user calls it. */
  name: string;
  /** The library's handle for it — `ruri add peek-band` — kebab-case and
   *  unique in its project. Made from the name when it arrives. */
  slug: string;
  /** Other names that mean the same thing. */
  aliases: string[];
  /** Its own code: the files `ruri add` copies and the page shows, as
   *  repo-relative paths ("web/src/components/Dragon.tsx"). */
  files: string[];
  /** The declaration it starts from, as `file#Symbol`
   *  ("web/src/components/Dragon.tsx#DragonGauge"). With mycelium under the
   *  library (server/mycelium.ts) its files are traced from here, it is
   *  followed through renames and moves, and it is rendered from here. */
  root?: string;
  /** Its root is nowhere in the code any more, and nothing like it was
   *  found: the entry points at code that is gone. */
  orphaned?: true;
  /** Other places it reaches into — shared styles, the screen it sits on,
   *  the server side of it — optionally with a line ("styles.css:2864").
   *  Shown and read, never copied. */
  uses?: string[];
  /** Words to find it by beyond its name ("dialog", "nav", "animation"). */
  tags?: string[];
  /** Packages its code needs, which `ruri add` names for installing. */
  deps?: string[];
  /** Where `ruri add` has put copies of it, repo-relative. */
  installs?: string[];
  /** Anything else the model should know before touching it. */
  note: string;
  /** What it looks like — newest first: the first is the picture. */
  shots: Attachment[];
  /** When its picture was last known to show it as it is: set when one is
   *  added, and when a review of a change finds its look untouched. */
  shotAt?: number;
  /** When its note was last known to hold: written, or reviewed. */
  noteAt?: number;
  /** The last change seen to its own files — a turn that edited them, or
   *  git's last commit to them. Later than `shotAt`, the picture is out of
   *  date; later than `noteAt`, the note may be (componentStale). */
  changedAt?: number;
  /**
   * A CSS selector that finds it in the running app. Written down by
   * whoever read the source — a class name in the JSX is one — and it is
   * what lets ruri take its picture without anyone opening the app: load
   * the project, find this, capture that rectangle. See server/shots.ts.
   */
  selector?: string;
  /** The path to load before looking for the selector ("/settings"). */
  route?: string;
  /** Selectors to click first, when it takes a click to bring it on screen. */
  clicks?: string[];
  /**
   * How new it is, and therefore whether it wears a star: "just" = named
   * during the prompt that has only now run, "still" = new since you last
   * looked, but from an earlier prompt. Absent once you've seen it.
   */
  star?: "just" | "still";
  /** The repo sweep found this one, rather than a session naming it as it
   *  built it — so the name is a guess until the user corrects it. */
  found?: boolean;
  /** The user gave it this name or kept it: answered its naming card, or
   *  renamed it on the page. Absent, an agent (or the sweep) chose it. */
  confirmed?: true;
  /** Its own files that are nowhere — not in the project, not in any of its
   *  worktrees — and that git can't follow to a new name. */
  missing?: string[];
  /** What its own code said (a hash of its files) when its picture, and its
   *  note, were last known to show it — how `changedAt` is decided, and
   *  why a merge of a branch that re-took the picture is not a change.
   *  `seenSig` is the code the current `changedAt` was stamped for. */
  shotSig?: string;
  noteSig?: string;
  seenSig?: string;
  /** The worktree its picture or note was last filed from, while that work
   *  isn't in the project yet: measured against that checkout, it isn't
   *  out of date for being ahead of the project's own folder. */
  filedIn?: string;
  /** For each place it reaches at a line ("styles.css:2864"), the text on
   *  that line — so the line is found again when the file moves under it. */
  anchors?: Record<string, string>;
  ts: number;
  /** When the entry last changed. */
  updated?: number;
}

/** Whether a component's picture and note have fallen behind its code. A
 *  picture-less entry is not stale — it is missing one, which is its own
 *  thing on the page. */
export function componentStale(item: NamedComponent): { picture: boolean; note: boolean } {
  const changed = item.changedAt ?? 0;
  return {
    picture: item.shots.length > 0 && changed > (item.shotAt ?? 0),
    note: changed > (item.noteAt ?? item.ts),
  };
}

/** One layer of a project's stack, top (what a person touches) to bottom.
 *  The stack is the index every session is shown; each layer with code of
 *  its own has a sheet behind it (LayerSheet), read when the work is in it. */
export interface StackLayer {
  name: string;
  /** The technologies, and what the layer does. */
  what: string;
  /** Its folder or files, when it has them. */
  where?: string;
  /** Its handle — the name of its sheet (`.ruri/layers/<slug>.md`) and what
   *  `ruri layer <slug>` takes. Made from the name when it arrives. */
  slug?: string;
  /** The repo-relative folders and files it owns ("server/bridge.ts",
   *  "web/src/") — how a changed file finds the layer whose sheet it moves. */
  paths?: string[];
}

/**
 * One layer's own architecture sheet: what a session about to work in that
 * part of the project needs, and nothing about the rest. Short on purpose —
 * a project grows by gaining layers, not by its sheets growing — and
 * written into the project as `.ruri/layers/<slug>.md`.
 */
export interface LayerSheet {
  /** What the layer is and does, and how it's built: a short paragraph. */
  summary: string;
  /** Where to change what, inside this layer. */
  map: ConceptPlace[];
  /** How work moves through it: its own paths, part to part. */
  flows: SystemFlow[];
  /** Its key files, "path — what it is for". */
  files: string[];
  /** The traps and rules of working in it. */
  rules: string[];
  /** The other layers it talks to, and how: "wire contract — every message is typed in shared/protocol.ts". */
  edges: string[];
  /** When it was last written or folded. */
  updated?: number;
  /** Who wrote it last, and when — what the page says under it. */
  stamp?: SheetStamp;
}

/**
 * Who last changed a sheet (the index, or one layer's): a read of the repo,
 * the small model folding finished turns into it, a session that worked
 * there and put right what its work changed (`ruri layer <slug> set …`), or
 * the user on the page. `chat` is the session's chat, when it was one.
 */
export interface SheetStamp {
  at: number;
  by: "repo" | "model" | "agent" | "user";
  chat?: string;
}

/**
 * What a layer owns, short enough for a line of the stack: its folders,
 * and the folders its own files sit in, then how many files — "web/src/,
 * web/src/lib/ · 24 files". The whole list is the layer's own sheet's.
 */
export function ownsSummary(paths: string[]): string {
  const folders: string[] = [];
  let files = 0;
  for (const p of paths) {
    const folder = p.endsWith("/") ? p : p.includes("/") ? `${p.slice(0, p.lastIndexOf("/") + 1)}` : "./";
    if (!p.endsWith("/")) files += 1;
    if (!folders.includes(folder)) folders.push(folder);
  }
  if (files === 0) return folders.join(", ");
  if (paths.length === 1) return paths[0]!;
  const shown = folders.slice(0, 3).join(", ") + (folders.length > 3 ? ` +${folders.length - 3}` : "");
  return `${shown} · ${files} file${files === 1 ? "" : "s"}`;
}

/** A layer sheet's lists the user may correct line by line. */
export type LayerSection = "map" | "files" | "rules" | "edges";

/** Every part of a layer's sheet a session may edit once it has read it
 *  (`ruri layer <slug> add|set|drop <section> …`) — its lists, its summary,
 *  its flows, and the paths the layer owns. */
export type LayerEditSection = LayerSection | "summary" | "flows" | "owns";

/** Every part of the index a session may edit once it has read it
 *  (`ruri architecture add|set|drop <section> …`). */
export type IndexEditSection =
  "description" | "stack" | "flows" | "where" | "run" | "conventions" | "features";

/** One path through a project — how a request, an action or data moves —
 *  as the parts it passes through, in order. */
export interface SystemFlow {
  name: string;
  steps: string[];
}

/** The exchange a line of the memory was learned from: a chat, and the
 *  prompt that opened the exchange (its event id, so a rewind that takes
 *  the exchange away takes the reference with it). */
export interface MemorySource {
  chat: string;
  turn: string;
}

/**
 * One line of a project's working memory. Who wrote it decides who may
 * change it: the small model rewrites and merges its own lines freely; an
 * agent's (`ruri note`, written by the session that did the work) and the
 * user's (typed on the architecture page) are never reworded by the model.
 */
export interface MemoryLine {
  /** Stable, so the page and `ruri forget` can name the line. */
  id: string;
  text: string;
  /** A decision's reason, a failure's cause. */
  why?: string;
  /** The day it was learned, YYYY-MM-DD, in the user's own time. */
  date?: string;
  by: "model" | "agent" | "user";
  source?: MemorySource;
  /** Kept exactly as it is, whatever later work says — the user's call. */
  pinned?: boolean;
  /** The layer it is about, by its slug: it is read with that layer's sheet
   *  (`ruri layer <slug>`) rather than by every session in catchup.md.
   *  Absent: it holds across the project. */
  layer?: string;
  /** When it came to hold, in ms: when it was added, or when it replaced
   *  the line it superseded. Its `date` is the same day, as a person says it. */
  validFrom?: number;
  /** What it rests on in the code, read when it was written or last
   *  checked — so a change under it is noticed (server/grounding.ts). */
  anchors?: MemoryAnchors;
  /** Something it rests on changed since it was written: it may no longer
   *  hold, and says so wherever it is shown, until it is checked again. */
  check?: MemoryCheck;
  /** Gathered from a turn that read web pages or an outside tool's output:
   *  kept out of what sessions read until someone confirms it, since text
   *  from outside can be written to plant a "memory". */
  quarantined?: boolean;
}

/** Why a line may no longer hold, and since when (ms). */
export interface MemoryCheck {
  reason: string;
  since: number;
  /** "stale": something it rests on moved — shown wherever it is read.
   *  "conflict": another line says otherwise — shown too. "unchecked": it
   *  names what the code doesn't show, or was never held up against git —
   *  waiting for a check, and not shown as stale. Absent: "stale". */
  kind?: "stale" | "conflict" | "unchecked";
  /** When a check of the line last looked and couldn't settle it. */
  tried?: number;
}

/**
 * What a memory line rests on, as found when it was written or last
 * checked: the commit, and each thing it names that the code can confirm —
 * a file, a symbol, a package's version, a branch, a word the project uses
 * for itself, a value set in a file. A later check compares each with what
 * is there now.
 */
export interface MemoryAnchors {
  /** HEAD, short, when they were read. */
  sha?: string;
  at: number;
  paths?: Array<{ path: string; exists: boolean }>;
  symbols?: Array<{ name: string; found: boolean }>;
  packages?: Array<{ name: string; spec?: string; file?: string }>;
  branches?: Array<{ name: string; state: "unmerged" | "merged" | "gone" | "mainline" }>;
  terms?: Array<{ term: string; present: boolean }>;
  values?: Array<{ name: string; value: string; file?: string }>;
}

/**
 * What a project's agents have learned about working on it — the part of a
 * project nobody can read off its code — kept across every chat in it and
 * written into the project as `.ruri/catchup.md`. Each part is a list of
 * short lines, each with when and where it was learned.
 */
export interface ProjectMemory {
  /** Where the work stands: in progress, just done, next. */
  now: MemoryLine[];
  /** What was decided, each with why. */
  decisions: MemoryLine[];
  /** Approaches that proved out here. */
  worked: MemoryLine[];
  /** What was tried and failed, and why. */
  failed: MemoryLine[];
  /** Traps, constraints and standing rules. */
  gotchas: MemoryLine[];
  /** Asked for and not done, put off, or known broken. */
  open: MemoryLine[];
}

export type MemoryPart = keyof ProjectMemory;

/** The shape's lists the user may correct line by line. */
export type SheetSection = "features" | "map" | "layout" | "run" | "conventions";

/** A concept a session may be asked to change, and the files it lives in —
 *  the part of the sheet that says where to go, not just what exists. */
export interface ConceptPlace {
  name: string;
  files: string[];
}

/** A memory line's source, as the page shows it: which chat, which
 *  exchange, and the ref `ruri recall show` takes. */
export interface SourceLabel {
  ref: string;
  chat: string;
  n: number;
}

/** The repo as git has it, beside the sheet — facts, not recollection. */
export interface SheetGit {
  branch: string;
  head: string;
  /** Uncommitted files. */
  dirty: number;
  /** Local branches not merged into the mainline. */
  unmerged: string[];
  /** Commits since the repo was last read for the sheet. */
  sinceRead?: number;
}

/**
 * Everything ruri knows about a project as a whole, for a model that has
 * never seen it: its shape (`.ruri/architecture.md` — what it is, the stack,
 * how the parts connect, where things are, how to run it) and its working
 * memory (`.ruri/catchup.md`). Written by the small model from reads of the
 * repo, from the chats' histories, and from turns as they finish; shown on
 * the architecture page.
 */
export interface ProjectSheet {
  /** What the project is, who it's for, the problem it solves. */
  description: string;
  /** What it can do, one capability a line. */
  features: string[];
  layers?: StackLayer[];
  flows?: SystemFlow[];
  /** An older sheet's stack, one line each — layers replace it. */
  stack?: string[];
  /** How to run, build, test and ship it. */
  run?: string[];
  /** Where things are: folders and key files and what each is for. */
  layout?: string[];
  /** Rules a session must follow, from the repo's own instructions. */
  conventions?: string[];
  /** Where to change what: concepts and the files they live in. A sheet
   *  with layer sheets keeps this in them instead, one map per layer. */
  map?: ConceptPlace[];
  /** Each layer's own sheet, by its slug. */
  layerSheets?: Record<string, LayerSheet>;
  memory?: ProjectMemory;
  /** Pinned screenshots of the main pages. */
  shots: Attachment[];
  /** When the shape last changed. */
  updated?: number;
  /** Who last changed the index, and when. */
  stamp?: SheetStamp;
  /** When the repo was last read whole for it. */
  built?: number;
  /** The commit the repo stood at when it was read. */
  builtAt?: string;
  /** How many files a layer could own when the repo was last read — a
   *  read that found too little to cut a stack from is not asked again
   *  until the project has grown well past it. */
  readFiles?: number;
  /** When the memory last changed. */
  remembered?: number;
  /** The last event of the memory's log (server/memoryLog.ts) that `memory`
   *  shows — how a launch tells a view left behind by a crash (behind the
   *  log) from one an older ruri rewrote (no number at all). */
  memorySeq?: number;
  /** When the memory was last written from the chats' histories whole. */
  recalled?: number;
}

/**
 * One of a component's files, as the library page reads it: the whole
 * file, or — when it is long, or the entry points at a line in it — the
 * stretch of it that matters, starting at `from`.
 */
export interface ComponentFile {
  /** As the entry lists it, without the line. */
  path: string;
  /** Whether it is the component's own code (`files`) or a place it
   *  reaches into (`uses`). */
  own: boolean;
  /** The line the entry points at. */
  line?: number;
  text?: string;
  /** The first line of `text` (1 when it is the whole file). */
  from?: number;
  /** How many lines the file has in all. */
  lines?: number;
  /** Not there, or not readable. */
  missing?: boolean;
}

/**
 * A credential ruri holds so the model can use it without ever reading it.
 * The value never crosses this wire — only its name, so the UI can list
 * what exists. It is kept in the ghostly vault when this machine has one,
 * and otherwise in ruri's own file under the config dir. See
 * server/secrets.ts for the two ways it reaches a command.
 */
export interface SecretMeta {
  id: string;
  /** The handle everything refers to it by: {{name}}, $RURI_SECRET_NAME. */
  name: string;
  /** The account the secret belongs to, when there is one. */
  username?: string;
  /** What it's for — shown to the user, and to the model as a hint. */
  note?: string;
  /** Whether a value is actually held (it never leaves the server). */
  hasValue: boolean;
  updated: number;
  /** Where it is kept: the ghostly vault, or (absent) ruri's own file on
   *  this machine. One in the vault keeps the name the vault gave it. */
  store?: "ghostly";
  /** The vault's owner marked it for people only: it is listed, and ghostly
   *  hands its value to no agent — so ruri holds none. */
  humanOnly?: boolean;
  /** The shared collection it is in; absent for one only the agent's own
   *  account can see. */
  collection?: string;
  /** Another of the same name answers to the handle instead of this one
   *  (the vault's, where both places hold the name). */
  shadowed?: boolean;
}

/**
 * The ghostly vault as this machine has it (server/vault.ts): whether the
 * `ghostly` command is here, whether an agent is enrolled, and whether its
 * vault answered the last time ruri asked. When it is all three, a new
 * secret is stored there instead of in ruri's own file.
 */
export interface VaultState {
  /** The `ghostly` command was found on this machine. */
  installed: boolean;
  /** `ghostly init` has been run here: this machine has an agent. */
  enrolled: boolean;
  /** The vault answered and was unlocked, the last time ruri asked. */
  ok: boolean;
  /** Why it is not usable, in ghostly's own words. */
  problem?: string;
  /** The vault's address, and the agent's account on it. */
  server?: string;
  account?: string;
  /** The collections shared with the agent — where a new secret can go. */
  collections: string[];
  /** ruri is asking the vault right now. */
  syncing: boolean;
  /** When what is listed was last read from the vault. */
  syncedAt?: number;
  /** What went wrong the last time something was saved, moved or forgotten
   *  — until the next thing that works. */
  failed?: string;
  /** The user's devices on their tailnet, and which serve a vault — once
   *  the Passwords page has looked (server/vaultFinder.ts). */
  tailnet?: VaultTailnet;
  /** Enrolling ruri with a vault, or setting ghostly up somewhere: one at
   *  a time, shown as a card until it is closed. */
  job?: VaultJob;
}

/** One of the user's devices on their tailnet, as the Passwords page lists it. */
export interface VaultDevice {
  /** What the tailnet calls it: "midna". */
  name: string;
  /** Its tailnet name: "midna.tail1234.ts.net". */
  host: string;
  /** "macOS", "linux"…, as Tailscale says. */
  os?: string;
  online: boolean;
  /** The machine this ruri runs on. */
  self: boolean;
  /** Tailscale SSH is on there: setting it up needs no key or password. */
  ssh: boolean;
  /** A vault answered there: its address, and what serves it ("Vaultwarden"). */
  vault?: { server: string; software: string };
}

/** The tailnet as the Passwords page last looked at it. */
export interface VaultTailnet {
  /** "none": no Tailscale on this machine. "off": installed, not connected. */
  state: "none" | "off" | "connected";
  /** The tailnet's own domain, when connected. */
  name?: string;
  devices: VaultDevice[];
  /** The account SSH signs in as unless the page says another: this
   *  machine's own. */
  user?: string;
  /** Looking right now. */
  looking: boolean;
  /** When it was last looked at. */
  at?: number;
}

/**
 * A job on the Passwords page (server/vaultSetup.ts):
 *  - "enroll": ruri's agent joining a vault (`ghostly init`). The steps
 *    only a person can do — in the vault's own web app — are said one
 *    `stage` at a time, and "Check again" runs it once more;
 *  - "server": a vault set up on a device (`ghostly-server install`),
 *    here or over SSH, then the owner's account made and signups closed;
 *  - "agent": ghostly itself installed on this machine.
 */
export interface VaultJob {
  kind: "enroll" | "server" | "agent";
  /** The device it is about. */
  device?: string;
  /** The vault's address, once there is one. */
  server?: string;
  /** The agent's account on that vault ("ruri@ghostly.local"), for enroll. */
  email?: string;
  /** The account signed in as over SSH, for a server on another device. */
  user?: string;
  /** Running right now. */
  running: boolean;
  /** When the run in progress (or the last) began. */
  since: number;
  /** What it has said, newest last — at most the last 40 lines. */
  lines: string[];
  /**
   * Where it stands, between runs:
   *  - "account": invite the agent, then make its account (enroll);
   *  - "confirm": confirm it in the organization, by the fingerprint (enroll);
   *  - "collection": share a collection with it (enroll);
   *  - "signups": the vault is up — make your account, then close signups (server);
   *  - "done": finished.
   */
  stage?: "account" | "confirm" | "collection" | "signups" | "done";
  /** The phrase the vault's confirm dialog should show, for "confirm". */
  fingerprint?: string;
  /** The agent's password was put on this machine's clipboard at this time. */
  copied?: number;
  /** Why it stopped. */
  error?: string;
  /** SSH turned the key away: a password would let it go on. */
  needsPassword?: boolean;
}

/**
 * A component the model has just built, on its way to being named.
 *
 * The model proposes; the user names. Nobody remembers what a file is
 * called, and everybody remembers what a thing looks like — so the moment a
 * new piece of interface exists is the moment to write down what it will be
 * called from then on, while both parties are looking straight at it.
 */
/* ── agents talking to agents (server/talk.ts) ──────────────────────── */

/** What an agent asked for back when it messaged another: to wait for the
 *  answer, to have it come to its chat when it is ready, or nothing. */
export type TalkReply = "wait" | "later" | "none";

/** How a message reaches a chat at work: stopping the turn it is running
 *  to be read now (the default), or waiting in its line behind it. */
export type TalkDelivery = "interrupt" | "queue";

/** Where a prompt came from when another agent sent it: on the user event
 *  it arrived as, so the chat can say whose it is. */
export interface LetterFrom {
  /** The chat that sent it. */
  agent: string;
  /** That chat's project's name, and its own title ("" when it has none). */
  project: string;
  title: string;
  /** The message this is — or, with `answer`, the one it answers. */
  letter: string;
  /** What the sender asked for back. */
  reply: TalkReply;
  /** The answer to a message this chat sent, coming back to it. */
  answer?: boolean;
  /** How many agents deep this has gone since the user last spoke. */
  depth: number;
  /** It stopped the turn the chat was running to be read — so the model is
   *  told to take up what it was doing again once it has dealt with this. */
  cutIn?: boolean;
  /** With `answer`: the message the chat it comes back to owes an answer
   *  to, which it sent this one on behalf of — a lead that handed a job
   *  on answers it in the turn the last such answer starts. */
  owes?: string;
  /** ruri's own prompt carrying the chat on with this message after it
   *  compacted itself mid-job: its last words, when the job is done, are
   *  still the answer. */
  carried?: boolean;
  /** Not a message at all but ruri's word to a folder's agent about the
   *  project `project` names — it finished, or it is stuck
   *  (server/folderAgents.ts): read as written, and nobody waits on it. */
  notice?: boolean;
}

/** Which other projects a project's agents may reach (through each one's
 *  liaison): any, only those listed, or none. Its own team may always talk. */
export interface TalkRule {
  to: "anyone" | "listed" | "nobody";
  projects: string[];
}

/** Who may reach whom: one rule for every project, which a project's own
 *  rule overrides. */
export interface TalkPolicy {
  everyone: TalkRule;
  projects: Record<string, TalkRule>;
}

/** Where a message between agents has got to. */
export type TalkStatus =
  | "asking" // waiting on the user's allow or deny
  | "denied" // the user said no
  | "refused" // the limits (or ruri's own guards) said no
  | "queued" // in the other chat's queue
  | "working" // the other chat's turn on it is running
  | "answered" // that turn is done
  | "failed" // that turn failed
  | "dropped"; // taken out of the queue before it went

/** One message between agents, as the talk page lists them. */
export interface TalkLetter {
  id: string;
  /** Chat ids. */
  from: string;
  to: string;
  /** The message, cut short. */
  text: string;
  reply: TalkReply;
  status: TalkStatus;
  /** Why it was refused, or how it failed. */
  note?: string;
  ts: number;
}

/** What an agent asks to send, on the card that asks the user. */
export interface TalkAsk {
  /** The chat it is for — "" when its project is not open yet. */
  to: string;
  project: string;
  title: string;
  text: string;
  reply: TalkReply;
  /** `project` is a folder not open yet: it opens as a project, and the
   *  message goes to its lead. */
  opening?: boolean;
}

/** An agent the user trusts to decide in their place (server/trusted.ts):
 *  a project, reached at its own chat. It is handed the cards of the turns
 *  it prompted, is who ask_trusted asks, and may see and drive every chat. */
export interface TrustedAgent {
  /** The project's id. */
  project: string;
  /** When the user registered it, epoch ms. */
  since: number;
}

export interface ComponentProposal {
  /** What the model suggests calling it, in the user's kind of words. */
  name: string;
  /** Where it lives — "web/src/components/Dragon.tsx:40". */
  files: string[];
  /** One line on what it is. */
  note: string;
  /** The handle it should go into the library under (`peek-band`). */
  slug?: string;
  /** Places it reaches into beyond its own files ("styles.css:2864"). */
  uses?: string[];
  /** Words to find it by. */
  tags?: string[];
  /** Packages its code needs. */
  deps?: string[];
  /** An image of it the model already has, as a path on disk. Server-side
   *  only: the card is sent `image`, which is ruri's own copy of it. */
  shot?: string;
  /** That screenshot, copied into ruri's uploads the moment the proposal
   *  arrives — so the card can show the user what is being named, and so a
   *  file the model wrote to /tmp is still there when they answer. */
  image?: Attachment;
  /** The declaration it starts from, `file#Symbol` (NamedComponent.root). */
  root?: string;
  /** Server-side only: the checkout it was built in (a git worktree of the
   *  project, server/checkouts.ts), its files and picture read there. */
  checkout?: string;
  /** Server-side only: what its code said there (checkouts.ts codeSig). */
  sig?: string;
  /** Server-side only: the text on each line it reaches into, there. */
  anchors?: Record<string, string>;
}

/** An installed Claude Code skill, global or local to one project. */
/** One slash command the composer can offer, as the server knows it. */
export interface CommandInfo {
  /** Without the slash. */
  name: string;
  /** Who answers it: ruri itself, the harness, an installed skill, or a
   *  custom command file in .claude/commands. */
  kind: "ruri" | "harness" | "skill" | "custom";
  /** One line on what it does, where there is one to give. */
  description?: string;
}

export interface SkillInfo {
  /** Folder name under skills/ — what `bmo remove` takes. */
  name: string;
  /** The frontmatter's description: when the model should reach for it. */
  description: string;
  scope: "global" | "project";
  /** Absolute path of the skill folder as it sits now. */
  path: string;
  /** Live, or parked in the sibling skills-off/ folder. */
  enabled: boolean;
  /** Where bmo installed it from, when bmo installed it. */
  source?: string;
  /** Last change to the source, per bmo. */
  updated?: number;
}

/** A session on disk that ruri did not make — a `claude` or `codex` run
 *  from a terminal in this project's directory — as offered for import. */
export interface RecentSession {
  /** Bare CLI session id for Claude, "codex:<thread id>" for Codex. */
  id: string;
  provider: "claude" | "codex";
  /** The first thing said, short. */
  title: string;
  /** Last written (epoch ms). */
  at: number;
  branch?: string;
}

/**
 * Why a queue is standing by rather than moving on as each turn ends. The
 * user stopped the turn (a change of mind about that answer, not about the
 * prompts behind it); or the turn fell to a dropped connection — `back`
 * once the API can be reached again — or to a usage limit, which lifts at
 * `resetsAt` (ms since the epoch) when the harness says.
 */
export type QueueHold =
  { by: "stop" } | { by: "network"; back?: boolean } | { by: "limit"; resetsAt?: number };

/** A prompt held app-side until the running turn finishes (editable). */
export interface QueuedPrompt {
  id: string;
  text: string;
  attachments?: Attachment[];
  /** Out of the line for the moment, being rewritten in the composer: the
   *  prompts behind it move up and go out without it, and it steps back in
   *  where it was (relative to what is still there) when the rewrite is
   *  sent — see queue_edit / queue_update. */
  editing?: true;
  /** A long prompt being cut into its tasks (server/promptSplit.ts). */
  splitting?: true;
  /** Sent by another agent: whose, as "project · chat". */
  from?: string;
}

/** One quota pool inside a multi-pool harness (e.g. Antigravity's "Gemini" vs
 *  "Claude & GPT"), each with its own 5-hour and weekly windows. */
export interface UsageGroup {
  id: string;
  /** Short display name for the pool ("Gemini", "Claude & GPT"). */
  name: string;
  /** Model names/ids belonging to this pool, as reported by the harness. */
  models?: string[];
  fiveHour?: number;
  weekly?: number;
  resets?: { fiveHour?: number; weekly?: number };
}

/** A harness's account limit windows (percent USED, 0-100). A missing field
 *  means that window couldn't be read — or that this harness has no such
 *  window. Keyed by provider id wherever a set of them travels. */
export interface UsageLimits {
  /** The 5-hour session window. */
  fiveHour?: number;
  /** The 7-day window, across every model. */
  weekly?: number;
  /**
   * The weekly window scoped to one model — the account's premium tier, which
   * the endpoint names itself ("Fable", "Opus"). Absent on plans without one.
   */
  scoped?: { label: string; percent: number };
  /** Separate quota pools when one account meters model families independently
   *  (e.g. Antigravity's Gemini vs Claude/GPT pools). */
  groups?: UsageGroup[];
  /** When each window next rolls over (epoch ms), for the harnesses that
   *  say — a percentage answers "how much is left", not "how long until I
   *  get it back", and the second question is the one you act on. */
  resets?: { fiveHour?: number; weekly?: number; scoped?: number };
  /** When this reading was taken (epoch ms). A relaunch shows the last one
   *  off disk until a fresh read lands, and the gauges say so on hover. */
  at?: number;
}

function normModelToken(text: string): string {
  return text
    .toLowerCase()
    .replace(/^[^:]+:/, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Which quota pool inside `limits.groups` meters `model`, if any. */
export function matchingUsageGroup(
  limits: UsageLimits | undefined,
  model: string | undefined,
  displayName?: string,
): UsageGroup | undefined {
  const groups = limits?.groups;
  if (!groups?.length) return undefined;
  if (!model && !displayName) return groups[0];
  const targets = [model, displayName].filter((s): s is string => !!s).map(normModelToken);
  for (const group of groups) {
    if (!group.models?.length) continue;
    for (const entry of group.models) {
      const needle = normModelToken(entry);
      if (!needle) continue;
      if (targets.some((t) => t === needle || t.startsWith(`${needle} `) || t.includes(needle))) {
        return group;
      }
    }
  }
  const joined = targets.join(" ");
  for (const group of groups) {
    const label = `${group.id} ${group.name}`.toLowerCase();
    if (/gemini|orchestrator/.test(joined) && /gemini/.test(label)) return group;
    if (/claude|opus|sonnet|haiku|fable|gpt|codex/.test(joined) && /claude|gpt|3p/.test(label)) return group;
  }
  return groups[0];
}

/** Resolve the limit windows that actually meter `model` — picking the
 *  matching pool when a harness reports separate pools (`groups`). */
export function limitsForModel(
  limits: UsageLimits | undefined,
  model: string | undefined,
  displayName?: string,
): UsageLimits | undefined {
  if (!limits) return undefined;
  const group = matchingUsageGroup(limits, model, displayName);
  if (!group) return limits;
  return {
    ...(group.fiveHour !== undefined ? { fiveHour: group.fiveHour } : {}),
    ...(group.weekly !== undefined ? { weekly: group.weekly } : {}),
    ...(group.resets ? { resets: group.resets } : {}),
    ...(limits.at !== undefined ? { at: limits.at } : {}),
  };
}

/** What a run of turns spent, added up. */
export interface Totals {
  tokens: number;
  /** At API prices — what the turns would have cost, not what was billed. */
  costUsd: number;
  turns: number;
  /** Wall time the turns took, in ms. */
  ms: number;
}

/**
 * One agent process and everything it started, as the machine sees it.
 *
 * A harness and its MCP servers are one agent, not six rows: `memory` and
 * `cpu` are the whole family's, and `helpers` says how many processes that
 * was besides the harness itself (server/resources.ts).
 */
export interface AgentProcess {
  pid: number;
  /** The chat it is running for, where its command line said so. */
  channelId?: string;
  /** The program: "claude", "codex", "cursor-agent". */
  name: string;
  /** The memory it holds, in bytes: on Linux its proportional share (PSS),
   *  so pages shared between processes are counted once across them; on
   *  macOS its resident size. */
  memory: number;
  /** Percent of one core. Over 100 on a process using more than one. */
  cpu: number;
  uptimeMs: number;
  /** Processes under it, counted in the figures above. */
  helpers: number;
}

/** What ruri's agents are costing this machine right now. */
export interface Resources {
  at: number;
  agents: AgentProcess[];
  /** ruri itself: this process and its window. */
  app: { memory: number; cpu: number; processes: number };
  host: { totalBytes: number; freeBytes: number; cores: number };
}

/** A project's spending, from the ledger (see server/ledger.ts): all of
 *  it, today's, and the last seven days'. Keyed by PROJECT id. */
/** A task on a project's list, as the team page shows it. */
export interface TeamTask {
  id: number;
  title: string;
  worker: string;
  workerName: string;
  status: "queued" | "working" | "blocked" | "done" | "failed";
  model: string;
  hard?: boolean;
  costUsd?: number;
  created: number;
  ended?: number;
  /** The start of its report. */
  report?: string;
}

export interface ProjectStats {
  total: Totals;
  today: Totals;
  week: Totals;
}

/**
 * What the running turn has done so far — the numbers under the doodle
 * while it works. A turn is otherwise a black box between the prompt and
 * the result: this is how long it has been in there, how much has come
 * back, and when anything last did.
 */
export interface TurnProgress {
  /** When the prompt went out (epoch ms). */
  startedAt: number;
  /** Output tokens the harness has sent back this turn — exact as of each
   *  finished API call, estimated from the stream in between. */
  tokens: number;
  /** When something last came back (epoch ms). A long gap here is a stall,
   *  and the working line says so rather than counting quietly upward. */
  at: number;
}

/** Context-window occupancy of a channel's live session, from the last call. */
export interface ContextUsage {
  /** Tokens in the window right now (input + cache + output of last call). */
  tokens: number;
  /** The window size for the session's model (1M with [1m], else 200k). */
  window: number;
}

/** A playable track in the music library (served by GET /music/track). */
export interface Track {
  id: string;
  title: string;
  filename: string;
  /** Same-origin streaming URL (/music/track?p=…). */
  url: string;
}

/** A folder of tracks (served by GET /music/playlists). */
export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
}

/** One exchange inside a compaction brief: the prompt and the reply, each
 *  compressed to a terse recall note by the small model. */
export interface CompactionEntry {
  user: string;
  reply: string;
  /** The exchange's number in the whole conversation — the name of its
   *  record's file. Absent on marks from before the digest, which listed
   *  every exchange and so counted from 1. */
  n?: number;
}

/** The oldest exchanges of a long conversation condensed together by the
 *  small model, rather than listed one by one (server/compaction.ts). */
export interface CompactionDigest {
  text: string;
  /** How many of the conversation's exchanges, from its start, it covers —
   *  0 when all it covers is history since dropped by the history's cap. */
  through: number;
}

/** A turn's recall notes on the wire: the prompt's and the reply's, each
 *  there once the small model has written it. */
export interface TurnNote {
  user?: string;
  reply?: string;
}

/**
 * One line of a chat's outline of its history (everything before its newest
 * compaction): an exchange — with a cut of its prompt and of its last reply
 * to stand in until its notes are written, and how many events it holds —
 * or a compaction mark. The bodies stay on the server until one is opened.
 */
export type EarlierItem =
  | { kind: "turn"; turnId: string; prompt: string; reply: string; count: number; ts: number }
  | { kind: "compaction"; id: string; ts: number; cleared?: true };

/** A reply with its markdown marks taken off, so a cut of it reads as the
 *  plain line it stands in for rather than as `**stars**` and backticks. */
export function unmarked(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/`([^`\n]*)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(#{1,6}|[-*+]|\d+[.)])[ \t]+/gm, "");
}

/** Text flattened to one line and cut to `max` characters — what stands in
 *  for a recall note the small model hasn't written. */
export function excerpt(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** How ruri's own prompt carrying a chat on after it compacted itself opens
 *  (server/selfCompaction.ts continuePrompt) — what tells it, in a
 *  transcript, from a prompt the user or another agent sent. */
export const CARRY_ON = "↻ You compacted yourself";

/**
 * The handoff note in ruri's prompt carrying a chat on after it compacted
 * itself — or undefined for any other prompt. A cut of one (the history's
 * outline) gives as much of the note as it kept.
 */
export function handoffNote(text: string): string | undefined {
  if (!text.startsWith(CARRY_ON)) return undefined;
  const open = text.indexOf("<handoff-note>");
  if (open < 0) return "";
  const start = open + "<handoff-note>".length;
  const close = text.indexOf("</handoff-note>", start);
  return text.slice(start, close < 0 ? undefined : close).trim();
}

export type TranscriptEvent =
  | {
      kind: "user";
      id: string;
      text: string;
      attachments?: Attachment[];
      /** Sent by another agent, not typed by the user (server/talk.ts). */
      from?: LetterFrom;
      ts: number;
    }
  | { kind: "assistant"; id: string; text: string; ts: number }
  | {
      kind: "tool";
      id: string;
      name: string;
      summary: string;
      /** Set when the tool read an image — the transcript shows it inline. */
      image?: { url: string; name: string };
      /** Set when the tool changed a file — the transcript shows the patch. */
      diff?: FileDiff;
      /** Set when the tool started a subagent — the chip is the agent's card,
       *  sent again with this updated as it works, and opens its own log. */
      agent?: SubagentState;
      ts: number;
    }
  | {
      kind: "result";
      id: string;
      ok: boolean;
      costUsd?: number;
      durationMs?: number;
      /** Tokens the turn spent — everything sent and everything back,
       *  cached reads included, as the harness counts them. */
      tokens?: number;
      error?: string;
      /** The turn ended because the user pressed stop — not an error. */
      stopped?: boolean;
      /** The turn was dropped by the API rather than by anything the model
       *  or the user did: overloaded, a 5xx, a connection cut. The one
       *  class of failure that trying again is an answer to. */
      transient?: boolean;
      /** The turn fell to the world rather than the conversation: nothing
       *  reached the API (`network`), or the account is out of usage
       *  (`limit`). Whatever is queued behind it would meet the same, so
       *  the queue holds instead of moving on. */
      blocked?: "network" | "limit";
      /** When the limit that stopped it lifts (ms since the epoch), when
       *  the harness says. */
      resetsAt?: number;
      /** The models that answered this turn, by their resolved ids, when the
       *  harness says (Claude's modelUsage). A chat that switched model
       *  mid-conversation shows the switch here. */
      models?: string[];
      /** Input tokens the turn read back from the prompt cache — the proof a
       *  model switch (or a switch back) kept the conversation's prefix. */
      cacheRead?: number;
      ts: number;
    }
  | { kind: "info"; id: string; text: string; ts: number }
  | {
      kind: "plan";
      id: string;
      explanation?: string;
      entries?: Array<{
        content: string;
        status: "pending" | "in_progress" | "completed";
        priority?: "high" | "medium" | "low";
      }>;
      markdown?: string;
      uri?: string;
      removed?: boolean;
      ts: number;
    }
  /** A /compact point: the session restarted fresh here; `text` is the
   *  model-facing brief (summaries + full-turn file hooks) and `entries` its
   *  structured prompt/reply pairs, hidden behind the zigzag separator
   *  unless the user unfolds it. */
  | {
      kind: "compaction";
      id: string;
      text: string;
      entries?: CompactionEntry[];
      digest?: CompactionDigest;
      /** A /clear point instead: the session started over here with nothing
       *  of the conversation handed to it — no brief, no notes. What came
       *  before is kept as history, for the user to read and for recall to
       *  find, and no later brief reaches back past it (sinceClear). */
      cleared?: true;
      ts: number;
    };

/** The conversation a session may be told of: all of it, or — once the user
 *  has cleared the chat — only what came after the newest /clear. */
export function sinceClear<T extends { kind: string }>(events: T[]): T[] {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.kind === "compaction" && (event as { cleared?: boolean }).cleared) return events.slice(i + 1);
  }
  return events;
}

/**
 * A subagent a harness started — Claude's Agent tool, Codex's spawn_agent —
 * as its card in the chat shows it. What the agent itself did (its brief,
 * what it said, every tool it ran) is kept apart from the chat, as its own
 * log under `key`: the chat stays the conversation, and the card opens
 * the agent's side of it.
 */
export interface SubagentState {
  /** The spawning call's id (Claude's tool_use id, Codex's item id) — the
   *  key its log is kept under. */
  key: string;
  /** The agent's kind, when the harness names one ("Explore"). */
  type?: string;
  /** What it was sent to do, in a line. */
  description: string;
  /** The whole brief it was handed. */
  prompt?: string;
  model?: string;
  status: "running" | "done" | "failed" | "stopped";
  /** Left working while the conversation carried on without it. */
  background?: boolean;
  /** What it is doing right now: the harness's own progress summary, or
   *  else the latest tool it ran. */
  activity?: string;
  tokens?: number;
  /** How many tools it has run. */
  tools?: number;
  startedAt: number;
  endedAt?: number;
  /** Its final report, once it has given one. */
  result?: string;
  /** Started by the user from the chat's agents page rather than by the
   *  model: it works on its own, takes follow-ups there, and can be
   *  stopped there. */
  mine?: boolean;
  /** Not an agent at all: a shell command the model left running in the
   *  background (Claude's Bash with run_in_background). `prompt` is the
   *  command, `description` what it is for, `result` how it ended. */
  script?: true;
  /** Where the harness writes what a script prints, as it prints it —
   *  what the script's page shows. */
  output?: string;
  /** When a running script last printed anything (server/scriptWatch.ts):
   *  how its card and its page say it is printing, or how long it has been
   *  quiet. While it runs, its `activity` is the newest line it printed. */
  printedAt?: number;
  /** The harness's own name for the agent (Claude's task id, the one its
   *  SendMessage addresses): how a later "carry on" finds this card. */
  agentId?: string;
  /** How many times it has been picked back up after it had stopped — a
   *  failed agent the model sent on again, a finished one given more. */
  resumed?: number;
}

/** What a chat still has working with no turn running: agents left in the
 *  background (or picked back up), and scripts the model left running. */
export interface BackgroundWork {
  agents: number;
  scripts: number;
}

/** What an agent the user starts is called on its card: its brief's first
 *  line, cut to fit. */
export function briefLine(text: string): string {
  const line = text.trim().split("\n")[0]!.trim();
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

/** One line of a patch, in git's three flavours. */
export interface DiffLine {
  kind: "add" | "del" | "ctx";
  text: string;
}

/** A run of changed lines with its surrounding context. */
export interface DiffHunk {
  /** 1-based first line of the hunk on each side (git's @@ header). */
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

/** What a Write or Edit did to one file, as the transcript renders it. */
export interface FileDiff {
  /** Project-relative where possible — the same shortening tool chips use. */
  path: string;
  added: number;
  removed: number;
  hunks: DiffHunk[];
  /** The file did not exist beforehand. */
  created?: boolean;
  /** Hunks were dropped to keep the transcript small. */
  truncated?: boolean;
}

export interface PermissionRequest {
  requestId: string;
  projectId: string;
  toolName: string;
  input: unknown;
  /**
   * Permission-rule updates the CLI suggests for "don't ask again" (opaque
   * Agent SDK `PermissionUpdate` objects, echoed back verbatim on always-allow).
   */
  suggestions?: unknown[];
  /**
   * "question" means this isn't an allow/deny at all — the model called
   * AskUserQuestion and `input` is an {@link AskQuestions}. It rides the
   * permission channel because that channel already survives reconnects,
   * but it answers with `question_response`, never `permission_response`.
   *
   * "component" is the same trick again: the model made something and is
   * asking what to call it. `input` is a {@link ComponentProposal}, and it
   * answers with `component_named`.
   *
   * "message" is an agent asking to message another agent (server/talk.ts)
   * outside bypass mode: `input` is a {@link TalkAsk}, and it answers with
   * `permission_response` like any allow/deny.
   */
  kind?: "permission" | "question" | "component" | "message";
  /** A question whose tool call has stopped waiting (the turn ended, or the
   *  CLI gave up on the hook): the card stays, and answering it sends the
   *  answers as a new prompt instead. */
  late?: boolean;
  /** Asked by an agent the user started (its SubagentState.key) rather
   *  than by the chat's own model — `projectId` is still the chat's. The
   *  card shows on that agent's page as well, and says whose it is. */
  agent?: string;
  /** The card went to an agent the user trusts (server/trusted.ts) rather
   *  than to the user: the one that prompted the turn it came up in, or the
   *  one a chat asked with ask_trusted. The user may still answer it, but
   *  isn't told of it until `until` (epoch ms), when it becomes theirs and
   *  this goes. `agent` is that agent's chat, `name` what it goes by. */
  asked?: { agent: string; name: string; until: number };
  ts: number;
}

/** One choice in an {@link AskQuestion}. */
export interface AskOption {
  label: string;
  description: string;
  /** Provider wire value when it differs from the human label. */
  value?: string;
  /** Mockup/snippet shown while this option is the focused one. */
  preview?: string;
}

/** A single question from AskUserQuestion. */
export interface AskQuestion {
  /** Provider field id; Claude questions use their question text instead. */
  id?: string;
  question: string;
  /** Short chip label (≤12 chars) — "Surfaces", "Approach". */
  header: string;
  options: AskOption[];
  multiSelect: boolean;
  /** Primitive form-field type for native harness/MCP input. */
  inputType?: "string" | "number" | "integer" | "boolean" | "select" | "multiselect";
  required?: boolean;
  secret?: boolean;
  allowOther?: boolean;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  default?: string | number | boolean | string[];
  hint?: string;
  /** URL elicitation target; the card opens it, then accepts confirmation. */
  url?: string;
}

/** The AskUserQuestion tool input, as the card needs it. */
export interface AskQuestions {
  questions: AskQuestion[];
}

/** What the user picked, keyed by question text — the shape the tool's
 *  own output expects, so it goes back verbatim as `updatedInput`. */
export interface AskAnswers {
  /** question text → chosen label(s); multi-select joined with ", ". */
  answers: Record<string, string>;
  /** Per-question extras: the focused option's preview, and free notes. */
  annotations?: Record<string, { preview?: string; notes?: string }>;
  /** Freeform text typed instead of picking anything. */
  response?: string;
  /** Exact picks keyed by provider field id, before labels are flattened. */
  values?: Record<string, string[]>;
}

/** What a native folder pick is for — routed back with the result. */
export type PickTarget = "workspace" | "music";

/** The macOS grants ruri uses (desktop/permissions.ts). */
export type PermissionId =
  | "accessibility"
  | "screen"
  | "automation"
  | "fullDisk"
  | "desktop"
  | "documents"
  | "downloads"
  | "removable"
  | "network";

export interface PermissionState {
  id: PermissionId;
  name: string;
  /** What ruri does with it. */
  why: string;
  /** As macOS actually holds it — "unasked" is a dialog that has never been
   *  put up, "unknown" is a state that cannot be read from here. */
  status: "granted" | "denied" | "unasked" | "unknown";
  detail?: string;
}

/** One row of the privacy database, for ruri or a CLI its sessions run. */
export interface TccRow {
  service: string;
  /** A bundle id, or the path of a bare executable. */
  client: string;
  allowed: boolean;
  /** When macOS last decided (epoch ms). */
  at: number;
}

/** A device let in to use this computer (server/sharing.ts). */
/** What a paired device's key may reach: "status" is GET /status and
 *  /status/live alone — a phone paired before it could talk — "phone" is
 *  that and the chats' conversations, live, and sending into them
 *  (server/phoneChat.ts); no scope at all is everything a window can. */
export type DeviceScope = "status" | "phone";

/** A computer agents' desks run on (server/deskHosts.ts). */
export interface DeskHost {
  name: string;
  urls: string[];
  /** It answered just now. */
  online: boolean;
  /** This Mac's own, stopped until an agent needs a desk. */
  asleep?: boolean;
  /** It can start a desk now: its hypervisor works and its image is built. */
  ready?: boolean;
  cpus?: number;
  memMB?: number;
  freeMB?: number;
  desks?: number;
  /** Its desk image: "ready", "pulling", "provisioning", "missing", "failed". */
  image?: string;
  /** What is wrong, in its words. */
  problem?: string;
}

/** A computer on the tailnet that could be made a desk host. */
export interface DeskHostCandidate {
  name: string;
  address: string;
  os?: string;
  online: boolean;
}

/** A desk an agent has running (server/desks.ts, the gateway's list). */
export interface AgentDesk {
  /** host/id: what desk_open takes. */
  handle: string;
  host: string;
  name: string;
  state: string;
}

/** GET /desk/screens: the screens a phone can open on this computer —
 *  its own (when this ruri carries the screen helper) and every desk an
 *  agent has running. Each opens at /desk/view?desk=<handle>. */
export interface DeskScreens {
  computer: string;
  /** Whether this computer's own screen can be asked for at all. */
  screen: boolean;
  desks: AgentDesk[];
}

export interface SharedDevice {
  id: string;
  /** What the device calls itself (its hostname), as it paired. */
  name: string;
  /** Only with a key that reaches less than everything. */
  scope?: DeviceScope;
  pairedAt: number;
  /** When it last connected or left (epoch ms). */
  lastSeen?: number;
  /** A window of it is connected now. */
  online: boolean;
}

/**
 * Whether other devices may use this computer — run their chats here, on
 * its processor and memory — and who has been let in (server/sharing.ts).
 */
/** A port something started in a project is listening on, on the computer
 *  ruri runs on — a dev server, a preview (server/ports.ts). A window on
 *  another device opens it as its own localhost, through the tunnel. */
export interface OpenPort {
  port: number;
  projectId: string;
  /** The program listening, as the system names it ("node", "bun"). */
  command: string;
}

export interface SharingInfo {
  on: boolean;
  /** This computer's name, as the others see it. */
  name: string;
  /** The port the others come in by. */
  port: number;
  /** Where the others can reach it: its address on every network it is on,
   *  and its name. */
  addresses: string[];
  devices: SharedDevice[];
  /** Why it could not be turned on, when it could not. */
  error?: string;
}

/**
 * One coding CLI on this machine, as the updater sees it: how it was
 * installed (which is how it gets updated), what version it is and what
 * the newest is, and what the last round did about it. server/updater.ts.
 */
export interface HarnessInfo {
  id: string;
  label: string;
  path: string;
  /** "self" = its own updater (claude update, opencode upgrade); "npm" /
   *  "bun" = a global package; "brew" = a formula; "other" = not ours to
   *  update. */
  channel: "self" | "npm" | "bun" | "brew" | "other";
  /** The package (or formula) it is published as. */
  pkg?: string;
  version?: string;
  /** The newest published, when that could be read. */
  latest?: string;
  checkedAt?: number;
  /** Left to update itself (the default), or updated by hand. */
  auto?: boolean;
  /** An update is running right now. */
  updating?: boolean;
  /** When ruri last updated it, and from what. */
  updatedAt?: number;
  from?: string;
  /** Why it was not updated, when it is behind and was not. */
  note?: string;
}

/** The harnesses whose MCP servers and plugins ruri manages. */
export type IntegrationHarness = "claude" | "codex" | "antigravity";

/** An MCP server a harness starts — one row of Settings → Integrations.
 *  What it is given (environment, headers) travels by name only. */
export interface McpServerRow {
  harness: IntegrationHarness;
  name: string;
  /** Where it is configured: Claude's user, local (this project, just you)
   *  or project (.mcp.json, shared) scope; Codex's or Antigravity's config; or a plugin. */
  scope: "user" | "local" | "project" | "codex" | "antigravity" | "plugin";
  /** The plugin that brings it, for scope "plugin". */
  plugin?: string;
  transport: "stdio" | "http" | "sse" | "ws";
  /** The command line it is started with, or the URL it is reached at. */
  target: string;
  env?: string[];
  headers?: string[];
  enabled: boolean;
}

/** A plugin — installed, or on offer from a marketplace. */
export interface PluginRow {
  harness: IntegrationHarness;
  /** name@marketplace, the way the CLIs name it. */
  id: string;
  name: string;
  marketplace: string;
  installed: boolean;
  enabled?: boolean;
  version?: string;
  scope?: string;
  description?: string;
  installCount?: number;
}

export interface MarketplaceRow {
  harness: IntegrationHarness;
  name: string;
  /** Where it comes from: a GitHub repo, a URL, a path. */
  source: string;
}

/** Everything the harnesses have plugged in (server/integrations.ts). */
export interface Integrations {
  servers: McpServerRow[];
  plugins: PluginRow[];
  marketplaces: MarketplaceRow[];
  /** What could not be read, in words. */
  errors?: string[];
}

/** A server to add. Claude takes a scope; Codex keeps one config. */
export interface McpAdd {
  harness: IntegrationHarness;
  name: string;
  scope: "user" | "local" | "project";
  transport: "stdio" | "http" | "sse";
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
}

/* ── project hooks (server/projectHooks.ts) ─────────────────────────── */

/** What a project's hooks are told: its whole team done (`project.idle`),
 *  a chat of it waiting on someone (`project.blocked`), or the user
 *  pressing "send test event" (`project.test`). */
export type ProjectEventKind = "project.idle" | "project.blocked" | "project.test";

/**
 * What a hook is handed — on a command's stdin, or as a webhook's JSON
 * body. A contract with whatever reads it (midna, first): add nothing,
 * rename nothing, without telling them.
 */
export interface ProjectEventPayload {
  id: string;
  source: "ruri";
  kind: ProjectEventKind;
  project: { id: string; name: string; path: string };
  /** The chats that worked since the team went busy, the lead always — a
   *  blocked event's waiting chat first. midna's own hook gets only the
   *  chats it watches (`watched`, or a prompt sent with `notify`) that
   *  worked since, or the one waiting, and no event when there are none. */
  chats: Array<{
    id: string;
    name: string;
    role: "lead" | "teammate" | "liaison";
    /** Its last reply, trimmed to about 600 characters — or, for a chat
     *  waiting at a card, what the card asks. */
    lastSummary: string;
  }>;
  /** Who wrote the project's most recent prompt, across its chats (for
   *  midna's own hook, across the chats in `chats`). ruri's
   *  own prompts (carrying a chat on after a compaction, back to work after
   *  a message) don't count. Absent when no chat has had one. */
  lastPrompt?: {
    author: "user" | "midna" | "agent";
    /** The chat it went to. */
    chatId: string;
    /** Its id: the one its sender gave it, "midna-<uuid>" for midna's, or
     *  ruri's own when it gave none. Not for an agent's message. */
    clientId?: string;
    /** The agent that sent it, as "project · chat". */
    agent?: string;
  };
  /** What the project's chats spent since the team went busy, in dollars. */
  costUsd: number;
  /** When it happened, ISO 8601. */
  at: string;
}

/* ── status, for the phone (server/status.ts) ───────────────────────── */

/** How a project, or one of its chats, stands, as the phone shows it:
 *  at work, at rest, stopped on an error nothing will try again, or
 *  waiting on the user — a card up, or a question its last turn ended on. */
export type StatusState = "working" | "idle" | "blocked" | "needs-you";

/** One of a project's chats, as the phone shows it. */
export interface StatusChat {
  name: string;
  role: "lead" | "teammate" | "liaison";
  /** A teammate's duty, when it has one. */
  duty?: string;
  state: StatusState;
  /** At work: what its turn is on — the prompt, or the message it answers. */
  doing?: string;
  /** What it waits on the user for, else its last reply — trimmed. */
  lastWords: string;
  /** When its last turn ended, ISO 8601. */
  lastActive?: string;
  /** midna watches it (set_chat_watch). */
  watched?: true;
  /** Only with ?ids=1. */
  id?: string;
  /** Only with ?ids=1: the account it runs each harness on — its own, or
   *  its project's. */
  accounts?: Partial<Record<AccountProvider, string>>;
  /** Only with ?ids=1: the model it runs on (a `StatusModel.id`) and the
   *  reasoning level it is asked for — its own picks, else its project's,
   *  else the defaults. */
  model?: string;
  effort?: string;
}

/** Something waiting on the user. */
export interface StatusNeed {
  project: string;
  /** The chat waiting: "Lead", a teammate's name. */
  who: string;
  reason: "question" | "card" | "error";
  text: string;
  /** Since when, ISO 8601. */
  since: string;
  /** Only with ?ids=1. */
  projectId?: string;
  chatId?: string;
}

/** One harness's limits, for the phone. Percent used, 0–100; each reset
 *  and the reading's time ISO 8601. */
export interface StatusUsage {
  /** "Claude", "Codex", "Antigravity · Gemini" — with the account's own name
   *  beside it once a harness has more than one read: "Claude (Personal)". */
  name: string;
  /** Whose windows these are: an account's id, and its harness. */
  account?: string;
  provider?: string;
  /** Pool id when a single account has multiple quota pools ("gemini", "3p"). */
  group?: string;
  fiveHour?: number;
  weekly?: number;
  /** The weekly window of the account's premium model ("Fable"). */
  scoped?: { label: string; percent: number };
  resets?: { fiveHour?: string; weekly?: string; scoped?: string };
  at?: string;
}

/** A project, as the phone shows it. */
export interface StatusProject {
  name: string;
  /** Starred in the sidebar. */
  starred?: true;
  state: StatusState;
  /** One line: what needs the user, what stopped, who is at work on what,
   *  or — at rest — the lead's last words. */
  doingNow: string;
  /** Working: when the stretch at work began; needs-you: since when it
   *  waits; otherwise when it was last active. ISO 8601. */
  since?: string;
  lead?: StatusChat;
  /** Its teammates, and its liaison once it has one. */
  team: StatusChat[];
  /** Only with ?ids=1. */
  id?: string;
  /** Only with ?ids=1: the account it runs each harness on. */
  accounts?: Partial<Record<AccountProvider, string>>;
}

/** An account, as the phone's account menu shows it (only with ?ids=1). */
export interface StatusAccount {
  id: string;
  name: string;
  provider: AccountProvider;
  signedIn?: boolean;
  who?: string;
}

/** A model a chat can be put on, as the phone's model menu lists it (only
 *  with ?ids=1). */
export interface StatusModel {
  /** What POST /chat/model takes: "claude-fable-5-2", "codex:gpt-5.6-sol". */
  id: string;
  name: string;
  /** Who serves it — "Claude", "Codex", "OpenCode" — or, for one running
   *  on the Mac itself, what runs it: "Ollama". The menu groups by this. */
  provider: string;
  /** The harness it runs on — "claude", "codex", "opencode" — which is
   *  whose accounts a chat on it spends from (`StatusAccount.provider`). */
  harness: string;
  /** It runs on the Mac itself: no account, no limits. */
  local?: true;
  /** The reasoning levels it takes, lowest first; none when it has none. */
  efforts?: string[];
  /** The level it starts at when a chat's own is not one of them. */
  defaultEffort?: string;
}

/** One thing said in a chat, as the phone shows it (server/phoneChat.ts). */
export interface PhoneChatItem {
  id: string;
  /** What came with a prompt; each file is at `url` through the door. */
  attachments?: PhoneAttachment[];
  /** "steps" is a run of tool calls between two things said, folded into
   *  one; "note" is ruri's own line — a turn stopped, or on an error. */
  kind: "user" | "assistant" | "steps" | "note";
  /** What was said; for steps, how many there were. */
  text: string;
  /** For steps: each one's one-line summary. */
  steps?: string[];
  /** A message another agent sent, not the user: its name. */
  from?: string;
  /** ISO 8601. */
  at: string;
  /** The reply still being written. */
  pending?: true;
}

/** Something attached to a prompt, as the phone is told of it. */
export interface PhoneAttachment {
  id: string;
  kind: "image" | "video" | "file";
  mediaType: string;
  name: string;
  /** Its number in the prompt's marker: [image #2] is 2. */
  n: number;
  url: string;
}

/** Something a chat has running beside its conversation: a script the
 *  model left in the background, or an agent at work — what the window
 *  shows as a card in the chat. */
export interface PhoneRunning {
  /** Its card's key: what GET /chat/running opens. */
  key: string;
  kind: "script" | "agent";
  /** What it is for, in a line. */
  title: string;
  /** What it is doing: the newest line a script printed, an agent's
   *  latest step. */
  doing?: string;
  /** When it started. ISO 8601. */
  since: string;
  /** When a script last printed anything: how the phone says it is
   *  printing, or how long it has been quiet. ISO 8601. */
  printed?: string;
}

/** What GET /chat/running answers: one script's page (its command, then
 *  what it printed, in the stretches it arrived in) or one agent's side
 *  of the conversation, as a chat's items are. */
export interface PhoneRunningPage {
  /** Still going: the phone asks again every couple of seconds. */
  running: boolean;
  items: PhoneChatItem[];
}

/** What GET /chat/earlier answers: the things said just before one the
 *  phone holds, oldest first, and whether there are more before those. */
export interface PhoneEarlier {
  items: PhoneChatItem[];
  more: boolean;
}

/** A prompt waiting in the chat's queue, by the id it was sent with. */
export interface PhoneQueued {
  id: string;
  text: string;
  attachments?: PhoneAttachment[];
  /** It cut in: the running turn is stopping, and this goes the moment it has. */
  now?: true;
}

/** One question of a card, as the phone asks it. */
export interface PhoneQuestion {
  question: string;
  /** A word or two over it ("Approach"); may be empty. */
  header: string;
  options: Array<{ label: string; description?: string }>;
  /** More than one option may be picked. */
  multi: boolean;
  /** Words of one's own may be typed — always so with no options. */
  other: boolean;
  /** It may be left unanswered. */
  optional?: true;
  /** What is typed is a number. */
  number?: true;
  hint?: string;
}

/**
 * A card a chat waits at, as the phone is shown it: leave to use a tool
 * ("permission"), leave to message another chat ("message"), or a question
 * to answer. POST /chat/answer answers it by `id`.
 */
export interface PhoneAsk {
  id: string;
  kind: "permission" | "message" | "question";
  /** What is asked, on a line: "Bash", "Message orchard", the question. */
  title: string;
  /** What it would do, in full: the command, the file, the message's words. */
  detail?: string;
  /** For a question: each one, in order. */
  questions?: PhoneQuestion[];
  /** Asked by an agent the user started, not the chat's own model. */
  byAgent?: true;
  /** Not one a phone can answer — a page to open, a secret to type: it
   *  waits for the Mac. */
  onMac?: true;
}

/** One question's answer from the phone: the options picked, by label,
 *  and what was typed. */
export interface PhoneAnswered {
  picked: string[];
  other?: string;
}

/**
 * GET /chat answers one; GET /chat/live sends one on connect and again
 * whenever the chat changes. `items` is the chat's recent conversation,
 * whole; a live frame after the first sends `items` again only when the
 * order changed, and otherwise only what is new or changed (`upsert`, in
 * order, after what the phone holds) and what is gone (`remove`).
 */
export interface PhoneChatFrame {
  chat: string;
  name: string;
  project: string;
  state: "working" | "needs-you" | "idle";
  queue: PhoneQueued[];
  /** The queue is standing by since a turn was stopped or fell over: it
   *  moves again with the next prompt, or when it is sent on
   *  (POST /chat/queue { do: "send" }). */
  held?: true;
  /** What is written in the chat's prompt box and not sent, on any device:
   *  its words. */
  draft?: string;
  /** The files clipped to that prompt, on any device, each at its `url`
   *  through the door: the phone's box shows them, takes one off
   *  (POST /chat/draft { remove }) and sends them by id alone. */
  draftAttachments?: PhoneAttachment[];
  /** What the chat has running beside its conversation, whether or not a
   *  turn is: scripts left in the background and agents at work. */
  running?: PhoneRunning[];
  /** There is more of the conversation than `items` ever carries — said
   *  before the frame's oldest, or before the chat's last compaction: what
   *  GET /chat/earlier pages back through. */
  earlier?: true;
  /** The cards the chat waits at, oldest first. */
  asks?: PhoneAsk[];
  items?: PhoneChatItem[];
  upsert?: PhoneChatItem[];
  remove?: string[];
}

/** What POST /chat/send answers: where the prompt went — "event" sent
 *  now, "queued" behind the turn running, "failed" not taken. */
export interface PhoneSent {
  as: "event" | "queued" | "other" | "failed";
}

/**
 * What GET /status answers, and each frame of GET /status/live: every
 * open project's state and what needs the user — no transcripts, costs,
 * tokens or ids (those last only with ?ids=1).
 */
export interface StatusReport {
  /** This computer's name. */
  computer: string;
  /** When it was read, ISO 8601. */
  at: string;
  /** Oldest first. */
  needsYou: StatusNeed[];
  /** Those needing the user first, then stopped, then at work, then at
   *  rest; each lot by when it was last active. */
  projects: StatusProject[];
  /** How much of each account's limits is used, as the Mac's gauges show
   *  it — those it has a reading for, in the Accounts page's order. */
  usage?: StatusUsage[];
  /** Only with ?ids=1: the sidebar as the Mac arranges it — its folders and
   *  the order of everything, by id — for the phone to show the same. Only
   *  the projects in `projects` are named in it. */
  sidebar?: SidebarLayout;
  /** Only with ?ids=1: the projects tucked away, by name alone, to be
   *  brought back. Sent empty when there are none: that it is there tells
   *  a phone this ruri takes all of POST /sidebar. */
  hidden?: { id: string; name: string }[];
  /** Only with ?ids=1: every account a project can be put on. */
  accounts?: StatusAccount[];
  /** Only with ?ids=1: the models a chat can be put on — the starred ones,
   *  which are what the Mac's own picker offers (the whole catalog when
   *  none is), and whatever a chat shown is on now. */
  models?: StatusModel[];
}

/** Where a project's events go: a command run with the event on its stdin,
 *  and/or a URL the event is POSTed to. As a window sees it: the bearer
 *  token never leaves the server, only whether there is one. */
export interface HookTargetView {
  /** "" for none. */
  command: string;
  /** "" for none. */
  url: string;
  hasToken: boolean;
  /** Off: kept as they are, and sent nothing. */
  enabled: boolean;
}

/** One event on its way to one hook. */
export interface HookDelivery {
  id: string;
  eventId: string;
  kind: ProjectEventKind;
  projectId: string;
  projectName: string;
  /** The global hooks', or the project's own. */
  scope: "global" | "project";
  target: "command" | "webhook";
  /** The command, or the URL. */
  to: string;
  /** When the event happened (epoch ms). */
  at: number;
  state: "pending" | "ok" | "retrying" | "failed";
  attempts: number;
  /** When the next try is due, while retrying. */
  nextAt?: number;
  /** How the last try went, in a few words: "exit 0", "HTTP 503", "timed
   *  out after 30s", with the start of what it said on a failure. */
  result?: string;
  /** When the last try finished. */
  doneAt?: number;
}

/** The hooks as they stand, and the latest deliveries. */
export interface HooksView {
  /** Where midna was found on this machine, when it was. */
  midna: string | null;
  /** The command the global hook is, untouched, when midna is here. */
  midnaCommand: string;
  /** Every project's hooks, unless it opts out. `custom` false is the
   *  default: midna's command when midna is here, else nothing. */
  global: HookTargetView & { custom: boolean };
  /** A project's own, by project id — only projects that have set any. */
  projects: Record<string, HookTargetView & { useGlobal: boolean }>;
  /** The newest first. */
  deliveries: HookDelivery[];
}

/** Home-agent settings (the Home composer's model/effort/permission dropdowns). */
export interface HomeSettings {
  model?: string;
  permissionMode?: PermissionMode;
  effort?: string;
  /** Home's account per harness, as a project's (Project.accounts). */
  accounts?: Partial<Record<AccountProvider, string>>;
}

/**
 * What the bridge is showing for one channel — the thing the session is
 * driving on the user's behalf, seen from the user's side (see
 * server/bridge.ts). One per channel: a web page in ruri's own hidden
 * window, or an app the session launched, whichever it last touched.
 */
export interface BridgeState {
  kind: "web" | "electron" | "native";
  /** The page's title, or the app's name. */
  title: string;
  /** The page's URL, or the app's path / command. */
  address: string;
  /** A scaled picture of it, served by ruri (`/bridge/preview/<id>?t=`),
   *  changing with `at` so the strip never shows a stale one. */
  previewUrl?: string;
  /** When this last changed (epoch ms). */
  at: number;
  /** The user has taken the window / app over: it is on screen, in front. */
  takenOver: boolean;
}

/** A press carrying the window: it begins, the cursor moves, it ends — or a
 *  double-click, which does what a title bar's does. */
export type WindowDragPhase = "start" | "move" | "end" | "zoom";

export type ClientMessage =
  | { type: "add_project"; name: string; path: string; folder?: string }
  | { type: "pick_folder"; target?: PickTarget }
  /** The macOS grants as they stand — no dialogs. */
  | { type: "permissions_check" }
  /** Ask macOS for one grant, or (no id) every one in turn. */
  | { type: "permissions_request"; id?: PermissionId }
  | { type: "remove_project"; projectId: string }
  /** A prompt. `now`: cut in — the running turn is stopped and this goes
   *  out in its place the moment it has, ahead of anything queued (which
   *  follows it); with nothing running it is simply sent.
   *
   *  `clientId`: the window's own name for it, a UUID. The prompt is on the
   *  window's screen before it reaches here — its bubble, or its card in the
   *  queue — under this id, and the server takes it as the id of what it
   *  makes of the prompt (the user event, the queue entry), so the real one
   *  lands exactly where the window's guess stood. It is also what makes a
   *  prompt safe to send twice: one the server already has (a window that
   *  lost its socket after sending, and sends again on reconnecting) is
   *  answered again and not run again. Answered with `sent`.
   *
   *  `notify`: midna's, on a prompt of its own — tell midna's hook when the
   *  chat's run ends: blocked on the way (as often as it is), and idle once,
   *  after which the chat is unwatched again unless set_chat_watch says. */
  | {
      type: "send";
      projectId: string;
      text: string;
      attachments?: AttachmentUpload[];
      now?: true;
      clientId?: string;
      notify?: true;
    }
  /** Is the server still there? Answered with `pong` — how a window onto
   *  another computer finds out its socket died without saying so (a laptop
   *  waking up on a different network), rather than typing into it. */
  | { type: "ping" }
  /** Drop a prompt still waiting in the app-side queue. Editing one is this
   *  plus a compose: it leaves the queue and lands back in the composer. */
  | { type: "queue_remove"; projectId: string; itemId: string }
  /** Put a queued prompt somewhere else in the line: before `beforeId`, or
   *  at the end when that is not given. */
  | { type: "queue_move"; projectId: string; itemId: string; beforeId?: string }
  /** Fold one queued prompt into another, as one prompt standing where
   *  `intoId` stood — the two texts in the order they stood in the line,
   *  whichever was carried. Both sets of attachments come along, renumbered
   *  so the merged text still points at the right ones. */
  | { type: "queue_merge"; projectId: string; itemId: string; intoId: string }
  /** Take a fold back: the two prompts it was made of, where they stood.
   *  Nothing happens once the fold has gone out or been rewritten. */
  | { type: "queue_unmerge"; projectId: string; itemId: string }
  /** Start rewriting a queued prompt in the composer. It leaves the line
   *  for now (what is behind it moves up and goes out in its turn), and
   *  comes back with queue_update or queue_edit_cancel. */
  | { type: "queue_edit"; projectId: string; itemId: string }
  /** The rewrite is done: this is the prompt now, back in line where it
   *  was — after whichever prompts that were ahead of it are still waiting,
   *  at the front otherwise — and sent at once if nothing is running. */
  | {
      type: "queue_update";
      projectId: string;
      itemId: string;
      text: string;
      attachments?: AttachmentUpload[];
    }
  /** Never mind the rewrite: the prompt steps back in line as it was. */
  | { type: "queue_edit_cancel"; projectId: string; itemId: string }
  /** Send a queue that has been standing by since a stopped turn, now —
   *  the alternative to waiting for the next prompt to pull it along. */
  | { type: "queue_send"; projectId: string }
  /** One queued prompt, sent now (its card held down): the running turn is
   *  stopped and this goes in its place, as a prompt sent to cut in does —
   *  or, with nothing running, it goes out at once ahead of the rest of a
   *  queue that was standing by. The others keep their order behind it. */
  | { type: "queue_now"; projectId: string; itemId: string }
  /** Remove a transcript event (a clicked command chip). A user event takes
   *  the rest of its turn with it. */
  | { type: "remove_event"; projectId: string; eventId: string }
  /** A subagent's own log (everything it did), for its opened card —
   *  answered with `agent_log`, then kept current by `agent_event`. */
  | { type: "agent_log"; projectId: string; key: string }
  /** Start an agent of the user's own from a chat's agents page. It works
   *  in the chat's project by itself with `text` as its brief — on `model`
   *  (the chat's when unset) at the chat's effort and permissions — and
   *  reports back on the page. `key` (`crew-…`) is the window's name for
   *  it, so the page can open onto it straight away. */
  | { type: "agent_start"; projectId: string; key: string; text: string; model?: string }
  /** Tell one of the user's own agents something more, once it is done:
   *  it picks its conversation up where it left off. */
  | { type: "agent_send"; projectId: string; key: string; text: string }
  /** Stop one of the user's own agents where it is. */
  | { type: "agent_stop"; projectId: string; key: string }
  /** Rewind to just before this user event ran. On Claude that is the
   *  conversation AND the code (it rides the CLI's file checkpoints); on
   *  every other harness it is the conversation, re-seeded from a brief,
   *  with the files left as they are. Either way the prompt itself returns
   *  to the composer, to edit and send like any other. */
  | { type: "rewind"; projectId: string; eventId: string }
  /** The sessions on disk for this project that ruri did not make —
   *  answered with `recent`. */
  | { type: "recent_list"; projectId: string }
  /** A channel's whole transcript — the snapshot carries only the last
   *  TRANSCRIPT_TAIL events of each, and a chat asks for the rest when it
   *  opens. Answered with `transcript`, to the asker alone. */
  | {
      type: "transcript_get";
      projectId: string;
      /** Asked ahead of the chat opening (the pointer is on its row): the
       *  transcript and nothing else — the notes and digest an open chat
       *  sets going wait for it actually to open. */
      prefetch?: true;
    }
  /** What this window has on screen — sent whenever it changes. Only the
   *  chats in `channels` get their conversation live (a reply's paragraphs,
   *  tool calls, agents at work, the turn's counter); every other chat gets
   *  its status and its finished turns, and catches up when it is opened.
   *  `live` false (a window nobody is looking at: another app in front,
   *  minimised, hidden) pauses even those — nothing of any chat is sent to
   *  it, and each is caught up on what it missed when `live` comes back
   *  true. `board`: Home's
   *  projects page is up, which shows every chat's last few lines. The chats
   *  in `channels` also keep their agent process warm between turns; a chat
   *  nobody has open closes its process the moment its work is done.
   *
   *  `awake` is whether anyone is actually looking (lib/awake.ts): some of
   *  the window can be seen. A warm CLI is 150-400 MB and goes
   *  on costing the battery for as long as it lives, and a window nobody is
   *  looking at is nobody about to type the next prompt — so a chat open in
   *  a sleeping window holds its process for a minute rather than the ten a
   *  watched one gets, and the meters stop sampling altogether. Omitted
   *  means awake, for a client that does not say. */
  | { type: "view"; channels: string[]; live: boolean; board?: boolean; meters?: boolean; awake?: boolean }
  /** The exchanges before a chat's newest compaction — its history, which
   *  the live transcript no longer carries. Answered with `history`, to
   *  the asker alone. */
  | { type: "history_get"; projectId: string }
  /** Bring one of them in: a new session holding its conversation, which
   *  the next prompt resumes for real when the project runs on the same
   *  harness (and continues from a brief of it when it doesn't). */
  | { type: "recent_import"; projectId: string; id: string }
  /** The composer's unsent prompt for a channel (empty text and no
   *  attachments = nothing left to keep). Held server-side, so a quit does
   *  not cost a half-written prompt or the files clipped to it. */
  | {
      type: "draft";
      projectId: string;
      text: string;
      attachments?: DraftAttachmentUpload[];
    }
  | { type: "interrupt"; projectId: string }
  /* ── the shell pane under a chat: tabs of shells per channel ────── */
  /** The pane opening: what tabs this channel has — answered with
   *  `terminal_tabs`, a first tab made when it has none. */
  | { type: "terminal_list"; projectId: string }
  /** Open one more tab on this channel; the answer is the new tab list. */
  | { type: "terminal_new"; projectId: string }
  /** Start this tab's shell (or attach to the running one). */
  | { type: "terminal_open"; projectId: string; termId: string; cols: number; rows: number }
  | { type: "terminal_input"; projectId: string; termId: string; data: string }
  | { type: "terminal_resize"; projectId: string; termId: string; cols: number; rows: number }
  /** Kill it — the shell is gone and the tab with it, not just hidden.
   *  The last tab closed leaves none, and the pane goes with it. */
  | { type: "terminal_close"; projectId: string; termId: string }
  | { type: "permission_response"; requestId: string; allow: boolean; always?: boolean }
  /** The answer to an AskUserQuestion card. `answers` absent = dismissed,
   *  which lets the turn continue with the model told nothing was chosen. */
  | { type: "question_response"; requestId: string; answers?: AskAnswers }
  /** Pick a model. `projectId` is a channel — a session id or HOME_ID — and
   *  the pick is that chat's alone (it also becomes what the project's new
   *  members start on). */
  | { type: "set_model"; projectId: string; model: string }
  | { type: "set_permission_mode"; projectId: string; mode: PermissionMode }
  /** Set a chat's reasoning effort (one of EFFORT_LEVELS); same addressing. */
  | { type: "set_effort"; projectId: string; effort: string }
  /** Which Claude sign-in a project runs on. `projectId` is the project's
   *  id or any of its chats' — the setting is the whole project's. Running
   *  sessions keep theirs; the next one each chat starts (or resumes) runs
   *  on the new account. Answered with `projects`. */
  /** Run the project (a chat's id names its project; Home's is HOME_ID)
   *  on this account — for the harness the account is for. */
  | { type: "set_account"; projectId: string; account: string }
  /** Run one chat on this account over its project's; no account is
   *  that chat back on its project's for that harness. Home's is Home's. */
  | { type: "set_chat_account"; chatId: string; provider: AccountProvider; account?: string }
  | { type: "account_add"; provider: AccountProvider; name: string }
  | { type: "account_rename"; id: string; name: string }
  /** Forget an account of the user's own; its folder stays on disk. */
  | { type: "account_remove"; id: string }
  /** Sign in: a shell under the account's row runs the harness's login. */
  | { type: "account_sign_in"; id: string }
  | { type: "account_sign_out"; id: string }
  /** Look again at who every account is signed in as. */
  | { type: "account_refresh" }
  /** Live components for one project, over the setting in Settings: on,
   *  off, or "default" to follow the setting again. A chat's id names its
   *  project. */
  | { type: "set_mycelium"; projectId: string; mycelium: "on" | "off" | "default" }
  /* ── the ideas board (per PROJECT id, not per session) ──────────── */
  | { type: "idea_add"; projectId: string; text: string; attachments?: AttachmentUpload[] }
  /** `attachments`, when present, is the idea's whole list: one already
   *  stored is named by its id alone, a new one comes with its bytes. */
  | {
      type: "idea_update";
      projectId: string;
      ideaId: string;
      text?: string;
      done?: boolean;
      attachments?: DraftAttachmentUpload[];
    }
  | { type: "idea_remove"; projectId: string; ideaId: string }
  /* ── the component library (per PROJECT id) ─────────────────────── */
  /** Answer a naming card: the name the user settled on, or skip. */
  | {
      type: "component_named";
      requestId: string;
      name?: string;
      files?: string[];
      note?: string;
      skip?: boolean;
    }
  | {
      type: "component_update";
      projectId: string;
      componentId: string;
      name?: string;
      slug?: string;
      aliases?: string[];
      files?: string[];
      uses?: string[];
      tags?: string[];
      deps?: string[];
      note?: string;
      /** How to find it in the running app, so it can be photographed:
       *  the selector, and optionally the route and the clicks that bring
       *  it on screen (the page types all three as one path). */
      selector?: string;
      route?: string;
      clicks?: string[];
      /** false: the user says the sweep's guess is right ("Looks right") —
       *  it is no longer marked found, and its name is theirs. */
      found?: false;
      /** The declaration it starts from, `file#Symbol`; "" unties it. */
      root?: string;
    }
  /** The address of the project's live renders (server/mycelium.ts),
   *  answered as `component_play`. Asked again while a render is on
   *  screen: the playground stops some minutes after the last ask. */
  | { type: "component_play"; projectId: string }
  /** The project's design sheet (server/designSheet.ts), answered as
   *  `design_sheet`; asked again while the page is open. */
  | { type: "design_sheet_get"; projectId: string }
  /** What the user says of an item: a verdict (null takes it back), a
   *  note, pictures (data URLs). An approval keeps that version. */
  | {
      type: "design_review";
      projectId: string;
      id: string;
      verdict?: DesignVerdict | null;
      text?: string;
      images?: string[];
    }
  /** A changed item: keep what it is now, or put its own files back. */
  | { type: "design_keep"; projectId: string; id: string; keep: "new" | "old" }
  /** A screen to see and drive: this computer's own unless said
   *  (server/desks.ts); answered as `desk`. */
  | { type: "desk_open"; desk?: string }
  /** The computers agents' desks run on, each asked how it is, and the
   *  tailnet's Linux computers that could be one; answered as `desk_hosts`. */
  | { type: "desk_hosts_get" }
  /** Run desks on this Mac itself, or stop (server/localDesks.ts). */
  | { type: "desk_local_set"; on: boolean }
  /** Forget a desk host. */
  | { type: "desk_host_rm"; name: string }
  /** Make a computer on the tailnet a desk host, over SSH; each step comes
   *  as `desk_host_step`, the end as `desk_host_made`. */
  | { type: "desk_host_make"; name: string; user: string; address: string; password?: string }
  /** The desks agents have running, on every host; answered as `agent_desks`. */
  | { type: "agent_desks_get" }
  /** Whether mycelium is on this machine and, with a project, how its
   *  library stands against the code; answered as `mycelium`. `link`
   *  ties what can be tied first (a scan of the code). */
  | { type: "mycelium_get"; projectId?: string; link?: boolean }
  | { type: "component_remove"; projectId: string; componentId: string }
  | { type: "component_shot"; projectId: string; componentId: string; upload: AttachmentUpload }
  | { type: "component_unshot"; projectId: string; componentId: string; shotId: string }
  /**
   * Update everything: bring the library up to date with the code, name
   * what isn't named yet, and take a picture of every entry without a
   * current one — by selector, then in a "Library pictures" chat for the
   * rest (server/handlers/components.ts). `shots: false` does everything
   * but the pictures.
   */
  | { type: "components_sweep"; projectId: string; shots?: boolean }
  /** Read the repo whole and write the project's shape again (see
   *  server/catchup.ts) — answered with `catchup` as it goes. */
  | { type: "catchup_rebuild"; projectId: string }
  /** Read the project's chats and write its working memory again (see
   *  server/memory.ts) — answered with `recall` as it goes. */
  | { type: "memory_rebuild"; projectId: string }
  /** The architecture page wants a project's sheet — answered with `sheet`. */
  | { type: "sheet_get"; projectId: string }
  /** The user opening a layer that has no sheet yet: read that layer and
   *  write its sheet — answered with `catchup` as it goes, then `sheet`. */
  | { type: "layer_sheet_write"; projectId: string; slug: string }
  /** The user correcting the memory on the page: pin a line so nothing
   *  rewrites it, unpin it, strike it, bring back one that left the memory,
   *  or confirm one gathered from outside content. */
  | {
      type: "memory_line";
      projectId: string;
      part: MemoryPart;
      lineId: string;
      action: "pin" | "unpin" | "remove" | "restore" | "confirm";
    }
  /** The user's own line: a correction of `lineId`, or a new one. The
   *  user's lines are pinned. */
  | {
      type: "memory_write";
      projectId: string;
      part: MemoryPart;
      lineId?: string;
      text: string;
      why?: string;
    }
  /** The user correcting a line of the shape: `text` replaces the line at
   *  `index`, or, left out, strikes it. A map line reads "name — a, b". */
  | {
      type: "sheet_line";
      projectId: string;
      section: SheetSection;
      index: number;
      text?: string;
    }
  /** The same, for a line of one layer's sheet — or its summary, whole. */
  | {
      type: "layer_line";
      projectId: string;
      slug: string;
      section: LayerSection | "summary";
      index: number;
      text?: string;
    }
  /** The user has looked: take the star off one component, or off all of
   *  them (which is what leaving the page means). */
  | { type: "component_seen"; projectId: string; componentId?: string }
  /** Read a component's code for the library page — answered with
   *  `component_code`, to this window only. */
  | { type: "component_code"; projectId: string; componentId: string }
  /** The folder `ruri add` copies components into ("" forgets it). */
  | { type: "library_dir"; projectId: string; dir: string }
  /** Its picture and note still show it as it is: the "out of date" mark
   *  comes off without a new picture. */
  | { type: "component_current"; projectId: string; componentId: string }
  /* ── the vault ──────────────────────────────────────────────────── */
  /** Save (or overwrite) one credential. An absent `secret` keeps the
   *  stored value and edits only the fields around it. */
  /** Add or edit a secret. A new one goes to the ghostly vault when this
   *  machine has one that answers, and to ruri's own file otherwise.
   *  `generate` has the vault make the password (`secret` is then unused);
   *  `collection` says which shared collection a new one goes in, when the
   *  agent can see several. */
  | {
      type: "secret_save";
      id?: string;
      name: string;
      username?: string;
      note?: string;
      secret?: string;
      generate?: boolean;
      collection?: string;
    }
  | { type: "secret_remove"; id: string }
  /** Move one of ruri's own into the ghostly vault: stored there, then
   *  taken out of ruri's file. */
  | { type: "secret_move"; id: string }
  /** Ask the vault what is shared now. `full` reads every value again as
   *  well (the Refresh button); without it only the list is checked, and
   *  not more than once a minute (the page opening). */
  | { type: "vault_refresh"; full?: boolean }
  /** Look at the tailnet again: which devices are on, which serve a vault. */
  | { type: "vault_look" }
  /** Enroll ruri's agent with the vault at `server` (`ghostly init`), or
   *  check again how far that has got. `name` makes its account
   *  <name>@ghostly.local. */
  | { type: "vault_enroll"; server: string; name?: string }
  /** Set a vault up on a device of the tailnet (by its tailnet name): here,
   *  or over SSH as `user`, with `password` when a key won't do — used for
   *  that one sign-in and never kept. */
  | { type: "vault_setup"; host: string; user?: string; password?: string }
  /** Close signups on the vault just set up: from now on only addresses
   *  invited to an organization can register. `password` as for
   *  vault_setup, when the device's SSH wants one again. */
  | { type: "vault_signups_off"; password?: string }
  /** Install ghostly on this machine. */
  | { type: "vault_install" }
  /** Put the agent's password on this machine's clipboard for 30 seconds,
   *  to make its account with — it never comes to the page. */
  | { type: "vault_copy_password" }
  /** Put the job's card away. One still running is left to finish. */
  | { type: "vault_job_close" }
  /* ── skills ─────────────────────────────────────────────────────── */
  /** Re-scan global skills and this project's local ones. */
  | { type: "skills_refresh"; projectId?: string }
  /** Every slash command that means something here, for the composer's
   *  menu — ruri's own, the harness's, skills, custom command files. */
  | { type: "commands_refresh"; projectId?: string }
  /** Park a skill in skills-off/ or bring it back. */
  | { type: "skill_toggle"; projectId?: string; scope: "global" | "project"; name: string; on: boolean }
  /** `bmo add <source>` — into ~/.claude/skills, or the project's own. */
  | { type: "skill_install"; projectId?: string; scope: "global" | "project"; source: string }
  | { type: "skill_remove"; projectId?: string; scope: "global" | "project"; name: string }
  /** `bmo update` — pull whatever the sources changed. */
  | { type: "skill_update"; projectId?: string }
  /** Read one skill's SKILL.md, for the page to render. */
  | { type: "skill_read"; projectId?: string; scope: "global" | "project"; name: string }
  | { type: "tracker_add"; projectId: string; text: string; note?: string }
  | {
      type: "tracker_update";
      projectId: string;
      itemId: string;
      status?: TrackerStatus;
      note?: string;
      text?: string;
    }
  | { type: "tracker_remove"; projectId: string; itemId: string }
  /** Attach a pasted file to a tracker item's note / remove one again. */
  | { type: "tracker_attach"; projectId: string; itemId: string; upload: AttachmentUpload }
  | { type: "tracker_detach"; projectId: string; itemId: string; attachmentId: string }
  /** Finish a tracker review: liked items clear, needs-work become repeats,
   *  and the small model writes a fix-it prompt for the composer. */
  | { type: "tracker_review"; projectId: string }
  | { type: "toggle_star"; projectId: string }
  /** The sidebar rearranged (shared/sidebar.ts): a project or a folder
   *  carried to another place — into `folderId` or the top level, before
   *  `beforeId` there or at the end. */
  | { type: "sidebar_move"; id: string; folderId?: string; beforeId?: string }
  /** A new sidebar folder, under an id the window made up so it can show
   *  it at once. Around `projectId` — a project or a folder — it takes
   *  that one's place, with it inside; otherwise it is empty, at the top
   *  of the folder `insideId` (or of the list, without one). */
  | { type: "folder_add"; folderId: string; name: string; projectId?: string; insideId?: string }
  /** A folder renamed, or folded shut or opened. */
  | { type: "folder_set"; folderId: string; name?: string; collapsed?: boolean }
  /** A folder taken away; what was in it stays where it stood. Its agent,
   *  if it has one, is closed with it. */
  | { type: "folder_remove"; folderId: string }
  /** A folder's agent made, the first time it is opened; every window then
   *  has it in its projects (server/folderAgents.ts). */
  | { type: "folder_agent"; folderId: string }
  /** Whether a folder's agent is told when a project in it finishes or
   *  gets stuck. */
  | { type: "folder_agent_watch"; folderId: string; watch: boolean }
  /** Hide a project (or bring it back): it leaves the sidebar's list for
   *  the fold at the bottom, nothing about it closes. */
  | { type: "toggle_hidden"; projectId: string }
  /** Call a project what you like in the sidebar. The folder on disk is
   *  untouched; this is the name ruri shows and the Home agent answers to. */
  | { type: "rename_project"; projectId: string; name: string }
  /** Sessions mode: start a chat in a project, give a chat a name, or put
   *  one away (or bring it back) — `archived` false brings it back. */
  | { type: "new_session"; projectId: string }
  | { type: "rename_session"; sessionId: string; title: string }
  | { type: "archive_session"; sessionId: string; archived: boolean }
  /** midna watching a chat, or not: while it is, the chat's project's idle
   *  and blocked events reach midna's own hook (projectHooks.ts), with
   *  only the chats it watches in them. Kept on the chat (`watched`). */
  | { type: "set_chat_watch"; chatId: string; watch: boolean }
  | { type: "set_workspace"; path: string }
  | { type: "set_music_dir"; path: string }
  /** Cycle a model's star: none → starred → small-tasks → default → none. */
  | { type: "toggle_model_star"; model: string }
  /** Hand a role to a model outright (the tag dragged onto its row); the
   *  model is starred if it wasn't, and whoever held the role loses it. */
  | { type: "set_model_role"; model: string; role: ModelRole }
  /** The reasoning effort new chats and projects start at (one of
   *  EFFORT_LEVELS), as the default model is what they start on. Chats
   *  that were riding the old default keep it. */
  | { type: "set_default_effort"; effort: string }
  /** Wipe the Home chat (transcript + session) — it's ephemeral. */
  | { type: "reset_home" }
  /** Re-probe every installed harness's live model catalog. */
  | { type: "refresh_models" }
  /** Look at every harness now rather than on the hour (updating the ones
   *  left to themselves) — or, with `id`, update that one now. */
  | { type: "check_harnesses"; id?: string }
  /** Leave a harness to update itself, or to the user. */
  | { type: "set_harness_auto"; id: string; auto: boolean }
  /* ── integrations: MCP servers, plugins, marketplaces ─────────────── */
  /** What the harnesses have plugged in — with a project's own servers
   *  when `projectId` names one. Answered with `integrations`. */
  | { type: "integrations_get"; projectId?: string }
  /** Plugins on offer that match `query`. Answered with `plugins_found`. */
  | { type: "plugins_search"; harness: IntegrationHarness; query: string }
  /* ── project hooks ─────────────────────────────────────────────────── */
  /** The hooks and the latest deliveries. Answered with `hooks`. */
  | { type: "hooks_get" }
  /**
   * Change the global hooks, or with `projectId` that project's own. A
   * field left out stays as it is; "" clears it (`token` included).
   * `enabled` false turns that scope's own hooks off, kept as they are (for
   * the global ones, off for every project). For a project, `useGlobal`
   * false keeps the global hooks off it. `reset` puts
   * the global hooks back to the default, or takes the project's own away.
   * Every window hears `hooks`; a bad URL is answered with its `error`.
   */
  | {
      type: "hooks_set";
      projectId?: string;
      command?: string;
      url?: string;
      token?: string;
      enabled?: boolean;
      useGlobal?: boolean;
      reset?: boolean;
    }
  /** Send a `project.test` event: with `projectId`, to every hook that
   *  project's events go to, about it; without, to the global hooks. */
  | { type: "hooks_test"; projectId?: string }
  /** Design taste (server/gusteau.ts): where gusteau is, answered as `taste`. */
  | { type: "taste_get" }
  /** Run `gusteau learn --from-project` in this project's folder. */
  | { type: "taste_learn"; projectId: string }
  | { type: "mcp_add"; add: McpAdd; projectId?: string }
  | {
      type: "mcp_remove";
      harness: IntegrationHarness;
      name: string;
      scope: McpServerRow["scope"];
      projectId?: string;
    }
  | {
      type: "plugin_install";
      harness: IntegrationHarness;
      id: string;
      scope?: "user" | "project" | "local";
      projectId?: string;
    }
  | { type: "plugin_uninstall"; harness: IntegrationHarness; id: string }
  | { type: "plugin_enable"; harness?: IntegrationHarness; id: string; enabled: boolean }
  | { type: "marketplace_add"; harness: IntegrationHarness; source: string }
  | { type: "marketplace_remove"; harness: IntegrationHarness; name: string }
  /* ── the bridge (per channel) ───────────────────────────────────── */
  /** Bring what the session is driving on screen, in front, for the user
   *  to work in. `projectId` is the channel id, as everywhere else. */
  | { type: "bridge_takeover"; projectId: string }
  /** Hide it again — the session keeps driving it. */
  | { type: "bridge_release"; projectId: string }
  /** Close it: the window is destroyed, launched apps are quit. */
  | { type: "bridge_close"; projectId: string }
  /** Keep one window preference on this machine. An empty value forgets it. */
  | { type: "set_pref"; key: string; value: string }
  /** Keep a picture for the peek band; answered with picture_stored. */
  | { type: "store_picture"; upload: AttachmentUpload }
  /** Carry the window with the cursor, from a press on the peek band —
   *  which, while ruri is in use, sees the pointer instead of being part
   *  of the title bar's drag region. */
  | { type: "window_drag"; phase: WindowDragPhase }
  /** Let other devices use this computer, or stop (server/sharing.ts). */
  | { type: "sharing_set"; on: boolean }
  /** An invite for one more device — sharing is turned on if it was off. */
  | { type: "sharing_invite" }
  /** A QR code that pairs one phone, read-only — sharing is turned on if
   *  it was off. */
  | { type: "sharing_phone" }
  /** Unpair a device: its key stops working and its windows are closed. */
  | { type: "sharing_forget"; deviceId: string }
  /** Let a phone paired to read the status only see and send chats too:
   *  its key's scope widened to "phone", from this computer's own window. */
  | { type: "sharing_allow_send"; deviceId: string }
  /** The talk page opened: send who may message whom, and what has been
   *  said lately. Answered with `talk`. */
  | { type: "talk_get" }
  /** The talk page's limits, whole. */
  | { type: "talk_set"; policy: TalkPolicy }
  /** The trusted agents page opened. Answered with `trusted`. */
  | { type: "trusted_get" }
  /** The projects whose chats the user trusts to decide in their place,
   *  whole, in the order they are asked. Only a window may say so: no
   *  agent's tool reaches this. */
  | { type: "trusted_set"; projects: string[] }
  /** The team page opened on a project: answered with `team`, and kept
   *  up to date while it is open. */
  | { type: "team_get"; projectId: string }
  /** The user doing to a member what the lead can: restart its process,
   *  compact or clear its conversation, or retire it. */
  | { type: "team_member"; memberId: string; action: TeamAction };

export type ServerMessage =
  | {
      type: "snapshot";
      /** In the order the sidebar stands them (ProjectStore keeps them so). */
      projects: Project[];
      /** The sidebar's order and folders (shared/sidebar.ts). */
      sidebar: SidebarLayout;
      /** The tail of each channel's transcript (its last TRANSCRIPT_TAIL
       *  events): enough for the Home board's lines. A chat that opens
       *  asks for the whole thing (`transcript_get`). */
      transcripts: Record<string, TranscriptEvent[]>;
      statuses: Record<string, ProjectStatus>;
      /** Every chat with agents or scripts running in the background. */
      work: Record<string, BackgroundWork>;
      permissions: PermissionRequest[];
      models: ModelChoice[];
      /** Recall notes per project, keyed by the turn's user-event id. */
      summaries: Record<string, Record<string, TurnNote>>;
      /** Feature-tracker checklists per project. */
      tracker: Record<string, TrackerItem[]>;
      /** Ideas boards, keyed by PROJECT id. */
      ideas: Record<string, Idea[]>;
      /** Component libraries, keyed by PROJECT id. */
      components: Record<string, NamedComponent[]>;
      /** Where each project's library installs to, when that is set. */
      componentDirs: Record<string, string>;
      /** The vault's names (never its values). */
      secrets: SecretMeta[];
      /** The ghostly vault as this machine has it, when it has one. */
      vault: VaultState;
      /** App-side prompt queues per channel (visible entries only). */
      queued: Record<string, QueuedPrompt[]>;
      /** Channels whose queue is standing by, and why. */
      queuesHeld: Record<string, QueueHold>;
      /** Every account a harness can run on (server/accounts.ts). */
      accounts: AccountInfo[];
      /** Limit windows per account (empty until the first read): `claude`
       *  is the work account's, `codex` the default Codex one's, the rest
       *  under usageKey(provider, id). */
      usage: Record<string, UsageLimits>;
      /** Context occupancy per channel (Claude sessions that have run). */
      contexts: Record<string, ContextUsage>;
      /** How the turn in flight is getting on, per channel. Only channels
       *  actually running a turn are in here. */
      turns: Record<string, TurnProgress>;
      /** What each project has spent, keyed by PROJECT id (Home under its own). */
      stats: Record<string, ProjectStats>;
      /** When each project's catch-up brief was last built from the repo. */
      catchups: Record<string, { built?: number }>;
      /** Whether the host can show a native folder-picker dialog. */
      canPickFolder: boolean;
      /** Whether the host can read and ask for macOS grants (the desktop app). */
      canPermissions: boolean;
      /** The server's OS (process.platform): "darwin", "linux". */
      platform: string;
      /** The workspace root the Home agent manages (where projects live). */
      workspaceDir: string;
      /** Where the music player's playlists live. */
      musicDir: string;
      /** The Home agent's model/permission settings. */
      home: HomeSettings;
      /** Starred model ids — the composer picker shows only these. */
      starredModels: string[];
      /** The double-starred small-tasks model ("" = the built-in default). */
      smallModel: string;
      /** The model that writes and checks the projects' memory. */
      memoryModel: string;
      /** The model new chats and projects start on: the one crowned in
       *  Settings, else the catalog's own default. Always an id, never "". */
      defaultModel: string;
      /** The reasoning effort new chats and projects start at: the one
       *  chosen in Settings, else DEFAULT_EFFORT. */
      defaultEffort: string;
      /** The local account name shown on the sidebar's account bar. */
      user: string;
      /** Every harness on this machine, as the updater last saw it. */
      harnesses: HarnessInfo[];
      /** A round of the updater is going. */
      harnessesChecking?: boolean;
      /** This machine's window preferences (theme, the theme clock, which
       *  folders are unfolded, the player's volume) — the window's own
       *  storage is a cache of these, not the other way round. */
      prefs: Record<string, string>;
      /** Unsent composer prompts per channel, waiting where they were left. */
      composerDrafts: Record<string, ComposerDraftState>;
      /** What the bridge is showing per channel (see BridgeState). */
      bridges: Record<string, BridgeState>;
      /** The agents the user started from each chat's agents page. */
      crew: Record<string, SubagentState[]>;
      /** Whether other devices may use this computer, and who they are. */
      sharing: SharingInfo;
      /** Set when this window is on another device, come in through
       *  sharing: which device this computer knows it as. */
      remoteDevice?: { id: string; name: string };
      /** What projects are serving on this computer's ports. */
      ports?: OpenPort[];
    }
  | { type: "projects"; projects: Project[] }
  | { type: "accounts"; accounts: AccountInfo[] }
  /** The sidebar's arrangement, whole, whenever it changes. */
  | { type: "sidebar"; sidebar: SidebarLayout }
  /** A chat's unsent prompt changed on another device (another window, or
   *  the phone): the composer takes its words unless it is being typed in,
   *  and its files — the whole list as it stands now, each on file at its
   *  `url` — whenever they are said. No list: the files are as they were. */
  | { type: "composer_draft"; projectId: string; text: string; attachments?: DraftAttachment[] }
  | { type: "folder_picked"; path: string | null; target?: PickTarget }
  /** Sharing changed: turned on or off, a device paired, came or went. */
  | { type: "sharing"; sharing: SharingInfo }
  /** What projects are serving on this computer's ports changed
   *  (server/ports.ts). */
  | { type: "ports"; ports: OpenPort[] }
  /** The invite a window asked for: six words that pair one device, once,
   *  until `expires` (server/invite.ts). */
  | { type: "sharing_invite"; words: string[]; expires: number }
  /** The phone code a window asked for: its ruri:// link and that link as
   *  a QR code (an SVG), good for one phone, once, until `expires`
   *  (server/sharing.ts phoneCode). */
  | { type: "sharing_phone"; link: string; qr: string; expires: number }
  /** Where a store_picture is served from now — null if it could not be kept. */
  | { type: "picture_stored"; id: string; url: string | null }
  /** The grants, and the privacy database's rows behind them. */
  | { type: "permissions"; items: PermissionState[]; rows: TccRow[] }
  /** A turn's recall notes, after one half of them was written. */
  | { type: "turn_summary"; projectId: string; turnId: string; note: TurnNote }
  /** A project's ideas board. */
  | { type: "ideas"; projectId: string; items: Idea[] }
  /** A project's component library, and the folder it installs to. */
  | { type: "components"; projectId: string; items: NamedComponent[]; dir?: string }
  /** A component's code, as the library page asked for it. */
  | { type: "component_code"; projectId: string; componentId: string; files: ComponentFile[] }
  /** How the repo sweep is getting on. `busy` drives the button; `note` is
   *  the one line under it, and is what the sweep is doing right now. */
  | { type: "sweep"; projectId: string; busy: boolean; note?: string }
  /** The project's shape being rebuilt from the repo, and when the repo
   *  was last read whole for it. */
  | { type: "catchup"; projectId: string; busy: boolean; built?: number; note?: string }
  /** The project's memory being rebuilt from its chats. */
  | { type: "recall"; projectId: string; busy: boolean; note?: string }
  /** A project's sheet: to the window that asked, and to every window as
   *  it changes — with where each memory line came from, and the repo as
   *  git has it now. */
  | {
      type: "sheet";
      projectId: string;
      sheet: ProjectSheet;
      sources?: Record<string, SourceLabel>;
      git?: SheetGit;
    }
  /** The vault, names only — values never leave the server. */
  | { type: "secrets"; items: SecretMeta[] }
  | { type: "vault"; state: VaultState }
  /** Installed skills: every global one, plus the named project's own.
   *  `note` carries what bmo said when a command just ran. */
  | { type: "skills"; projectId?: string; skills: SkillInfo[]; note?: string; busy?: boolean }
  /** The slash commands the composer offers, for the named project. */
  | { type: "commands"; projectId?: string; commands: CommandInfo[] }
  /** One skill's SKILL.md, frontmatter stripped — markdown, to be rendered. */
  | { type: "skill_body"; name: string; scope: "global" | "project"; body: string }
  | { type: "tracker"; projectId: string; items: TrackerItem[] }
  | { type: "workspace"; path: string }
  | { type: "music_dir"; path: string }
  | { type: "home_settings"; home: HomeSettings }
  /** This machine's window preferences, after one of them changed. */
  | { type: "prefs"; prefs: Record<string, string> }
  | { type: "starred_models"; models: string[] }
  | { type: "small_model"; model: string }
  | { type: "memory_model"; model: string }
  | { type: "default_model"; model: string }
  | { type: "default_effort"; effort: string }
  | { type: "integrations"; projectId?: string; integrations: Integrations }
  /** The hooks and their latest deliveries, to every window when either
   *  changes — and `error` to the one whose change was refused. */
  | { type: "hooks"; hooks: HooksView; error?: string }
  /** Where gusteau is on this machine (null: not installed), and what a
   *  "Learn from project" the window asked for came back with. */
  | { type: "taste"; found: string | null; learned?: { ok: boolean; output: string } }
  /** Where myc is on this machine (null: not installed) and, for a project
   *  asked about, how many components in its code aren't in the library. */
  | { type: "mycelium"; found: string | null; projectId?: string; unnamed?: number }
  /** Where a project's components render live, or why they can't. */
  | { type: "component_play"; projectId: string; url?: string; error?: string }
  /** A project's design sheet and where its frames render — or why not;
   *  `said`, what the last action came back with when it didn't go. */
  /** A screen a window asked for: the desk and a token good for it alone,
   *  loaded from this server under /desk/ — or why it can't be. */
  | { type: "desk"; desk?: string; token?: string; error?: string }
  | {
      type: "desk_hosts";
      hosts: DeskHost[];
      candidates: DeskHostCandidate[];
      /** This Mac as a desk host, when this ruri can run desks here. */
      local?: { name: string; on: boolean };
      error?: string;
    }
  | { type: "desk_host_step"; address: string; step: string }
  | { type: "desk_host_made"; address: string; ok: boolean; error?: string; needs?: "password" }
  | { type: "agent_desks"; desks: AgentDesk[] }
  | {
      type: "design_sheet";
      projectId: string;
      url?: string;
      sheet?: DesignSheet;
      error?: string;
      said?: string;
    }
  /** Who may message whom, and the latest messages between agents. */
  | { type: "talk"; policy: TalkPolicy; letters: TalkLetter[] }
  /** The agents the user trusts to decide in their place. */
  | { type: "trusted"; agents: TrustedAgent[] }
  /** A project's team as it stands: its members, its liaison once an
   *  outside agent has written, the layers of its stack no member holds
   *  yet, and how many are at work across ruri. */
  | {
      type: "team";
      projectId: string;
      members: TeamMember[];
      liaison?: TeamLiaison;
      freeLayers: Array<{ slug: string; name: string }>;
      budget: TeamBudget;
      /** A project run on workers: its newest tasks, open ones first, and
       *  how many of its workers may work at once. */
      tasks?: TeamTask[];
      workerCap?: number;
    }
  | { type: "plugins_found"; harness: IntegrationHarness; query: string; plugins: PluginRow[]; total: number }
  /** How a change to the integrations went, in words. */
  | { type: "integration_done"; ok: boolean; message: string }
  /** Every harness on this machine, as the updater last saw it —
   *  `checking` while a round is still going. */
  | { type: "harnesses"; harnesses: HarnessInfo[]; checking?: boolean }
  | { type: "home_reset" }
  /** The app-side prompt queue for a channel (visible, editable entries).
   *  `held` = standing by, and why: nothing goes out until the next prompt
   *  pulls it along, or it is sent on by hand. */
  | { type: "queued"; projectId: string; items: QueuedPrompt[]; held?: QueueHold }
  /** Transcript events were removed (a command chip was clicked away). */
  | { type: "events_removed"; projectId: string; eventIds: string[] }
  /** A whole transcript at once — a chat's, asked for when it opens
   *  (transcript_get). */
  | {
      type: "transcript";
      projectId: string;
      events: TranscriptEvent[];
      summaries: Record<string, TurnNote>;
      /** The outline of what came before `events` — the exchanges the
       *  chat shows folded above its newest compaction. Absent: none. */
      earlier?: EarlierItem[];
    }
  /** A chat's history: every event before its newest compaction mark —
   *  asked for when one of its exchanges is opened in full. */
  | { type: "history"; projectId: string; events: TranscriptEvent[] }
  /** A session you asked for exists (new_session) — go there. Sent to the
   *  asker alone. */
  | { type: "open_session"; projectId: string }
  /** What a project has on disk from outside ruri (see recent_list). */
  | { type: "recent"; projectId: string; items: RecentSession[] }
  /** A finished tracker review's generated prompt, for the composer. */
  | { type: "review_prompt"; projectId: string; text: string }
  /** Text for a channel's composer (a rewound prompt, back for editing). */
  | { type: "compose"; projectId: string; text: string; attachments?: Attachment[] }
  /** Fresh limit windows per provider id (the usage gauges). */
  | { type: "usage"; limits: Record<string, UsageLimits> }
  /** A channel's context occupancy changed (after an API call). */
  | { type: "context"; projectId: string; context: ContextUsage }
  /** The running turn got further along — or, with null, ended. Sent on a
   *  throttle while the turn runs, so the working line keeps its count. */
  | { type: "turn"; projectId: string; turn: TurnProgress | null }
  /** A project's spending changed (a turn finished). Keyed by PROJECT id. */
  | { type: "stats"; projectId: string; stats: ProjectStats }
  | { type: "resources"; resources: Resources }
  | { type: "event"; projectId: string; event: TranscriptEvent }
  /** A subagent's log so far (`key` is its SubagentState.key). */
  | { type: "agent_log"; projectId: string; key: string; events: TranscriptEvent[] }
  /** Something a subagent just did — for its log, never the chat. */
  | { type: "agent_event"; projectId: string; key: string; event: TranscriptEvent }
  /** The agents the user started in a chat (its crew), as they now stand. */
  | { type: "crew"; projectId: string; agents: SubagentState[] }
  | { type: "delta"; projectId: string; messageId: string; delta: string }
  /** The reply in progress as it stands, replacing whatever the window
   *  holds (null = none streaming) — for a chat that has just been opened,
   *  whose deltas went nowhere while it was not on screen. */
  | { type: "reply"; projectId: string; draft: { messageId: string; text: string } | null }
  /** Every chat's last few events, for Home's projects page as it opens:
   *  the chats not on screen stopped hearing about their work. */
  | { type: "tails"; transcripts: Record<string, TranscriptEvent[]> }
  | { type: "status"; projectId: string; status: ProjectStatus }
  /** A chat's background work changed — the agents and scripts it has
   *  running whether or not a turn is. Absent from the map = none. */
  | { type: "work"; projectId: string; work?: BackgroundWork }
  | { type: "permission_request"; request: PermissionRequest }
  | { type: "permission_resolved"; requestId: string }
  | { type: "models"; models: ModelChoice[] }
  /** The bridge did something for a channel, or closed: what it is showing
   *  now, or null when there is nothing left to show. */
  | { type: "bridge"; projectId: string; state: BridgeState | null }
  /** This channel's shell tabs, in the order they are shown. None: its
   *  last shell was quit or closed, and the pane closes. */
  | { type: "terminal_tabs"; projectId: string; tabs: string[] }
  /** Shell output. `replay` marks the scrollback a fresh attach gets. */
  | { type: "terminal_data"; projectId: string; termId: string; data: string; replay?: boolean }
  | { type: "terminal_exit"; projectId: string; termId: string; note: string }
  /** A prompt with a `clientId` arrived, and where it went: into the
   *  transcript as a user event (`event`), into the queue as an entry
   *  (`queued`) — each under that id — or somewhere the window's guess has
   *  no counterpart for (`other`: ruri's /compact, a prompt that was only
   *  commands) — or nowhere, because it failed on its way (`failed`: the
   *  window gives its words back). To the sender alone, after whatever the
   *  prompt changed has gone out. */
  | { type: "sent"; projectId: string; clientId: string; as: "event" | "queued" | "other" | "failed" }
  /** The answer to `ping`. */
  | { type: "pong" }
  | { type: "error"; message: string };
