import { HOME_ID, leadOf, type PermissionRequest, type TalkAsk } from "../../../shared/protocol";
import { harnessName } from "../lib/models";
import { useSessionsMode } from "../lib/sessionsMode";
import { Markdown } from "../markdown";
import { answerCard, showError, useRuri } from "../store";
import { Icon, toolIcon } from "./chat/Icon";
import { NameCard } from "./NameCard";
import { QuestionCard } from "./Questions";

function permissionSummary(
  request: PermissionRequest,
  /** Whoever is asking — the harness this channel runs on. */
  asker: string,
): { title: string; body: React.ReactNode } {
  const input = (request.input ?? {}) as Record<string, unknown>;
  if (request.toolName === "ExitPlanMode" && typeof input["plan"] === "string") {
    return {
      title: `${asker} finished planning and wants to start building`,
      body: (
        <div className="permission-plan scroll-gate">
          <Markdown text={input["plan"] as string} />
        </div>
      ),
    };
  }
  // a card ruri raises itself (an agent switching a chat): said in a line
  if (typeof input["summary"] === "string") {
    return {
      title: `${asker} wants to ${(input["summary"] as string).replace(/^./, (c) => c.toLowerCase())}`,
      body: null,
    };
  }
  const detail =
    typeof input["command"] === "string"
      ? (input["command"] as string)
      : typeof input["file_path"] === "string"
        ? (input["file_path"] as string)
        : undefined;
  return {
    title: `${asker} wants to use ${request.toolName}`,
    body: (
      <pre className="permission-input scroll-gate">{detail ?? JSON.stringify(request.input, null, 2)}</pre>
    ),
  };
}

export function PermissionBanner({ request }: { request: PermissionRequest }) {
  const models = useRuri((s) => s.models);
  const defaultModel = useRuri((s) => s.defaultModel);
  const model = useRuri(
    (s) =>
      s.projects.find((p) => p.sessions.some((x) => x.id === request.projectId))?.model ??
      (request.projectId === HOME_ID ? s.home.model : undefined),
  );
  const { title, body } = permissionSummary(request, harnessName(models, model, defaultModel));
  // one of your own agents asking, not the chat's model
  const from = useRuri((s) =>
    request.agent ? s.crew[request.projectId]?.find((a) => a.key === request.agent)?.description : undefined,
  );
  const respond = (allow: boolean, always = false) => {
    if (!answerCard({ type: "permission_response", requestId: request.requestId, allow, always })) {
      showError("Not connected — the answer did not go through; try again once ruri is back.");
    }
  };
  return (
    <div className="permission-card">
      <div className="permission-head">
        <span className="permission-badge">
          <Icon d={toolIcon(request.toolName)} />
          {request.toolName}
        </span>
        {title}
      </div>
      {request.agent && <div className="permission-from">asked by your agent{from ? ` “${from}”` : ""}</div>}
      {body}
      <div className="permission-actions">
        <button className="ghost" onClick={() => respond(false)}>
          Deny
        </button>
        {/* ruri's own card has nothing to remember an "always" by */}
        {typeof (request.input as Record<string, unknown> | undefined)?.["summary"] !== "string" && (
          <button onClick={() => respond(true, true)}>Always allow</button>
        )}
        <button className="primary" onClick={() => respond(true)}>
          Allow
        </button>
      </div>
    </div>
  );
}

const REPLY_WORD: Record<TalkAsk["reply"], string> = {
  wait: "It will wait for the answer.",
  later: "Its answer will come back to this chat when it is ready.",
  none: "It asks for no answer.",
};

/** An agent asking to message another agent (server/talk.ts) — outside
 *  bypass mode, every message waits on this. */
function MessageCard({ request }: { request: PermissionRequest }) {
  const ask = request.input as TalkAsk;
  // a project that is one chat has no lead to speak of: the message goes
  // to its chat
  const oneChat = useSessionsMode();
  const respond = (allow: boolean) => {
    if (!answerCard({ type: "permission_response", requestId: request.requestId, allow })) {
      showError("Not connected — the answer did not go through; try again once ruri is back.");
    }
  };
  return (
    <div className="permission-card message-card">
      <div className="permission-head">
        <span className="permission-badge">
          <Icon d={toolIcon(request.toolName)} />
          message
        </span>
        {ask.opening ? (
          <>
            wants to open <b>{ask.project}</b> as a project and send its {oneChat ? "chat" : "lead"}
          </>
        ) : (
          <>
            wants to message{" "}
            <b>
              {ask.project}
              {ask.title ? ` · ${ask.title}` : ""}
            </b>
          </>
        )}
      </div>
      <div className="permission-plan scroll-gate">
        <Markdown text={ask.text} />
      </div>
      <div className="message-card-reply">{REPLY_WORD[ask.reply]}</div>
      <div className="permission-actions">
        <button className="primary" onClick={() => respond(true)}>
          Send it
        </button>
        <button className="ghost" onClick={() => respond(false)}>
          Don&rsquo;t
        </button>
      </div>
    </div>
  );
}

/** A card waiting on the user: a question, a naming, a message to send,
 *  or an allow/deny. */
export function AskCard({ request }: { request: PermissionRequest }) {
  // a member of the lead's team asking: its card comes up in the lead's
  // chat too, saying whose it is — but not in the member's own chat, opened
  // from the team page, where whose it is goes without saying
  const teammate = useRuri((s) => {
    const project = s.projects.find((p) => p.sessions.some((x) => x.id === request.projectId));
    if (!project || leadOf(project)?.id === request.projectId || s.activeId === request.projectId)
      return undefined;
    return project.sessions.find((x) => x.id === request.projectId)?.title || "a teammate";
  });
  const card =
    request.kind === "question" ? (
      <QuestionCard request={request} />
    ) : request.kind === "component" ? (
      <NameCard request={request} />
    ) : request.kind === "message" ? (
      <MessageCard request={request} />
    ) : (
      <PermissionBanner request={request} />
    );
  // handed to an agent the user trusts (server/trusted.ts): theirs to
  // answer all the same, and theirs outright once it has been left
  const asked = request.asked;
  if (teammate === undefined && !asked) return card;
  return (
    <div className="team-ask">
      {teammate !== undefined && <div className="team-ask-from">from the team — {teammate}</div>}
      {asked && (
        <div className="team-ask-from">
          asked of {asked.name}, which you trust to answer — yours at{" "}
          {new Date(asked.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} if it
          hasn&rsquo;t, and you can answer now
        </div>
      )}
      {card}
    </div>
  );
}
