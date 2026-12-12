import { z } from "zod";
import { EFFORT_LEVELS, type ClientMessage } from "./protocol.js";

/**
 * The wire protocol, checked at runtime. handleMessage used to take
 * JSON.parse's word for what a message was; a page with the token can
 * still send anything, and a field of the wrong shape landed in code that
 * trusted the type. Every member of ClientMessage has an arm here, and the
 * `z.ZodType<ClientMessage>` annotation is the check that they agree: an
 * arm whose output is not assignable to the type fails typecheck. Unknown
 * fields are dropped (z.object's default), so nothing the type does not
 * name gets through either.
 */

/** Ids (sessions, projects, items, requests): short, never empty. */
const id = z.string().min(1).max(500);
/** A window's own name for something it shows ahead of the server (a
 *  prompt's bubble): a UUID, since the server makes it the id of an event
 *  that sits in the transcript among ids it minted itself — or "midna-"
 *  and a UUID, how midna (~/.midna/rc.mjs) marks the prompts it sends, so
 *  it is woken only for those. Nothing else. */
const clientId = z
  .string()
  .regex(
    /^(?:midna-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "a UUID, or midna- and a UUID",
  );
/** The harnesses whose MCP servers and plugins ruri manages. */
const integrationHarness = z.enum(["claude", "codex", "antigravity"]);
/** The harnesses with accounts ruri tracks. */
const accountProvider = z.enum(["claude", "codex", "antigravity"]);
/** Free text a person or a model wrote: generous, but not unbounded. */
const text = z.string().max(2_000_000);
/** A short label — a name, a model id, a scope. */
const label = z.string().max(2_000);
/** A path on disk. */
const filePath = z.string().max(4_000);
/** Base64 bytes of an upload. The socket's own payload cap (ws, 100 MiB)
 *  is the real limit; this only keeps the type honest above it. */
const bytes = z.string().max(150_000_000);

const attachmentKind = z.enum(["image", "video", "file"]);

const memoryPart = z.enum(["now", "decisions", "worked", "failed", "gotchas", "open"]);
/** Which projects a project's agents may reach (server/talk.ts), and the
 *  whole set of rules. A few thousand projects is far more than anyone
 *  keeps open. */
const talkRule = z.object({
  to: z.enum(["anyone", "listed", "nobody"]),
  projects: z.array(id).max(5_000),
});
const talkPolicy = z.object({
  everyone: talkRule,
  projects: z.record(id, talkRule),
});
const permissionMode = z.enum(["default", "acceptEdits", "plan", "bypassPermissions"]);
const permissionId = z.enum([
  "accessibility",
  "screen",
  "automation",
  "fullDisk",
  "desktop",
  "documents",
  "downloads",
  "removable",
  "network",
]);
const pickTarget = z.enum(["workspace", "music"]);
const trackerStatus = z.enum(["open", "liked", "rejected"]);
const modelRole = z.enum(["small", "default", "memory"]);
const skillScope = z.enum(["global", "project"]);

const draftRegion = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  n: z.number().int(),
});

const attachmentBase = {
  id,
  kind: attachmentKind,
  mediaType: z.string().max(200),
  name: z.string().max(1_000),
  n: z.number().int().min(0),
  url: z.string().max(2_000).optional(),
};

const attachmentUpload = z.object({
  ...attachmentBase,
  data: bytes,
  picture: bytes.optional(),
  regions: z
    .array(
      z.object({
        n: z.number().int(),
        data: bytes,
        mediaType: z.string().max(200),
        rect: draftRegion.omit({ n: true }).optional(),
      }),
    )
    .optional(),
});

const draftAttachmentUpload = z.object({
  ...attachmentBase,
  data: bytes.optional(),
  regions: z.array(draftRegion).optional(),
});

const askAnswers = z.object({
  answers: z.record(z.string(), z.string().max(100_000)),
  annotations: z
    .record(
      z.string(),
      z.object({ preview: z.string().max(100_000).optional(), notes: z.string().max(100_000).optional() }),
    )
    .optional(),
  response: z.string().max(100_000).optional(),
  values: z.record(z.string(), z.array(z.string().max(100_000))).optional(),
});

const projectId = { projectId: id };
const optionalProjectId = { projectId: id.optional() };

