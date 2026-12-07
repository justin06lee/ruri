# ruri — architecture

The shape of this project, for a model that has never seen it: the stack it is built as, top to bottom, how the parts connect, where things are, how to run it. This is the index. Each layer has a sheet of its own in `.ruri/layers/` — where to change what inside it, how it works, its key files, its traps — so read the one for the layer you are about to work in (`ruri layer <slug>` prints it), and leave the rest. Where the work stands — git, decisions, what worked and what didn't, what's open — is in catchup.md beside this file.
Don't edit this file: ruri writes it. `ruri architecture` prints it with every line numbered, and once you have read it that way you can put right what your work changed — `ruri architecture add|set|drop <section> …`. The user corrects it on the architecture page.

Read from the repo at 137e280; folded forward from finished turns since. Where it and the code disagree, the code is right.

A desktop app for macOS and Linux for managing projects — each one lead agent the user talks to, with a team of persistent agent sessions behind it — powered by installed agent CLIs.

## The stack, top to bottom

1. **Conversation: composer and chat** — Composing prompts and reading replies, with attachments, markdown, diffs and questions (`web/src/components/, web/src/, web/src/lib/ · 24 files`) → `.ruri/layers/conversation.md`
2. **Navigation: sidebar, projects and queue** — Moving between projects (each its lead), with sidebar, home board, switcher, queue and rapid fire (`web/src/components/, web/src/lib/ · 10 files`) → `.ruri/layers/navigation-projects.md`
3. **Management: agents, skills and tracking** — Managing agents, integrations, skills, ideas, talk and cost/tracker pages (`web/src/components/, web/src/lib/, scripts/ · 15 files`) → `.ruri/layers/management-pages.md`
4. **Appearance: theme, art and component library** — Theming, peek band and hero art, dragon gauges and shared UI pieces (`web/src/components/, web/src/, web/src/lib/ +3 · 24 files`) → `.ruri/layers/appearance-library.md`
5. **App shell, state and tooling** — App entry, store, prefs, global styles, clocks, fixture and art tuner tooling (`web/src/, web/, ./ +2 · 11 files`) → `.ruri/layers/app-shell.md`
6. **Chat runs and queue** — Live prompts, queue, turns, rewind and transcript delivery over the socket. (`server/, server/handlers/, scripts/ · 36 files`) → `.ruri/layers/chat-runs-queue.md`
7. **Projects, memory and history** — Project sessions, checkpoints, working memory, archive, tracker and briefs. (`server/, server/handlers/, scripts/ · 41 files`) → `.ruri/layers/projects-memory-history.md`
8. **Library, skills and sweeps** — Component library, skills, repo sweeps and their screenshots. (`server/, server/handlers/, shared/ · 12 files`) → `.ruri/layers/library-skills-sweeps.md`
9. **Terminals, agents and integrations** — Composer terminals, background scripts, crew agents, music and harness integrations. (`server/, server/handlers/, scripts/ · 22 files`) → `.ruri/layers/terminals-agents-integrations.md`
10. **Server runtime and transport** — Node HTTP+WebSocket server, routing, auth, uploads, secrets, gauges and shared stores. (`server/, scripts/, scripts/lib/ +2 · 11 files`) → `.ruri/layers/server-runtime-transport.md`
11. **Agent harnesses** — yagami AgentSession to installed claude/Codex/OpenCode/Gemini/ACP CLIs, models, small-model layer (`server/, scripts/ · 17 files`) → `.ruri/layers/harnesses.md`
12. **Bridge** — Hidden Chromium over CDP plus native apps over Accessibility, previews above composer (`server/, desktop/ · 17 files`) → `.ruri/layers/bridge.md`
13. **iPhone companion app** — SwiftUI phone app talking to the Mac server over its socket: chat, queue, send-now, Stop; XCUITests and TestFlight build (`ios/`) → `.ruri/layers/iphone-companion-app.md`
14. **Terminal window (ruri tui)** — The desktop window in a terminal: an Ink client of the same server with sidebar, live chat, queue, cards and pickers (`tui/`) → `.ruri/layers/terminal-window-ruri-tui.md`
15. **Screen helper (desk)** — Go helper that bundles bangboo as a library for live screen view of other computers (`desk/, scripts/, server/ +2 · 8 files`) → `.ruri/layers/screen-helper-desk.md`

## How it flows

