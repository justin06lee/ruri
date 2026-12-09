# ruri — Screen helper (desk)

One layer of ruri's stack, owning `desk/, scripts/build-desk.ts, server/desks.ts, server/handlers/devices.ts, web/src/components/Screen.tsx, server/deskHosts.ts, server/localDesks.ts, server/deskMcp.ts, web/src/components/DeskHosts.tsx, server/deskTouch.ts`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer screen-helper-desk` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer screen-helper-desk add|set|drop <section> …`. Where it and the code disagree, the code is right.

The screen helper is a single Go program, desk/main.go, that packages bangboo and hollow as libraries so ruri can show and drive other computers' screens and give agents Linux desks, on a tailnet host or on this Mac (hollow's own binary, run on demand), without installing anything beside it. Each subcommand serves one job: a loopback gateway, an MCP tool server, a permission check, or host management. Agent chats reach desks through server/deskMcp.ts over the one shared gateway. Grasp first: the gateway and this Mac's hollow are children whose lifetime is tied to their stdin, and the master token arrives in an environment variable and is never written down.

## Where to change what

- **Live screen view: the computer the window is onto, another paired one (its /desk/view framed, key added by the shell), an agent's desk, and on the iPhone (ScreenView over /desk/screens and /desk/view, touch turned into clicks, drags, zoom and scrolls, Take Over and Hand Back, messages fading over the picture, 30 fps stream capped at 1920 wide):** web/src/components/Screen.tsx, server/desks.ts, desktop/main.ts, desktop/preload.ts, server/deskTouch.ts
- **Wayland screen view on Linux (desktop screen-sharing portal: consent once, remembered, screen and input):** server/screenSession.ts, server/screenSession.test.ts, desk/main.go
- **Agent desk tools for chats (MCP over HTTP):** server/deskMcp.ts, desk/main.go
- **Agent screen and input tools (mcp subcommand):** desk/main.go
- **Screen Recording and Accessibility permission check:** desk/main.go
- **Hollow hosts: list, add, remove, scan the tailnet, and use a host for desks:** desk/main.go, server/desks.ts
- **Desk hosts in Settings: list, default host, make one over SSH:** server/deskHosts.ts, server/handlers/devices.ts, web/src/components/DeskHosts.tsx
- **Desks on this Mac (hollow under Apple's Virtualization framework, woken on demand):** server/localDesks.ts, desk/hollow.entitlements
- **Screen sheet load failures (a frame that won't load says why: refused key, network error, or no answer after 20 seconds):** web/src/components/Screen.tsx, desktop/main.ts, desktop/preload.ts

## How it works

- **Gateway start and stop:** ruri's server runs `ruri-desk gateway` with RURI_DESK_TOKEN set in the environment → The helper binds bangboo's gateway to a free loopback port → The helper writes the first stdout line as {"port": N} → The server connects to that port and shows desks, including the <phaethon-desk> element → The gateway stops when its stdin closes
- **Agent uses a desk:** A chat calls the desk tools at /desk-mcp/<chat> (Claude) or /desk-call/<chat> (other harnesses) → server/deskMcp.ts passes the call through to the one shared gateway connection → The gateway boots a desk on the chosen host, such as tenet via hollow, in about 20 seconds → The agent runs commands or looks at the desk's screen → The desk shuts down after 15 idle minutes
- **Desk on this Mac:** An agent calls desk_new with no host, this Mac's name, or this Mac as the user's choice → LocalDesks.wakeFor starts desk/build/hollow serve on 127.0.0.1:7071 with --with-stdin → The gateway boots the desk through the loopback registry entry → hollow stops 5 minutes after its last desk, and with ruri
- **Screen stream while someone watches:** A screen view opens (the window, the phone, or another paired computer's /desk/view) → The helper starts a ScreenCaptureKit live stream for that screen → Frames are sent as the screen changes, up to 30 a second → The stream stops 3 seconds after the last viewer leaves

## Key files

- desk/main.go — the single entry point, with one subcommand per job (gateway, mcp, check, hosts with live status, desks, host-add, host-rm, scan) and the live screen stream
- server/deskMcp.ts — serves the desk tools to agent chats over HTTP and forwards calls to the gateway
- scripts/build-desk.ts — builds desk/build/ruri-desk, hollow-linux-amd64 (copied to Linux hosts) and, on Apple silicon, hollow (signed with desk/hollow.entitlements) from the checkouts beside ruri or pinned commits; the app carries all three in Resources/bin
- server/desks.ts — starts the gateway on demand (RURI_DESK, else desk/build), stops it 15 min idle, mints embed tokens, passes only the element and a desk's stream through
- server/deskTouch.ts — the phone's screen page: touch into input, the phone's keyboard, Take Over and Hand Back, and the bridge that lets the phone draw its own controls
- server/desks.test.ts — tests the stream's lifecycle: starts once, falls back when it can't start, stops when idle
- server/screenSession.ts — the Wayland screen session through the desktop's screen-sharing portal, with the remembered consent and the 30-second idle stop
- server/screenSession.test.ts — tests the Wayland session's consent wait and idle stop
- web/src/components/Screen.tsx — the glass sheet for a screen: the onto computer's, an agent's desk, or another paired computer's (an iframe of its /desk/view), with load failures reported in place of a blank frame

## Rules and traps

- The master token comes from RURI_DESK_TOKEN and must never be written down
- The first stdout line of the gateway must be {"port": N}, because the server reads the port from it
- The gateway stops when stdin closes, so the server must keep stdin open for as long as the gateway should run
- Nothing is installed beside the helper: bangboo and hollow stay inside the ruri binary as libraries
- Chats share ruri's one gateway connection through server/deskMcp.ts; never start a separate helper process per chat
- Never run 'ruri-desk check' while the gateway is up: a second process can't open the screen and check hangs without printing, so desk_open checks only when the gateway isn't running
- A bangboo or hollow change the app needs means bumping PINNED in scripts/build-desk.ts: builds without the checkouts beside ruri use those commits

## What it talks to

- Server runtime and transport — server/desks.ts starts this helper, reads its port line, and talks to the gateway it opens
- Agent chats — server/deskMcp.ts gives each chat the desk tools over HTTP at /desk-mcp/<chat> and /desk-call/<chat>
- Bridge — the desks it serves are the same screen-driving capability the bridge exposes; the bridge's instructions now mark it as the fallback for desk work
- iPhone companion app — the phone lists screens at GET /desk/screens and opens /desk/view in a pinned WKWebView; server/deskTouch.ts in that page turns touches into the element's input and takes the phone's keyboard (ruriType, ruriKey)
- Desktop app — desktop/main.ts hosts the same screen view in the window, fed by the same stream, and reports frame load failures back to the sheet through desktop/preload.ts
- Linux desktop — the Wayland screen and input come through xdg-desktop-portal, which shows the one-time consent dialog on that computer