export const clientMessageSchema: z.ZodType<ClientMessage> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_project"), name: label, path: filePath, folder: label.optional() }),
  z.object({ type: z.literal("pick_folder"), target: pickTarget.optional() }),
  z.object({ type: z.literal("permissions_check") }),
  z.object({ type: z.literal("permissions_request"), id: permissionId.optional() }),
  z.object({ type: z.literal("remove_project"), ...projectId }),
  z.object({
    type: z.literal("send"),
    ...projectId,
    text,
    attachments: z.array(attachmentUpload).optional(),
    now: z.literal(true).optional(),
    clientId: clientId.optional(),
    notify: z.literal(true).optional(),
  }),
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("queue_remove"), ...projectId, itemId: id }),
  z.object({ type: z.literal("queue_move"), ...projectId, itemId: id, beforeId: id.optional() }),
  z.object({ type: z.literal("queue_merge"), ...projectId, itemId: id, intoId: id }),
  z.object({ type: z.literal("queue_unmerge"), ...projectId, itemId: id }),
  z.object({ type: z.literal("queue_edit"), ...projectId, itemId: id }),
  z.object({
    type: z.literal("queue_update"),
    ...projectId,
    itemId: id,
    text,
    attachments: z.array(attachmentUpload).optional(),
  }),
  z.object({ type: z.literal("queue_edit_cancel"), ...projectId, itemId: id }),
  z.object({ type: z.literal("queue_send"), ...projectId }),
  z.object({ type: z.literal("queue_now"), ...projectId, itemId: id }),
  z.object({ type: z.literal("remove_event"), ...projectId, eventId: id }),
  z.object({ type: z.literal("agent_log"), ...projectId, key: id }),
  z.object({ type: z.literal("agent_start"), ...projectId, key: id, text, model: label.optional() }),
  z.object({ type: z.literal("agent_send"), ...projectId, key: id, text }),
  z.object({ type: z.literal("agent_stop"), ...projectId, key: id }),
  z.object({ type: z.literal("rewind"), ...projectId, eventId: id }),
  z.object({ type: z.literal("recent_list"), ...projectId }),
  z.object({ type: z.literal("transcript_get"), ...projectId, prefetch: z.literal(true).optional() }),
  z.object({
    type: z.literal("view"),
    channels: z.array(id).max(1_000),
    live: z.boolean(),
    board: z.boolean().optional(),
    meters: z.boolean().optional(),
    awake: z.boolean().optional(),
  }),
  z.object({ type: z.literal("history_get"), ...projectId }),
  z.object({ type: z.literal("recent_import"), ...projectId, id }),
  z.object({
    type: z.literal("draft"),
    ...projectId,
    text,
    attachments: z.array(draftAttachmentUpload).optional(),
  }),
  z.object({ type: z.literal("interrupt"), ...projectId }),
  z.object({ type: z.literal("terminal_list"), ...projectId }),
  z.object({ type: z.literal("terminal_new"), ...projectId }),
  // sizes are checked again where they are used (terminal.ts): a bad one
  // there falls back to a default rather than refusing the tab
  z.object({
    type: z.literal("terminal_open"),
    ...projectId,
    termId: id,
    cols: z.number(),
    rows: z.number(),
  }),
  z.object({ type: z.literal("terminal_input"), ...projectId, termId: id, data: z.string().max(1_000_000) }),
  z.object({
    type: z.literal("terminal_resize"),
    ...projectId,
    termId: id,
    cols: z.number(),
    rows: z.number(),
  }),
  z.object({ type: z.literal("terminal_close"), ...projectId, termId: id }),
  z.object({
    type: z.literal("permission_response"),
    requestId: id,
    allow: z.boolean(),
    always: z.boolean().optional(),
  }),
  z.object({ type: z.literal("question_response"), requestId: id, answers: askAnswers.optional() }),
  z.object({ type: z.literal("set_model"), ...projectId, model: label }),
  z.object({ type: z.literal("set_permission_mode"), ...projectId, mode: permissionMode }),
  z.object({ type: z.literal("set_effort"), ...projectId, effort: z.string().max(32) }),
  z.object({ type: z.literal("set_account"), ...projectId, account: z.string().min(1).max(64) }),
  z.object({
    type: z.literal("set_chat_account"),
    chatId: id,
    provider: accountProvider,
    account: z.string().min(1).max(64).optional(),
  }),
  z.object({
    type: z.literal("account_add"),
    provider: accountProvider,
    name: z.string().trim().min(1).max(64),
  }),
  z.object({
    type: z.literal("account_rename"),
    id: z.string().min(1).max(64),
    name: z.string().trim().min(1).max(64),
  }),
  z.object({ type: z.literal("account_remove"), id: z.string().min(1).max(64) }),
  z.object({ type: z.literal("account_sign_in"), id: z.string().min(1).max(64) }),
  z.object({ type: z.literal("account_sign_out"), id: z.string().min(1).max(64) }),
  z.object({ type: z.literal("account_refresh") }),
  z.object({ type: z.literal("set_mycelium"), ...projectId, mycelium: z.enum(["on", "off", "default"]) }),
  z.object({
    type: z.literal("idea_add"),
    ...projectId,
    text,
    attachments: z.array(attachmentUpload).max(50).optional(),
  }),
  z.object({
    type: z.literal("idea_update"),
    ...projectId,
    ideaId: id,
    text: text.optional(),
    done: z.boolean().optional(),
    attachments: z.array(draftAttachmentUpload).max(50).optional(),
  }),
  z.object({ type: z.literal("idea_remove"), ...projectId, ideaId: id }),
  z.object({
    type: z.literal("component_named"),
    requestId: id,
    name: label.optional(),
    files: z.array(filePath).max(1_000).optional(),
    note: text.optional(),
    skip: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("component_update"),
    ...projectId,
    componentId: id,
    name: label.optional(),
    slug: label.optional(),
    aliases: z.array(label).max(100).optional(),
    files: z.array(filePath).max(1_000).optional(),
    uses: z.array(filePath).max(1_000).optional(),
    tags: z.array(label).max(100).optional(),
    deps: z.array(label).max(200).optional(),
    note: text.optional(),
    selector: label.optional(),
    route: label.optional(),
    clicks: z.array(label).max(100).optional(),
    found: z.literal(false).optional(),
    root: filePath.optional(),
  }),
  z.object({ type: z.literal("component_play"), ...projectId }),
  z.object({ type: z.literal("design_sheet_get"), ...projectId }),
  z.object({
    type: z.literal("design_review"),
    ...projectId,
    id,
    verdict: z.enum(["approve", "change", "discuss"]).nullable().optional(),
    text: text.optional(),
    images: z.array(bytes).max(20).optional(),
  }),
  z.object({ type: z.literal("design_keep"), ...projectId, id, keep: z.enum(["new", "old"]) }),
  z.object({ type: z.literal("desk_open"), desk: z.string().max(200).optional() }),
  z.object({ type: z.literal("desk_hosts_get") }),
  z.object({ type: z.literal("desk_local_set"), on: z.boolean() }),
  z.object({ type: z.literal("desk_host_rm"), name: z.string().min(1).max(200) }),
  z.object({
    type: z.literal("desk_host_make"),
    name: z.string().min(1).max(200),
    user: z.string().min(1).max(100),
    address: z.string().min(1).max(255),
    password: z.string().max(1000).optional(),
  }),
  z.object({ type: z.literal("agent_desks_get") }),
  z.object({ type: z.literal("mycelium_get"), projectId: id.optional(), link: z.boolean().optional() }),
  z.object({ type: z.literal("component_remove"), ...projectId, componentId: id }),
  z.object({ type: z.literal("component_shot"), ...projectId, componentId: id, upload: attachmentUpload }),
  z.object({ type: z.literal("component_unshot"), ...projectId, componentId: id, shotId: id }),
  z.object({ type: z.literal("components_sweep"), ...projectId, shots: z.boolean().optional() }),
  z.object({ type: z.literal("catchup_rebuild"), ...projectId }),
  z.object({ type: z.literal("memory_rebuild"), ...projectId }),
  z.object({ type: z.literal("sheet_get"), ...projectId }),
  z.object({ type: z.literal("layer_sheet_write"), ...projectId, slug: z.string() }),
  z.object({
    type: z.literal("memory_line"),
    ...projectId,
    part: memoryPart,
    lineId: id,
    action: z.enum(["pin", "unpin", "remove", "restore", "confirm"]),
  }),
  z.object({
    type: z.literal("memory_write"),
    ...projectId,
    part: memoryPart,
    lineId: id.optional(),
    text: label.min(1),
    why: label.optional(),
  }),
  z.object({
    type: z.literal("sheet_line"),
    ...projectId,
    section: z.enum(["features", "map", "layout", "run", "conventions"]),
    index: z.number().int().min(0).max(1000),
    text: label.min(1).optional(),
  }),
  z.object({
    type: z.literal("layer_line"),
    ...projectId,
    slug: id,
    section: z.enum(["summary", "map", "files", "rules", "edges"]),
    index: z.number().int().min(0).max(1000),
    text: label.min(1).optional(),
  }),
  z.object({ type: z.literal("component_seen"), ...projectId, componentId: id.optional() }),
  z.object({ type: z.literal("component_code"), ...projectId, componentId: id }),
  z.object({ type: z.literal("library_dir"), ...projectId, dir: filePath }),
  z.object({ type: z.literal("component_current"), ...projectId, componentId: id }),
  z.object({
    type: z.literal("secret_save"),
    id: id.optional(),
    name: label,
    username: label.optional(),
    note: text.optional(),
    secret: z.string().max(100_000).optional(),
    generate: z.boolean().optional(),
    collection: label.optional(),
  }),
  z.object({ type: z.literal("secret_remove"), id }),
  z.object({ type: z.literal("secret_move"), id }),
  z.object({ type: z.literal("vault_refresh"), full: z.boolean().optional() }),
  z.object({ type: z.literal("vault_look") }),
  z.object({
    type: z.literal("vault_enroll"),
    server: z.string().url().max(500),
    name: z
      .string()
      .regex(/^[a-z0-9][a-z0-9._-]{0,62}$/i)
      .optional(),
  }),
  z.object({
    type: z.literal("vault_setup"),
    host: z.string().min(1).max(253),
    user: z
      .string()
      .regex(/^[a-z_][a-z0-9._-]{0,31}$/i)
      .optional(),
    password: z.string().max(1_000).optional(),
  }),
  z.object({ type: z.literal("vault_signups_off"), password: z.string().max(1_000).optional() }),
  z.object({ type: z.literal("vault_install") }),
  z.object({ type: z.literal("vault_copy_password") }),
  z.object({ type: z.literal("vault_job_close") }),
  z.object({ type: z.literal("skills_refresh"), ...optionalProjectId }),
  z.object({ type: z.literal("commands_refresh"), ...optionalProjectId }),
  z.object({
    type: z.literal("skill_toggle"),
    ...optionalProjectId,
    scope: skillScope,
    name: label,
    on: z.boolean(),
  }),
  z.object({ type: z.literal("skill_install"), ...optionalProjectId, scope: skillScope, source: label }),
  z.object({ type: z.literal("skill_remove"), ...optionalProjectId, scope: skillScope, name: label }),
  z.object({ type: z.literal("skill_update"), ...optionalProjectId }),
  z.object({ type: z.literal("skill_read"), ...optionalProjectId, scope: skillScope, name: label }),
  z.object({ type: z.literal("tracker_add"), ...projectId, text, note: text.optional() }),
  z.object({
    type: z.literal("tracker_update"),
    ...projectId,
    itemId: id,
    status: trackerStatus.optional(),
    note: text.optional(),
    text: text.optional(),
  }),
  z.object({ type: z.literal("tracker_remove"), ...projectId, itemId: id }),
  z.object({ type: z.literal("tracker_attach"), ...projectId, itemId: id, upload: attachmentUpload }),
  z.object({ type: z.literal("tracker_detach"), ...projectId, itemId: id, attachmentId: id }),
  z.object({ type: z.literal("tracker_review"), ...projectId }),
  z.object({ type: z.literal("toggle_star"), ...projectId }),
  z.object({ type: z.literal("toggle_hidden"), ...projectId }),
  z.object({ type: z.literal("sidebar_move"), id, folderId: id.optional(), beforeId: id.optional() }),
  z.object({
    type: z.literal("folder_add"),
    folderId: clientId,
    name: label,
    projectId: id.optional(),
    insideId: id.optional(),
  }),
  z.object({
    type: z.literal("folder_set"),
    folderId: id,
    name: label.optional(),
    collapsed: z.boolean().optional(),
  }),
  z.object({ type: z.literal("folder_remove"), folderId: id }),
  z.object({ type: z.literal("folder_agent"), folderId: id }),
  z.object({ type: z.literal("folder_agent_watch"), folderId: id, watch: z.boolean() }),
  z.object({ type: z.literal("rename_project"), ...projectId, name: label }),
  z.object({ type: z.literal("new_session"), ...projectId }),
  z.object({ type: z.literal("rename_session"), sessionId: id, title: label }),
  z.object({ type: z.literal("archive_session"), sessionId: id, archived: z.boolean() }),
  z.object({ type: z.literal("set_chat_watch"), chatId: id, watch: z.boolean() }),
  z.object({ type: z.literal("set_workspace"), path: filePath }),
  z.object({ type: z.literal("set_music_dir"), path: filePath }),
  z.object({ type: z.literal("toggle_model_star"), model: label }),
  z.object({ type: z.literal("set_model_role"), model: label, role: modelRole }),
  z.object({ type: z.literal("set_default_effort"), effort: z.enum(EFFORT_LEVELS) }),
  z.object({ type: z.literal("reset_home") }),
  z.object({ type: z.literal("refresh_models") }),
  z.object({ type: z.literal("check_harnesses"), id: id.optional() }),
  z.object({ type: z.literal("set_harness_auto"), id, auto: z.boolean() }),
  z.object({ type: z.literal("integrations_get"), projectId: id.optional() }),
  z.object({ type: z.literal("plugins_search"), harness: integrationHarness, query: z.string().max(200) }),
  z.object({ type: z.literal("hooks_get") }),
  z.object({
    type: z.literal("hooks_set"),
    projectId: id.optional(),
    command: z.string().max(8_000).optional(),
    url: z.string().max(4_000).optional(),
    token: z.string().max(8_000).optional(),
    enabled: z.boolean().optional(),
    useGlobal: z.boolean().optional(),
    reset: z.boolean().optional(),
  }),
  z.object({ type: z.literal("hooks_test"), projectId: id.optional() }),
  z.object({ type: z.literal("taste_get") }),
  z.object({ type: z.literal("taste_learn"), projectId: id }),
  z.object({
    type: z.literal("mcp_add"),
    add: z.object({
      harness: integrationHarness,
      name: z.string().min(1).max(64),
      scope: z.enum(["user", "local", "project"]),
      transport: z.enum(["stdio", "http", "sse"]),
      command: z.string().max(4000).optional(),
      args: z.array(z.string().max(4000)).max(100).optional(),
      url: z.string().max(4000).optional(),
      env: z.record(z.string().max(200), z.string().max(8000)).optional(),
      headers: z.record(z.string().max(200), z.string().max(8000)).optional(),
    }),
    projectId: id.optional(),
  }),
  z.object({
    type: z.literal("mcp_remove"),
    harness: integrationHarness,
    name: z.string().min(1).max(200),
    scope: z.enum(["user", "local", "project", "codex", "antigravity", "plugin"]),
    projectId: id.optional(),
  }),
  z.object({
    type: z.literal("plugin_install"),
    harness: integrationHarness,
    id,
    scope: z.enum(["user", "project", "local"]).optional(),
    projectId: id.optional(),
  }),
  z.object({ type: z.literal("plugin_uninstall"), harness: integrationHarness, id }),
  z.object({
    type: z.literal("plugin_enable"),
    harness: integrationHarness.optional(),
    id,
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal("marketplace_add"),
    harness: integrationHarness,
    source: z.string().min(1).max(2000),
  }),
  z.object({
    type: z.literal("marketplace_remove"),
    harness: integrationHarness,
    name: z.string().min(1).max(200),
  }),
  z.object({ type: z.literal("bridge_takeover"), ...projectId }),
  z.object({ type: z.literal("bridge_release"), ...projectId }),
  z.object({ type: z.literal("bridge_close"), ...projectId }),
  z.object({ type: z.literal("set_pref"), key: z.string().min(1).max(200), value: z.string().max(100_000) }),
  z.object({ type: z.literal("store_picture"), upload: attachmentUpload }),
  z.object({ type: z.literal("window_drag"), phase: z.enum(["start", "move", "end", "zoom"]) }),
  z.object({ type: z.literal("sharing_set"), on: z.boolean() }),
  z.object({ type: z.literal("sharing_invite") }),
  z.object({ type: z.literal("sharing_phone") }),
  z.object({ type: z.literal("sharing_forget"), deviceId: id }),
  z.object({ type: z.literal("sharing_allow_send"), deviceId: id }),
  z.object({ type: z.literal("talk_get") }),
  z.object({ type: z.literal("talk_set"), policy: talkPolicy }),
  z.object({ type: z.literal("trusted_get") }),
  z.object({ type: z.literal("trusted_set"), projects: z.array(id).max(50) }),
  z.object({ type: z.literal("team_get"), ...projectId }),
  z.object({
    type: z.literal("team_member"),
    memberId: id,
    action: z.enum(["stop", "restart", "compact", "refresh", "clear", "retire"]),
  }),
]);

/** Why a message was refused, in a line: the first issue, with its path. */
export function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "invalid message";
  const where = issue.path.map(String).join(".");
  return where ? `${where}: ${issue.message}` : issue.message;
}
