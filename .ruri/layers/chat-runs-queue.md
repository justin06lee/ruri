# ruri — Chat runs and queue

One layer of ruri's stack, owning `server/chats.ts, server/channel.ts, server/dispatch.ts, server/events.ts, server/queue.ts, server/turns.ts, server/retry.ts, server/blocked.ts, server/paragraphs.ts, server/drafts.ts, server/commands.ts, server/homelog.ts, server/handlers/prompts.ts, server/handlers/rewind.ts, server/handlers/transcript.ts, server/handlers/talk.ts, server/talk.ts, scripts/rewind-git.ts, scripts/rewind.ts, scripts/smoke.ts, server/team.ts, server/handlers/team.ts, scripts/team.ts, scripts/agent-compact.ts, server/projectWatch.ts, server/projectWatch.test.ts, server/trusted.ts, server/handlers/trusted.ts, server/origin.ts, server/trusted.test.ts, scripts/trusted.ts, server/midnaPrompt.ts, server/midnaPrompt.test.ts, server/folderAgents.ts, server/folderAgents.test.ts, server/chatSwitch.ts`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer chat-runs-queue` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer chat-runs-queue add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer runs live chat turns: prompt dispatch, the app-side queue, turn progress and transcript delivery over the socket, and the team and talk built on them. A prompt is written, checkpointed, titled, and queued or run; every agent sees its context use and may compact itself through a handoff-note continuation queued at the head; a finished turn drains the queue or retries. A `/clear` at the start of a line starts the next prompt in a fresh session with no carried context, while the old conversation stays in the transcript as history. Unsent composer text and its attachments are synced across a chat's devices as a draft, with the Mac holding the attachment files.

## Where to change what

- **sending a prompt (send-now waits behind another agent's job):** server/dispatch.ts, server/handlers/prompts.ts, server/queue.ts
- **prompt queue (order, edit, rearrange, stop/hold, hold-to-send on a queued prompt):** server/queue.ts, server/handlers/prompts.ts, server/dispatch.ts
- **unsent prompt box synced across devices (text and attachments; drafts show on the other devices; sending clears them everywhere):** server/drafts.ts, server/handlers/prompts.ts
- **each chat's model, reasoning level and account (its own account over its project's), and agents switching them (set_chat_model, list_accounts, limit-failure words):** server/chats.ts, server/channel.ts, server/chatSwitch.ts, server/handlers/talk.ts
- **turn progress and context gauge:** server/turns.ts, server/channel.ts
- **transcript delivery and history:** server/handlers/transcript.ts, server/events.ts
- **self-compaction (context line, compact/context tools, handoff-note continuation):** server/chats.ts, server/dispatch.ts, server/queue.ts, server/handlers/talk.ts
- **/clear (fresh session with zero context, old conversation kept as history):** server/commands.ts, server/dispatch.ts
- **rewind:** server/handlers/rewind.ts, server/turns.ts, scripts/rewind.ts, scripts/rewind-git.ts

## How it works

- **prompt to running turn:** handlers/prompts.ts accepts send, split, stop, or queue rearrange → dispatch.ts writes prompt to transcript, checkpoints, titles, splits slash commands → queue.ts holds it if channel busy, visible or silent entry → chats.ts hands it to the chat session with briefing, tools, and the chat's model, reasoning level and account → turns.ts tracks progress and context during the run → events.ts records, redacts, archives, and pushes each event → finished turn triggers drainQueue and maybeRetry in dispatch.ts
- **unsent prompt sync:** handlers/prompts.ts receives the draft text and attachment changes typed or added on one device for a chat → drafts.ts keeps them as that chat's draft, with the Mac holding the attachment files → the server pushes the draft to the chat's other devices, which add and remove attachments against it → a device with a box typed in within the last two seconds keeps its own text → a send from any device clears the draft and its attachments on all of them
- **self-compact mid-job:** each prompt carries a usage line; at a compaction notice the agent may write a handoff note and call the compact tool, which only stores the note and tells it to end its turn → at that turn's result in chats.ts, an ok result queues the continuation at the head and runs the compaction, whose drain sends it into the fresh session → a stopped turn drops the note and settles letters as today; a failed turn keeps the note for the next ok turn → if the compacting turn was answering a letter, its letter is carried to the continuation so its last words still answer whoever waits
- **/clear to fresh session:** commands.ts recognises /clear only at the start of a line → dispatch.ts starts the next prompt in a new session with no resume and no carried summary → the old conversation stays in the transcript, folded above a cleared mark → context gauge goes back to zero; a prompt after /clear in the same message runs in the fresh session
- **rewind:** handlers/rewind.ts receives rewind to just before a prompt ran → restoreContext resets context gauge to the kept exchange → files and repo restored via native fork or checkpoint plus brief → transcript truncated and prompt returned to composer

## Key files

- server/dispatch.ts — prompt way out, queue drain, retry, stop, cut-in, /compact, /clear fresh session
- server/queue.ts — app-side waiting prompts, visible and silent entries, reslot and combine
- server/drafts.ts — each chat's unsent text and attachments, held on the Mac and synced to its devices
- server/commands.ts — slash commands the composer recognises, /clear among them
- server/turns.ts — turn in flight per channel, progress clock, context window
- server/events.ts — transcript event intake, redact, archive, push, small-model follow-ups
- server/chats.ts — chat session manager wiring sessions to server, default model, effort and account
- server/channel.ts — per-channel turn state, context gauge, and resolution of a chat's account over its project's
- server/folderAgents.ts — a folder's meta agent and whether it hears its projects' finishes and stalls

## Rules and traps

- Split sub-prompts ride silent under the original prompt; split only when reaching the front so earlier commands run first.
- An entry being rewritten keeps queue place but nothing sends it until the rewrite returns.
- Only existing commands count — ruri's own, harness prompt commands, installed skills; quoted ones ('/compact', "/compact", `/compact`) and /tmp alone on a line stay plain text to the model.
- /clear fires only at the start of a line; a /clear mid-sentence is plain text.
- /clear must never be passed to the CLI: the CLI empties its own session, but ruri then hands the whole old conversation back as a summary on the next prompt.
- RURI_TEAM_MAX, when set, caps members at work; one holding on an answer (talk.awaiting) doesn't count, or mutual waits hold every slot for good. Only waking a sleeping member is gated.
- Turn progress lives in turns.ts not the window so the clock survives reload; broadcast deltas throttled to one message a second.

## What it talks to

- Protocol — every socket message and transcript event is typed in shared/protocol.ts, including the draft sync messages (attachments included) and the chat account
- Agent harnesses — dispatch and chats hand prompts to sessions and get turns, checkpoints, and forks back
- Model catalog — chats and dispatch take the default model and reasoning level from the catalog rather than fixed values
- Accounts — channel.ts resolves each chat's account (its own pick, else the project's) and chats.ts starts the session on it
- Projects, memory and history — checkpoints, compaction, handoff briefs, notes, and archive feed prompts, rewind, and events
- Server runtime and transport — socket routing, clients push, uploads, and stores carry transcript, queue, and draft messages
