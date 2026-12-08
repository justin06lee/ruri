# ruri — Server runtime and transport

One layer of ruri's stack, owning `server/, scripts/auth.ts, scripts/lib/server.ts, scripts/port.ts, scripts/uploads-sweep.ts, shared/protocol.ts, shared/clientSchema.ts, bunfig.toml, scripts/test-config.ts, shared/modelLine.ts, shared/sidebar.ts, shared/markerText.ts`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer server-runtime-transport` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer server-runtime-transport add|set|drop <section> …`. Where it and the code disagree, the code is right.

The Node HTTP + WebSocket transport everything rides on: one port serves the UI, uploads, remote screens and the socket every window talks over, assembled around a shared ServerContext in server/server.ts. It enforces origin and token gates, routes domain work to handlers, and carries shared chat, sidebar, agent, model, account, secret and design-sheet state across computers. Desk hosts are the computers that run throwaway desks for agents: this Mac, started only on demand, and any Linux PC on the tailnet, set up over SSH. Chats reach desk tools over /desk-mcp and /desk-call, and agents can switch a chat's model or account when a usage limit is hit.

## Where to change what

- **Server assembly and startup:** server/server.ts, server/context.ts, server/index.ts
- **HTTP routing (health, uploads, static UI, desk and tunnel doors):** server/routes.ts, server/mime.ts, server/readable.ts
- **WebSocket server and client fan-out:** server/socket.ts, server/clients.ts, server/context.ts, shared/protocol.ts
- **Auth gate (origin + token):** server/auth.ts, server/socket.ts, server/routes.ts
- **Accounts (built-in and added, removal, default fallback, signed-out message):** server/accounts.ts, server/sessions.ts, server/accounts.test.ts, shared/protocol.ts
- **Screens (window and phone), desk tools for chats, ports:** server/desks.ts, server/deskMcp.ts, server/sharing.ts, server/handlers/devices.ts
- **Remote screen session state:** server/screenSession.ts, server/screenSession.test.ts, server/desks.ts
- **Remote screen frame rate and phone controls:** server/desks.ts, server/deskTouch.ts, scripts/build-desk.ts, server/desks.test.ts
- **Desk hosts (list, Linux setup over SSH, Mac desks on demand):** server/deskHosts.ts, server/localDesks.ts, server/handlers/devices.ts, server/desks.ts
- **Prompt attachment uploads and HEIC conversion:** server/uploads.ts, server/heic.ts, server/mime.ts, scripts/uploads-sweep.ts
- **Prompt-box attachments shared between phone and desktop:** server/drafts.ts, server/handlers/prompts.ts, server/phoneChat.ts, shared/protocol.ts

## How it works

- **Window connects and stays live:** one claimed port serves HTTP and the socket → upgrade checked for origin and token → client registered with its view → snapshot on connect, then per-chat transcript only to windows showing it → unseen windows have chat streams gated and catch up on wake → each message schema-checked and handed to server/handlers/index.ts
- **Opening a remote screen:** Window sends desk_open → server/handlers/devices.ts asks server/desks.ts → desks.ts starts the helper's gateway if it isn't running and reads its port line → the window gets an embed token and loads the element and stream through /desk/, at whichever door it came in by
- **Chat uses a desk tool:** A chat calls /desk-mcp/<chat> (Claude, as an MCP server over HTTP) or /desk-call/<chat> (other harnesses, plain JSON) → server/deskMcp.ts passes the call to the desk gateway in server/desks.ts → The desk host is chosen (the 'Desks start on' default unless set), and its desk boots if none is running; a Mac host is woken only for this request → The result returns in MCP shape, so the chat gets it unchanged
- **Setting up a Linux desk host:** Settings → Devices sends a setup request for a tailnet computer → server/deskHosts.ts connects over SSH and installs hollow with KVM support → The host is registered and its state (free memory, desks) appears in the host list
- **Attachment upload and serve-back:** Base64 upload received over HTTP or socket → HEIC/HEIF photos converted to JPEG before storage → Persisted under config uploads dir with sanitized unique path → Transcript carries a small /uploads/<file> URL instead of base64 → Served back with MIME from server/mime.ts; old HEIC files are served as JPEG → Stale files reaped by scripts/uploads-sweep.ts

## Key files

- server/server.ts — assembles stores, managers, timers, routes and socket on one port
- server/context.ts — the shared ServerContext object every part takes first
- server/desks.ts — starts and reaches the desk helper's gateway for remote screens
- server/screenSession.ts — session state for remote screens
- server/deskTouch.ts — phone-side touch and control bridge for a remote screen
- server/deskMcp.ts — desk tools for chats, served over /desk-mcp and /desk-call
- server/deskHosts.ts — lists, removes and sets up desk hosts, including Linux over SSH
- server/localDesks.ts — runs desks on this Mac under Apple virtualization, woken on demand
- server/tunnel.ts — the /tunnel door that carries forwarded ports for a paired device
- server/ports.ts — which ports this user's programs listen on, each given to the project whose folder (real path) holds the program, sent to windows as 'ports'
- server/accounts.ts — built-in and added accounts, their removal and fallback to the default

## Rules and traps

- Never put domain logic in routes/socket — dispatch to server/handlers/index.ts; what each message does lives per-domain.
- Never weaken the gate: mutating HTTP needs token + permitted origin, socket needs both at upgrade; GETs stay open.
- The port is identity (origin for stored prefs) — claim it via server/port.ts, never silently fall to an ephemeral port.
- Transcript fan-out is scoped: live per-chat events go only to windows showing that chat; the snapshot and projects page carry only Home's and leads' tails.
- Persist carefully: uploads as URL-backed files, never inline base64 in transcript events; stores keep their config folder fixed when created.
- HEIC/HEIF is converted to JPEG on upload and again when served; a HEIC file must never reach a window as-is.
- Saved sidebar layouts from before folder nesting must still load unchanged.
- Session picture names keep their extensions: the phone's Quick Look reads the format from them.
- A chat's account or model change restarts its idle process, or the old account keeps serving turns.
- Wayland asks at the screen once; helper check never captures.

## What it talks to

- Protocol — every socket message is typed and validated in shared/protocol.ts and shared/clientSchema.ts
- Chat runs and queue — handlers under server/handlers/* implement prompt/turn/rewind semantics on ServerContext; talk tools in server/handlers/talk.ts drive chat switches
- Agent harnesses — session managers and usage/resource sources plug into server.ts assembly; chats reach desk tools over /desk-mcp and /desk-call
- Bridge — HTTP routes proxy bridge pictures/calls via bridge state
- Desktop shell — single-instance lock and served UI origin depend on the claimed port; desktop/forwards.ts opens port forwards through /tunnel; desktop/main.ts and preload.ts open another paired computer's screen with that computer's key used only for its screen requests
- Terminal app — reads the nested sidebar layout from shared/sidebar.ts
- Component library (mycelium) — design sheet handlers start each project's playground and relay its sheet API
- Screen helper (desk/) — server/desks.ts launches the Go helper that streams a computer's screen; hollow runs as the Linux desk host and on this Mac
- Web window — the screen and ports views call /desk/ at the server's base address; Settings → Devices and the computers menu read the desk host list and running desks; Settings → Accounts lists accounts and sends removals through the protocol
