# ruri — App shell, state and tooling

One layer of ruri's stack, owning `web/src/, web/index.html, eslint.config.js, scripts/run-tests.ts, vite.config.ts, scripts/session-settings.ts, scripts/sharing.ts, Makefile, package.json, scripts/build-main.ts, scripts/make-icon.sh, build/, scripts/notarize.sh, scripts/self-update.sh`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer app-shell` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer app-shell add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer is the web app shell: entry HTML, React root, global zustand store with socket wiring, local-first prefs, global theme styles, and the build and tooling scripts. It freezes a window nobody can see (minimised, hidden, another Space, or fully covered, not merely unfocused): inbound updates are held with only the latest kept and applied in one redraw on wake, while agents and terminals keep running. It also holds the computer switcher, which lists every paired computer's screen and running desks, the Devices page for desk hosts, the open-ports control and the full-window remote screen. styles.css carries the manga theme tokens and the glass shapes, and the beat/awake/spin clocks define how anything may move. The updater restarts ruri only when no chat is working, and a failed status check must wait just as a busy one does.

## Where to change what

- **App root and page routing:** web/src/App.tsx, web/src/main.tsx, web/index.html
- **Global store, socket and prefs:** web/src/store.ts, web/src/prefs.ts
- **Computer switcher, presence, a project's Move to:** web/src/components/Computers.tsx, web/src/lib/presence.ts, web/src/lib/move.ts, web/src/components/Sidebar.tsx
- **Desk hosts in Settings → Devices:** web/src/components/Devices.tsx, web/src/store.ts
- **Accounts page and Remove per account:** web/src/components/Accounts.tsx
- **Open ports control:** web/src/components/OpenPorts.tsx, web/src/styles.css, web/src/lib/shell.ts, web/src/store.ts
- **Remote screen view:** web/src/components/Screen.tsx, web/src/store.ts, web/src/styles.css
- **Design sheet view:** web/src/components/DesignSheet.tsx, web/src/store.ts, web/src/components/ChatPane.tsx, web/src/styles.css
- **Asleep frozen hold and catch-up:** web/src/lib/held.ts, web/src/store.ts
- **Self-update restart gate:** scripts/self-update.sh
- **Global manga theme and glass styles:** web/src/styles.css

## How it works

- **App boot to live state:** web/index.html loads web/src/main.tsx → main.tsx paints cached pref theme then mounts web/src/App.tsx → App.tsx connects web/src/store.ts socket once → store hydrates prefs via web/src/prefs.ts and prewarms transcripts → clocks in web/src/lib/beat.ts and web/src/lib/spin.ts start only while awake per web/src/lib/awake.ts
- **Asleep freeze to wake catch-up:** window sleeps and store sets live false → web/src/lib/held.ts holds inbound updates keeping only the latest of each kind → server holds chat streams at the marked position → on wake held updates apply in a single redraw → server sends each open chat exactly what it missed
- **Update restart gate:** scripts/self-update.sh runs the update and then waits to restart ruri → it asks ruri every 5 seconds whether any chat is working → a timed-out or empty check is treated as busy and the restart waits → the restart goes ahead only on a real answer showing no chat working, or when ruri is not running
- **Open a remote computer's screen:** web/src/components/Computers.tsx lists paired computers and running desks, the chosen one shows in the label → web/src/lib/presence.ts keeps the menu mounted while it animates out → web/src/store.ts asks the server to open a screen for that computer → web/src/components/Screen.tsx mounts full window with bangboo's element against the server's base address → web/src/components/OpenPorts.tsx opens forwarded ports through web/src/lib/shell.ts when the window is on another computer
- **Set up a desk host:** web/src/components/Devices.tsx lists desk hosts with their free memory and open desks → 'Desks start on' picks the default host, most free memory or a chosen one → 'Could host desks' sends a set-up request over the protocol → the server installs the desk runner on the computer over SSH → hosts that cannot run desks show a plain reason such as ARM

## Key files

- web/src/store.ts — global zustand store, socket send/watchers, drafts and transcripts
- web/src/components/DesignSheet.tsx — design sheet page: layers, verdicts, notes and Keep new/old
- web/src/lib/held.ts — asleep hold queue keeping latest per kind with single-redraw catch-up
- web/src/App.tsx — root component, page switch, connect-once and transcript prewarm
- web/src/main.tsx — boot entry, pref-first paint, copy installer, fixture switch
- web/src/styles.css — manga theme tokens, glass capsules and rounded surfaces, motion-layer rules
- web/src/prefs.ts — localStorage-first pref cache in front of server prefs
- web/src/components/Computers.tsx — computers menu listing screens and desks, sidebar foot
- web/src/components/Devices.tsx — Settings → Devices page for desk hosts and their set-up
- web/src/components/Accounts.tsx — Settings → Accounts list with Remove on every account but each harness's default
- web/src/components/Screen.tsx — full-window remote screen for any paired computer
- web/src/components/OpenPorts.tsx — top-bar port pills in a sideways-scrolling strip

## Rules and traps

- No CSS animations for ambient motion — drive steps from lib/beat.ts or lib/spin.ts so Chromium composites one layer instead of repainting at display rate.
- Never touch the DOM when a tick changes nothing, and never move anything while asleep, out of view, or under prefers-reduced-motion. Asleep means unseen (document.hidden), never merely unfocused — a visible window that slept on blur froze chats mid-reply; focus only sets the peek band's drag region (data-unfocused).
- A pref set this session wins over an arriving server snapshot — do not let hydrate overwrite touched keys.
- Surfaces differ by shade, never by line or shadow: keep --edge invisible and use --rim for genuine frames.
- Menus opened from the prompt box must stay nearly solid — a see-through menu let the conversation show sharp under every row.
- Menus must animate out through lib/presence.ts — a menu removed at once on close snaps shut, which the brief forbids.
- Derive presence during render, not inside an effect — the linter rejects setting state in an effect.
- The remote screen uses the server's base address, never the page's origin — in dev the page and server run on different ports.
- A paired computer's key is sent only with that computer's own screen requests, never with another screen.

## What it talks to

- Protocol — store.ts types every client/server message from shared/protocol.ts
- Sidebar folders — the folder layout arrives in the server snapshot and folder changes go back as client messages typed in shared/protocol.ts
- Appearance — tuner.tsx writes src/peek.ts and styles.css carries theme tokens theme.ts paints into
- Chat runs and queue — store watchers deliver server transcripts, queue, progress and permissions
- Background scripts — the newest script line and quiet time arrive from the server over the protocol typed in shared/protocol.ts, and AgentCard and AgentsPage render them
- Design sheet — store.ts requests a project's sheet and review/keep actions over the protocol typed in shared/protocol.ts, and server/designSheet.ts relays them from the project's mycelium playground
- Computers, screens and desks — store.ts requests screens, computer state and desk hosts over the protocol typed in shared/protocol.ts, and the server opens each screen's door and runs the desk hosts
- Desktop shell — lib/shell.ts calls the desktop preload to open port forwards and to hand a screen to the window
- Terminals, agents and integrations — prefs.ts cache fronts server/prefs.ts over the socket
