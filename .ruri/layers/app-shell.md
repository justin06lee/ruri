# ruri — App shell, state and tooling

One layer of ruri's stack, owning `web/src/, web/index.html, eslint.config.js, scripts/run-tests.ts, vite.config.ts, scripts/session-settings.ts, scripts/sharing.ts, Makefile, package.json, scripts/build-main.ts, scripts/make-icon.sh, build/, scripts/notarize.sh`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer app-shell` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer app-shell add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer is the web app shell: entry HTML, React root, global zustand store with socket wiring, local-first prefs, and global theme styles. It freezes a window nobody can see (minimised, hidden, another Space, or fully covered, not merely unfocused): inbound updates are held with only the latest kept and applied in one redraw on wake, while agents and terminals keep running. It also holds the computer switcher, the open-ports control and the full-window remote screen. styles.css carries the manga theme tokens and the glass shapes, and the beat/awake/spin clocks define how anything may move.

## Where to change what

- **App root and page routing:** web/src/App.tsx, web/src/main.tsx, web/index.html
- **Global store, socket and prefs:** web/src/store.ts, web/src/prefs.ts
- **Computer switcher, presence, a project's Move to:** web/src/components/Computers.tsx, web/src/lib/presence.ts, web/src/lib/move.ts, web/src/components/Sidebar.tsx
- **Open ports control:** web/src/components/OpenPorts.tsx, web/src/lib/shell.ts, web/src/store.ts
- **Remote screen view:** web/src/components/Screen.tsx, web/src/store.ts, web/src/styles.css
- **Design sheet view:** web/src/components/DesignSheet.tsx, web/src/store.ts, web/src/components/ChatPane.tsx, web/src/styles.css
- **Asleep frozen hold and catch-up:** web/src/lib/held.ts, web/src/store.ts
- **Global manga theme and glass styles:** web/src/styles.css
- **Glass sidebar, top bar and prompt box shapes:** web/src/styles.css, web/src/components/Sidebar.tsx
- **Empty-chat prompt box width:** web/src/styles.css
- **Animation clocks:** web/src/lib/beat.ts, web/src/lib/spin.ts, web/src/lib/awake.ts
- **Queued message hold-to-send and glass queue cards:** web/src/components/Queue.tsx, web/src/styles.css
- **Fixture eyeball mode:** web/src/fixture.ts, web/src/store.ts

## How it works

- **App boot to live state:** web/index.html loads web/src/main.tsx → main.tsx paints cached pref theme then mounts web/src/App.tsx → App.tsx connects web/src/store.ts socket once → store hydrates prefs via web/src/prefs.ts and prewarms transcripts → clocks in web/src/lib/beat.ts and web/src/lib/spin.ts start only while awake per web/src/lib/awake.ts
- **Asleep freeze to wake catch-up:** window sleeps and store sets live false → web/src/lib/held.ts holds inbound updates keeping only the latest of each kind → server holds chat streams at the marked position → on wake held updates apply in a single redraw → server sends each open chat exactly what it missed
- **Open a remote computer's screen:** web/src/components/Computers.tsx lists computers and the chosen one shows in the label → web/src/lib/presence.ts keeps the menu mounted while it animates out → web/src/store.ts asks the server to open a screen for that computer → web/src/components/Screen.tsx mounts full window with bangboo's element against the server's base address → web/src/components/OpenPorts.tsx opens forwarded ports through web/src/lib/shell.ts when the window is on another computer
- **Design sheet review:** project page menu in web/src/components/ChatPane.tsx opens Design sheet beside Components → web/src/store.ts requests the project's sheet over the protocol and re-reads it every 5 seconds while on screen → web/src/components/DesignSheet.tsx groups items by layer with the inbox of unsorted components → a verdict and note are saved per item, with pictures pasted or dropped into the note → a changed item shows Approved and Now side by side with Keep new / Keep old
- **Fixture screenshot pass:** open ?fixture to run web/src/fixture.ts installFixture → fixture drives web/src/store.ts with canned events and statuses → eyeball or screenshot with no server and no tokens

## Key files

- web/src/store.ts — global zustand store, socket send/watchers, drafts and transcripts
- web/src/components/DesignSheet.tsx — design sheet page: layers, verdicts, notes and Keep new/old
- web/src/lib/held.ts — asleep hold queue keeping latest per kind with single-redraw catch-up
- web/src/App.tsx — root component, page switch, connect-once and transcript prewarm
- web/src/main.tsx — boot entry, pref-first paint, copy installer, fixture switch
- web/src/styles.css — manga theme tokens, glass capsules and rounded surfaces, motion-layer rules
- web/src/prefs.ts — localStorage-first pref cache in front of server prefs
- web/src/components/Computers.tsx — computers menu, sidebar foot
- web/src/components/Screen.tsx — full-window remote screen hosting bangboo's element
- web/src/components/OpenPorts.tsx — top-bar control for forwarded ports
- web/src/lib/presence.ts — keeps a menu mounted while it animates out
- web/src/lib/shell.ts — window-side calls into the desktop shell
- web/src/components/Queue.tsx — queued prompt card with the hold-to-send fill

## Rules and traps

- No CSS animations for ambient motion — drive steps from lib/beat.ts or lib/spin.ts so Chromium composites one layer instead of repainting at display rate.
- Never touch the DOM when a tick changes nothing, and never move anything while asleep, out of view, or under prefers-reduced-motion. Asleep means unseen (document.hidden), never merely unfocused — a visible window that slept on blur froze chats mid-reply; focus only sets the peek band's drag region (data-unfocused).
- A pref set this session wins over an arriving server snapshot — do not let hydrate overwrite touched keys.
- Surfaces differ by shade, never by line or shadow: keep --edge invisible and use --rim for genuine frames.
- Menus opened from the prompt box must stay nearly solid — a see-through menu let the conversation show sharp under every row.
- Menus must animate out through lib/presence.ts — a menu removed at once on close snaps shut, which the brief forbids.
- Derive presence during render, not inside an effect — the linter rejects setting state in an effect.
- The remote screen uses the server's base address, never the page's origin — in dev the page and server run on different ports.
- Tuner page and tuner-save endpoint are dev-only and must never enter the app bundle or production build.
- Fixture mode is screenshots and timing only — it never talks to a server or spends tokens.
- Leaving cards in the design sheet keep their fade timer across re-renders — clearing it on every render leaves a card stuck half-faded.

## What it talks to

- Protocol — store.ts types every client/server message from shared/protocol.ts
- Sidebar folders — the folder layout arrives in the server snapshot and folder changes go back as client messages typed in shared/protocol.ts
- Appearance — tuner.tsx writes src/peek.ts and styles.css carries theme tokens theme.ts paints into
- Chat runs and queue — store watchers deliver server transcripts, queue, progress and permissions
- Background scripts — the newest script line and quiet time arrive from the server over the protocol typed in shared/protocol.ts, and AgentCard and AgentsPage render them
- Design sheet — store.ts requests a project's sheet and review/keep actions over the protocol typed in shared/protocol.ts, and server/designSheet.ts relays them from the project's mycelium playground
- Computers and screens — store.ts requests screens and computer state over the protocol typed in shared/protocol.ts, and the server opens each screen's door
- Desktop shell — lib/shell.ts calls the desktop preload to open port forwards and to hand a screen to the window
- Terminals, agents and integrations — prefs.ts cache fronts server/prefs.ts over the socket
- Project hooks — store.ts and styles.css carry the hooks UI state and styling; the hook logic itself lives in the integrations layer
