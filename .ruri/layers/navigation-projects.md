# ruri — Navigation: sidebar, projects and queue

One layer of ruri's stack, owning `web/src/components/Sidebar.tsx, web/src/components/HomeBoard.tsx, web/src/components/Switcher.tsx, web/src/components/Queue.tsx, web/src/components/RapidFire.tsx, web/src/components/SessionControls.tsx, web/src/components/Player.tsx, web/src/lib/fuzzy.ts, web/src/lib/runNote.ts, web/src/lib/audio.ts`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer navigation-projects` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer navigation-projects add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer moves the user between projects and computers: a sidebar row per project (its lead behind it, the count of teammates at work beside it), a bottom-left computers menu, the HomeBoard projects overview, the ⌘K/right-Option Switcher, the per-chat Queue list, the Rapid Fire line, SessionControls pickers and the Player music bar. It is built as presentational React components over the app store (useRuri/send) plus three small libs (fuzzy scoring, run-note staleness, Web Audio engine). A newcomer must grasp that a project is one chat for the user, its lead; its team's members never show here as their own rows. These components navigate and display state, but they never own turn execution or the project move itself, which the server and desktop shell run.

## Where to change what

- **Sidebar project rows (one a project, its lead), folders nested to any depth, the order you drag them into, and a folder's agent button:** web/src/components/Sidebar.tsx, shared/sidebar.ts
- **Team-at-work dragon and count (row and Projects row):** web/src/components/Sidebar.tsx
- **Computers menu (bottom-left of the sidebar): switch computer, and the move's progress line:** web/src/components/Computers.tsx, web/src/components/Sidebar.tsx
- **A project's right-click menu (drawing, folder, live components, Move to another computer):** web/src/components/Sidebar.tsx, web/src/components/Computers.tsx
- **Home projects board:** web/src/components/HomeBoard.tsx
- **Quick switcher (⌘K / right Option):** web/src/components/Switcher.tsx, web/src/lib/fuzzy.ts
- **Queued prompts list, and holding one to send it now (hold fill animation):** web/src/components/Queue.tsx, web/src/styles.css
- **Rapid Fire line:** web/src/components/RapidFire.tsx
- **Per-chat session controls (model/effort/permission):** web/src/components/SessionControls.tsx

## How it works

- **Switch project:** Sidebar row, Switcher Enter, HomeBoard card, or RapidBar hand-off calls setActive/go on the project's lead; the team page opens any teammate or the liaison, and setActive keeps that id (store.ts shownChat) → Chat pane renders that chat's transcript; a retired or refreshed teammate falls back to its lead (stillShown) → The project's row is active while any of its sessions is open → Unread pips and recent-note lines update from store (teammates' turns wear none, leadFor)
- **Move a project to another computer:** Right-click a project row and choose Move to, then the other computer → The sidebar's confirm dialog asks before anything starts → The move runs outside this layer (desktop/move.ts, server/moveProject.ts); its progress line shows at the computers menu, bottom-left → The server refuses the move while one of the project's chats is working, and the refusal is shown here → Once it opens on the other computer, the window follows the project there
- **Hold and dispatch a queued prompt:** Queue.tsx holds prompt app-side while a turn runs (nothing reaches harness) → User edits, merges (drop on body), reorders (drop on edge), or removes card up to dispatch → Fold can be undone within UNDO_MS (8000ms) → composeInto/send releases the prompt when its turn comes
- **Rapid Fire pass through ready projects:** Line membership resolved via lib/rapid — each project once, as its lead; all open vs starred-only, hidden excluded → RapidFire hands the ordinary chat pane a different channel to show (builds no pane) → Prompt lands and sits readable, card eases out → Next project's name announces big (the project alone) before its lead's chat rises → Leaving the line restores the prior active chat
- **Arrange the sidebar:** pointer down on a row or folder lifts it after a few pixels (FolderRow / ProjectRow, the Lift) → the drop names a place: before a row, onto a folder, or out of one → send sidebar_move {id, folderId?, beforeId?} (folder_add / folder_set / folder_remove for folders) → the server changes the one layout value through shared/sidebar.ts and broadcasts sidebar → every window draws it from the store

## Key files

- web/src/components/Sidebar.tsx — project rows and FolderRow (fold, rename, remove), dragging to arrange, RowMenu (the right-click menu with Move to), team-at-work dragons and counts (teamAtWork), star/hide/remove, Home and Projects rows, account bar
- web/src/components/Computers.tsx — bottom-left computers menu that replaces the account name, with the move's progress line
- web/src/components/HomeBoard.tsx — HomeTab/HomeDeck/ProjectsPage grid of per-project cards: the lead's last lines (LeadLines), the whole team's status
- web/src/components/Switcher.tsx — ⌘K/right-Option fuzzy search over places and projects, each opening its lead
- web/src/components/Queue.tsx — QueuedList/QueueStandby editable held-prompt cards with drag reorder/merge and the hold-to-send fill
- web/src/components/RapidFire.tsx — RapidFire/useRapidFire/RapidBar: one project at a time, each its lead
- web/src/components/SessionControls.tsx — composer's per-chat model/effort/permission pickers
- web/src/components/Player.tsx — music bar, waveform, seek/volume over AudioEngine
- web/src/lib/audio.ts — two-deck Web Audio engine with crossfade, shuffle, repeat; streams /music/track

## Rules and traps

- HomeBoard never animates: streaming reply words and anything moving belong only to the open chat.
- Each project shows once here, as its lead (leadOf): the sidebar row, switcher, rapid fire line and projects board all open the lead, never a teammate. Only the team page opens a teammate or the liaison; then the row stays active. RapidFire must not move the app's active session; leaving the line returns to where the user was.
- SessionControls picks are per chat (session id / Home channelId), never per project.
- Queued prompts stay app-side until their turn; editable/removable up to dispatch only. A held card (queue_now) is a press that didn't become a drag: the same pointer starts both, so keep the hold cancelled once it moves.
- Switcher opens on right-Option tap alone; Option held for shortcuts (e.g. ⌥→) must not open it.
- Finished run notes expire after FINAL_NOTE_MS (25s) so stale results don't linger across opens.
- Row dragons and counts show the team's work, never the lead's: one predicate (teamAtWork in Sidebar.tsx) — every session but leadOf, liaison included, isBusy — lights a project row's dragon, its count and the Projects row; only the remove confirmation still counts the lead.
- A question or permission card the lead is waiting on does not light the sidebar row; the unread dot marks the lead's reply instead.

## What it talks to

- App shell, state and tooling — reads/writes store via useRuri/send/setActive/composeInto and prefs via getPref/setPref
- Protocol — all entities typed in shared/protocol.ts (Project, SessionInfo, QueuedPrompt, Playlist/Track, HOME_ID)
- Conversation — RapidFire and Queue hand channels/prompts to the ordinary chat pane and composer
- Chat runs and queue — QueuedList mirrors server turn queue/held state; dispatches through send
- Management — HomeBoard embeds StatisticsPage for the cost question split off the board
- Devices and moves — the computers menu reads paired computers and move progress from the store (web/src/lib/shell.ts); the move itself runs in desktop/move.ts and server/moveProject.ts
