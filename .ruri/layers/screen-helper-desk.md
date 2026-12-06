# ruri — Screen helper (desk)

One layer of ruri's stack, owning `desk/, scripts/build-desk.ts, server/desks.ts, server/handlers/devices.ts, web/src/components/Screen.tsx`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer screen-helper-desk` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer screen-helper-desk add|set|drop <section> …`. Where it and the code disagree, the code is right.

The screen helper is a single Go program, desk/main.go, that packages bangboo and hollow as libraries so ruri can show and drive other computers' screens without installing anything beside it. ruri's server starts it with a subcommand, and each subcommand serves one job: a loopback gateway, an MCP tool server for agents, a permission check, or host management. The idea to grasp first is that the gateway is a child process whose lifetime is tied to its stdin, and that the master token arrives from ruri in an environment variable and is never written to disk.

## Where to change what

- **Live screen view of a computer (gateway):** desk/main.go
- **Agent screen and input tools (mcp):** desk/main.go
- **Screen Recording and Accessibility permission check:** desk/main.go
- **Hollow hosts: list, add, remove, and scan the tailnet:** desk/main.go

## How it works

- **Gateway start and stop:** ruri's server runs `ruri-desk gateway` with RURI_DESK_TOKEN set in the environment → The helper binds bangboo's gateway to a free loopback port → The helper writes the first stdout line as {"port": N} → The server connects to that port and shows desks, including the <phaethon-desk> element → The gateway stops when its stdin closes

## Key files

- desk/main.go — the single entry point, with one subcommand per job (gateway, mcp, check, hosts, host-add, host-rm, scan)
- scripts/build-desk.ts — builds desk/build/ruri-desk from the bangboo and hollow checkouts beside ruri, else from GitHub at pinned commits (desk/.deps); bun run build runs it and the app carries the binary as Resources/bin/ruri-desk
- server/desks.ts — starts the gateway on demand (RURI_DESK, else desk/build), stops it 10 min idle, mints embed tokens, passes only the element and a desk's stream through
- web/src/components/Screen.tsx — the glass sheet that loads <phaethon-desk> for the computer the window is onto, opened from the computers menu

## Rules and traps

- The master token comes from RURI_DESK_TOKEN and must never be written down
- The first stdout line of the gateway must be {"port": N}, because the server reads the port from it
- The gateway stops when stdin closes, so the server must keep stdin open for as long as the gateway should run
- Nothing is installed beside the helper: bangboo and hollow stay inside the ruri binary as libraries
- Never run 'ruri-desk check' while the gateway is up: a second process can't open the screen and check hangs without printing, so desk_open checks only when the gateway isn't running
- A bangboo or hollow change the app needs means bumping PINNED in scripts/build-desk.ts: builds without the checkouts beside ruri use those commits

## What it talks to

- Server runtime and transport — server/desks.ts starts this helper, reads its port line, and talks to the gateway it opens
- Bridge — the desks it serves are the same screen-driving capability the bridge exposes for previews
- iPhone companion app — not directly; the phone reaches desks only through the Mac server