- **A prompt turn:** Composer (web/src/components/Composer.tsx) → WebSocket (shared/protocol.ts) → server/dispatch.ts + server/queue.ts → providers/harness CLI (server/providers.ts) → StreamingMarkdown/EventView (web/src/markdown.tsx)
- **An agent messages another agent:** message_agent / ask_project (server/talk.ts, server/handlers/talk.ts) → cross-project jobs route to target liaison; same-project jobs follow team talk rules → target interrupted or queued; delegated answers owed onward → approval card / reply back
- **A session drives what it built:** server/bridge.ts + server/cdp.ts → hidden browser / native app (desktop/bridge.ts) → BridgeStrip preview (web/src/components/Bridge.tsx) → takeover / give back
- **Memory and architecture fold-in:** ruri note/recall/state CLI (server/memoryCli.ts) → .ruri/catchup.md + .ruri/architecture.md + .ruri/layers/ → Architecture page (web/src/components/Architecture.tsx)

## Where things are

- server/ — Node backend: sessions, chats, queue, checkpoints, memory, bridge, vault, accounts, routes, slash commands, design-sheet relay
- server/readable.ts — keeps copies of local pictures a reply shows, so they survive deletion of the original
- server/phoneChat.ts, server/drafts.ts — phone chat stream, prompt-box attachments synced between Mac and phone, waiting-card answers
- server/desks.ts, server/deskMcp.ts, server/ports.ts, server/tunnel.ts — remote desks and their MCP tools, forwarded ports, paired-device tunnel
- server/handlers/ — WebSocket/HTTP handlers per surface
- server/heic.ts — HEIC to JPEG conversion at upload and when serving images
- server/projectHooks.ts, server/projectWatch.ts, server/handlers/hooks.ts — project hooks and delivery handlers
- web/src/ — React UI: ChatPane, Composer, Queue, Sidebar, Settings, theming, lib helpers
- web/src/components/ — chat, attachments, bridge, agents, architecture, ideas, tracker, accounts, computers, screens, ports, design-sheet views (DesignSheet.tsx)
- web/src/components/Hooks.tsx, Terminal.tsx — hook settings and bottom shell pane
- shared/ — wire contract, client schema, question input, sidebar layout
- desktop/ — Electron shell, permissions, hidden bridge windows, native apps, port forwards
- desk/ — Go helper with bangboo built in for remote screen view
- scripts/, docs/, assets/ — capability smoke/dev scripts, Mac notarization, feature docs, app art
- tui/ — Ink terminal client of the same server
- ios/ — SwiftUI iPhone companion app; MacClient fetches chat attachments; AttachmentViews previews and animations; PictureViewer swipe-to-close picture viewer; RuriTests and RuriUITests hold phone unit and UI tests

## How to run it

- make # macOS: build, sign, install ruri.app to /Applications, tidy, launch · Linux: build, install to ~/.local/opt/ruri + .desktop + icon, AppArmor profile and apt deps once (sudo), launch
- make update # stop running app, rebuild, reinstall, relaunch
- make build # bundle only, into dist-app/
- bun install # install dependencies
- bun run dev # browser mode: server :7777 + UI :5173
- bun run desktop # unpackaged desktop app (built UI + Electron); on Ubuntu 24.04+ add -- --no-sandbox
- bun test # unit tests
- bun run typecheck # server + web typecheck
- bun run tui # ruri in a terminal, onto the running ruri (--port 7777 for bun run dev); installed: ~/.config/ruri/bin/ruri tui

## Conventions

- Package manager is bun (bun install, bun run, bun test)
- Prettier + ESLint: bun run format, format:check, lint; typecheck before shipping
- macOS and Linux; installed by make, never downloaded; not notarized; Linux install is per-user under ~/.local
- Stable self-signed `ruri dev` identity keeps privacy grants across rebuilds

## What it does

- Project workspaces: delegating leads, liaison cards, layer teammates, direct chats, Stop/Refresh, and single-open guard
- Home workspace agent finds projects by name in any language, opens them, and hands leads a first prompt
- Any harness verbatim: Claude, Codex, OpenCode, Gemini, ACP; catalog-driven default model and effort
- Streaming markdown replies: tool chips, inline diffs, read previews, unified permission cards
- App-side prompt queue: reorder, merge with undo, edit, interrupt, hold-click send-now, error holds
- Attachments: images incl. HEIC and GIFs, videos, PDFs, files, crops, viewer, sketch pad; shared with phone
- Edit and rewind: per-harness checkpoints, outside chats brought in as teammates, lost-session recovery and startup retry
- Subagents and background scripts as live cards, with agent pages, output tracking, and phone running list
- Chats message across projects with interrupt-or-queue delivery, wait/later/none answers, rules, and approvals
- Bridge preview and takeover for web pages and native apps
- MCP servers, plugins, marketplaces, and secrets via Settings
- Audited project memory, semantic recall, git state, architecture sheets, session notes, and catchup
- Arranged sidebar, computer switcher, and split shell pane
- Component library and design-sheet review: verdicts, pictures, Keep new/old, freshness stamps
- Model-decided self-compaction with handoff notes; /clear starts fresh, folding history
- Other computers: live screen view, forwarded ports, and agent-run Linux desks
