# ruri — Projects, memory and history

One layer of ruri's stack, owning `server/projects.ts, server/handlers/projects.ts, server/checkpoints.ts, server/compaction.ts, server/handoff.ts, server/memory.ts, server/memoryLines.ts, server/memoryCli.ts, server/recall.ts, server/notes.ts, server/brief.ts, server/briefing.ts, server/catchup.ts, server/catchupBrief.ts, server/archive.ts, server/orphans.ts, server/recent.ts, server/ledger.ts, server/tracker.ts, server/ideas.ts, server/handlers/boards.ts, server/gitState.ts, server/ruriDir.ts, server/configDir.ts, server/memoryLog.ts, server/memoryFold.ts, server/memoryQueue.ts, server/memoryCheck.ts, server/memoryQuality.ts, server/grounding.ts, server/similarity.ts, server/embeddings.ts, server/retrieval.ts, server/projectSearch.ts, server/digestFold.ts, server/sheetBudget.ts, server/turnRecords.ts, scripts/digest.ts, scripts/memory-eval.ts, scripts/self-compact.ts, server/selfCompaction.ts`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer projects-memory-history` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer projects-memory-history add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer owns project sessions and everything remembered about them: sessions/chats in projects.json (with the sidebar's order and folders), live transcripts plus history with stable exchange numbers, per-prompt file checkpoints, the project memory, project-wide recall, the .ruri briefs and sheets, and moving a project with its chats to another computer. The memory is an append-only event log per project (memory/<id>.jsonl) whose current lines are written to briefs.json; every finished turn is folded in by the memory model as ops, and each line is checked against the code it names. A newcomer must grasp the split: the live session file is rewritten per event, history JSONL is append-only by compaction, the memory changes only through its log, briefs are assembled at send time without calling a model, leads are pure delegators with a hidden liaison for cross-project work, and compaction is the agent's own call, with a notice at its point (500k for a project's own chat) and at four fifths of its window; ruri compacts by itself only at the top of the window. `/clear` starts a fresh session with nothing carried over, and the old conversation folds into history rather than being deleted.

## Where to change what

- **Projects (open/close/rename/star/hide), sidebar folders and their layout, leads and the hidden liaison, and their teams' members (stop/refresh/restart/retire, closeMember, the one teardown forgetChat):** server/projects.ts, server/handlers/projects.ts, server/talk.ts, server/ruriDir.ts
- **A project's account (one-tap switch from the project, Home's pick):** server/handlers/projects.ts, server/handlers/projects.test.ts
- **Reasoning effort per chat and project (follows the default until picked; the default's changes reach running sessions):** server/projects.ts, server/handlers/projects.test.ts
- **Model stars and the default (a star follows a model to the id it is listed under):** server/projects.ts, shared/modelLine.ts, server/projects.catalog.test.ts
- **Finding a project by name (find_project) and Home's use of it:** server/finder.ts, server/projects.ts, server/finder.test.ts
- **Recent import of sessions ruri did not start:** server/recent.ts, server/handlers/projects.ts
- **Session archive and transcript:** server/archive.ts, server/notes.ts, server/handlers/boards.ts

## How it works

- **Compact and resume:** the agent at a notice (mcp__ruri__compact with its note), the user's /compact, or ruri at a turn's end at the top of the window (Claude 100k short; others 0.8, Gemini 0.6) or near a soft limit → compactChannel (server/dispatch.ts) → server/archive.ts appends live events to history JSONL, keeps exchange numbers, retires the live session → brief built at send within 10k tokens, no model call (server/compaction.ts, server/handoff.ts); when Claude compacts itself, its PreCompact/SessionStart hooks (server/sessions.ts) get afterCompactBrief and the sheet-read guard resets → the continuation is queued at the head and drained into the fresh session (server/selfCompaction.ts); thin notes, early requests and immediate re-compacts refused → one answering a delegated letter keeps its letter id with carried: true (carryLetter, before talk turn-end)
- **Clear:** user types /clear at the head of a prompt line (a /clear mid-sentence is ordinary text) → server/archive.ts folds the live conversation into history JSONL as with compaction, marking it cleared → server/handoff.ts builds no brief, so the next prompt starts a fresh session with no summary and no resumed session → text after /clear in the same line is sent to the fresh session
- **Checkpoint and rewind:** server/checkpoints.ts captures whole working tree into git via private index under refs/ruri/ once per prompt send and once per turn end → ref named for prompt; user branch, staging area and git log untouched → rewind reads refs to undo what a chat's turns did, reported as RewindReport

## Key files

- server/projects.ts — ProjectStore over projects.json plus per-chat session settings; a project's lead first and its members with duty and layers, plus the hidden liaison session (formTeams at launch, addMember, setMember, adopt for a moved project)
- server/handlers/projects.ts — socket moves for projects, sidebar folder moves, a member off its team (closeMember), an outside chat brought in as a teammate, a project's account pick, and the Move to request
- server/moveProject.ts — exports a project's code, chats, memory, library and pictures and imports them on the other computer
- server/recent.ts — lists Codex rollouts from one account's home for recent import
- server/finder.ts — find_project lookup of projects by name, the fallback Home uses when a project is hard to locate
- server/archive.ts — live sessions/<id>.json plus append-only history/<id>.jsonl and turn summaries
- server/checkpoints.ts — per-prompt hidden git commits and rewind
- server/compaction.ts — briefs within the token budget, state lines, anchored digest sections

## Rules and traps

- Nothing except compaction and /clear appends to history/<id>.jsonl; live session file is the only rewritten transcript.
- /clear must carry no brief, summary or resumed session into the next prompt, and it must not delete history.
- Checkpoints must use a private index file and refs/ruri/ refs; never touch the user's staging area, branch, or pushed refs.
- The memory changes only through MemoryBook.apply (server/memoryLog.ts), never by writing briefs.json: a line a fold leaves out stays; the model edits only its own lines; agent lines go only with a reason and evidence; user and pinned lines are never touched by the model; cap overflow archives.
- Building and sending a brief calls no model and never waits on one (embeddings count only if already warmed; the digest folds in the background), and the system-prompt briefing stays byte-stable so the prompt cache holds — anything dynamic (<state>, <memory-update>) rides in the prompt.
- Only sessions ruri did not start are offered by recent import, and one brought in joins the team as a named member (addMember) — never re-import one of ruri's own chats. A project's chats change only through its team: no new, close or rename moves, and a lead goes only with its project.

## What it talks to

- Chat runs and queue — supplies prompts, turns, events and rewind entry points this layer archives and checkpoints
- Protocol — TranscriptEvent, TurnSummary, MemoryLine, Project/Session and brief sheet types in shared/protocol.ts; the sidebar folder messages and layout in the snapshot also live there
- Server runtime and transport — routing, auth, uploads and stores hosting projects/handlers endpoints; the move's receiving side is an endpoint behind the sharing door's full key
- Sidebar UI — folder layout computed by shared/sidebar.ts and shown in web/src/components/Sidebar.tsx; folder moves and Move to reach server/handlers/projects.ts over the socket
- Accounts — a project's account is set over the socket in server/handlers/projects.ts; recent import reads Codex rollouts from the chosen account's home (server/recent.ts)
