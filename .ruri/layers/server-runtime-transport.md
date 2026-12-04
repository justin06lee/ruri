# ruri — Server runtime and transport

One layer of ruri's stack, owning `server/, scripts/auth.ts, scripts/lib/server.ts, scripts/port.ts, scripts/uploads-sweep.ts, shared/protocol.ts, shared/clientSchema.ts, bunfig.toml, scripts/test-config.ts, shared/modelLine.ts, shared/sidebar.ts, shared/markerText.ts`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer server-runtime-transport` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer server-runtime-transport add|set|drop <section> …`. Where it and the code disagree, the code is right.

The Node HTTP + WebSocket transport everything rides on: one port serves the UI, uploads and the socket every window talks over, assembled around a shared ServerContext in server/server.ts. It enforces origin and token gates and routes domain work to handlers. It also carries shared chat, phone, sidebar, agent, model, account, and secret state across devices, and lets agents switch a chat's model or account when a usage limit is hit.

## Where to change what

- **Server assembly and startup:** server/server.ts, server/context.ts, server/index.ts
- **HTTP routing (health, uploads, static UI):** server/routes.ts, server/mime.ts, server/readable.ts
- **WebSocket server and client fan-out:** server/socket.ts, server/clients.ts, server/context.ts, shared/protocol.ts
- **Auth gate (origin + token):** server/auth.ts, server/socket.ts, server/routes.ts
- **Prompt attachment uploads and HEIC conversion:** server/uploads.ts, server/heic.ts, server/mime.ts, scripts/uploads-sweep.ts
- **Prompt-box attachments shared between phone and desktop:** server/drafts.ts, server/handlers/prompts.ts, server/phoneChat.ts, shared/protocol.ts
- **Pictures a session shows, sent to the phone under its replies:** server/phoneChat.ts, server/sharing.ts, server/routes.ts
- **Nested folders in the sidebar layout:** shared/sidebar.ts, server/handlers/projects.ts, server/projects.ts
- **Folder agents (a chat per folder that watches its projects):** server/folderAgents.ts, server/handlers/projects.ts, server/projects.ts, server/projectWatch.ts
- **Agent switching a chat's model or account (list_accounts, set_chat_model) and limit failures:** server/chatSwitch.ts, server/handlers/talk.ts, server/talk.ts, server/sessions.ts
- **Design sheet (playground sheet, verdicts, keep new/old):** server/designSheet.ts, server/handlers/components.ts, shared/protocol.ts, shared/clientSchema.ts

## How it works

- **Window connects and stays live:** one claimed port serves HTTP and the socket → upgrade checked for origin and token → client registered with its view → snapshot on connect, then per-chat transcript only to windows showing it → unseen windows have chat streams gated and catch up on wake → each message schema-checked and handed to server/handlers/index.ts
- **Attachment upload and serve-back:** Base64 upload received over HTTP or socket → HEIC/HEIF photos converted to JPEG before storage → Persisted under config uploads dir with sanitized unique path → Transcript carries a small /uploads/<file> URL instead of base64 → Served back with MIME from server/mime.ts; old HEIC files are served as JPEG → Stale files reaped by scripts/uploads-sweep.ts
- **Prompt-box attachment sync:** A phone or desktop window adds or removes an attachment against the Mac's draft → The Mac sends the box's files to every window and the phone over the socket → A sent prompt carries all the box's attachments → The box empties on every device once the prompt is sent
- **Phone answers a waiting card:** A chat waiting on a permission card or question shows it above the phone's prompt box → The phone sends the answer over POST /chat/answer → The Mac's handlers apply it → The turn continues on the Mac, which writes the result back to the phone's view
- **Session pictures reach the phone:** Phone chat state includes the session's image references → The Mac serves the image through its upload route → The phone fetches the image URL, including any query parameters → Decoded pictures are cached for display, including GIFs → Picture names retain their file extension so Quick Look can open them

## Key files

- server/server.ts — assembles stores, managers, timers, routes and socket on one port
- server/context.ts — the shared ServerContext object every part takes first
- shared/sidebar.ts — the sidebar layout, including folders nested to any depth
- server/folderAgents.ts — each folder's agent chat and its own workspace
- server/projectWatch.ts — notices a project finishing or getting stuck
- server/uploads.ts — stores prompt attachments under the uploads dir with safe unique names
- server/heic.ts — converts HEIC/HEIF photos to JPEG, capped at 4096px a side
- server/readable.ts — serves uploads back to windows, HEIC as JPEG
- server/drafts.ts — prompt-box text and attachments, held on the Mac
- server/phoneChat.ts — builds phone chat state and preserves session picture names and extensions
- server/usage.ts — account usage limits and the sign-in renewal behind them
- server/chatSwitch.ts — applies an agent's model, effort or account change to a chat from its next turn
- server/handlers/talk.ts — the agent talk tools, including the switch and limit-failure answers
- server/talk.ts — which chats an agent may reach, per the talk settings
- server/designSheet.ts — relays a project's design sheet and review/keep actions from its playground
- server/handlers/components.ts — component handlers, including the shared start-playground helper

## Rules and traps

- Never put domain logic in routes/socket — dispatch to server/handlers/index.ts; what each message does lives per-domain.
- Never weaken the gate: mutating HTTP needs token + permitted origin, socket needs both at upgrade; GETs stay open.
- The port is identity (origin for stored prefs) — claim it via server/port.ts, never silently fall to an ephemeral port.
- Transcript fan-out is scoped: live per-chat events go only to windows showing that chat; the snapshot and projects page carry only Home's and leads' tails.
- Persist carefully: uploads as URL-backed files, never inline base64 in transcript events; stores keep their config folder fixed when created.
- HEIC/HEIF is converted to JPEG on upload and again when served; a HEIC file must never reach a window as-is.
- Saved sidebar layouts from before folder nesting must still load unchanged.
- Session picture names must retain their file extensions so the phone's Quick Look can identify the image format.
- A chat's account or model change must restart its idle process; otherwise the old account keeps serving turns and can hit the same limit again.
- The socket origin check admits only the dev origin on port 5173; a window served from any other port is turned away, so a scratch server must be reached from 5173.

## What it talks to

- Protocol — every socket message is typed and validated in shared/protocol.ts and shared/clientSchema.ts
- Chat runs and queue — handlers under server/handlers/* implement prompt/turn/rewind semantics on ServerContext; talk tools in server/handlers/talk.ts drive chat switches
- Agent harnesses — session managers and usage/resource sources plug into server.ts assembly
- Bridge — HTTP routes proxy bridge pictures/calls via bridge state
- Desktop shell — single-instance lock and served UI origin depend on the claimed port
- Terminal app — reads the nested sidebar layout from shared/sidebar.ts
- Component library (mycelium) — design sheet handlers start each project's playground and relay its sheet API
