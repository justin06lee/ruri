# ruri — App shell, state and tooling

One layer of ruri's stack, owning `web/src/, web/index.html, eslint.config.js, scripts/run-tests.ts, vite.config.ts, scripts/session-settings.ts, scripts/sharing.ts, Makefile, package.json, scripts/build-main.ts, scripts/make-icon.sh, build/, scripts/notarize.sh`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer app-shell` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer app-shell add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer is the web app shell: entry HTML, React root, global zustand store with socket wiring, local-first prefs, and global theme styles. It freezes a window nobody can see (minimised, hidden, another Space, or fully covered, not merely unfocused): inbound updates are held with only the latest kept and applied in one redraw on wake, while agents and terminals keep running. styles.css carries the manga theme tokens and the glass shapes (capsule buttons, rounder corners, a floating sidebar panel), and the beat/awake/spin clocks define how anything may move.

## Where to change what

- **App root and page routing:** web/src/App.tsx, web/src/main.tsx, web/index.html
- **Global store, socket and prefs:** web/src/store.ts, web/src/prefs.ts
- **Asleep frozen hold and catch-up:** web/src/lib/held.ts, web/src/store.ts
- **Global manga theme and glass styles:** web/src/styles.css
- **Glass sidebar, top bar and prompt box shapes:** web/src/styles.css
- **Empty-chat prompt box width:** web/src/styles.css
- **Animation clocks:** web/src/lib/beat.ts, web/src/lib/spin.ts, web/src/lib/awake.ts
- **Queued message hold-to-send and glass queue cards:** web/src/components/Queue.tsx, web/src/styles.css
- **Fixture eyeball mode:** web/src/fixture.ts, web/src/store.ts
- **Art tuner dev tool:** vite.config.ts
- **Shared chat card pieces:** web/src/components/chat/AgentCard.tsx, web/src/components/chat/Icon.tsx, web/src/components/chat/empty.ts
- **Script progress on agent cards and Agents page:** web/src/components/chat/AgentCard.tsx, web/src/lib/quiet.ts, web/src/components/AgentsPage.tsx, web/src/styles.css
- **Build, lint and script tests:** package.json, vite.config.ts, eslint.config.js, scripts/run-tests.ts

## How it works

- **App boot to live state:** web/index.html loads web/src/main.tsx → main.tsx paints cached pref theme then mounts web/src/App.tsx → App.tsx connects web/src/store.ts socket once → store hydrates prefs via web/src/prefs.ts and prewarms transcripts → clocks in web/src/lib/beat.ts and web/src/lib/spin.ts start only while awake per web/src/lib/awake.ts
- **Asleep freeze to wake catch-up:** window sleeps and store sets live false → web/src/lib/held.ts holds inbound updates keeping only the latest of each kind → server holds chat streams at the marked position → on wake held updates apply in a single redraw → server sends each open chat exactly what it missed
- **Fixture screenshot pass:** open ?fixture to run web/src/fixture.ts installFixture → fixture drives web/src/store.ts with canned events and statuses → eyeball or screenshot with no server and no tokens
- **Release artifacts:** make build in a clean worktree of the tag (signs as ruri dev) → bunx electron-builder --mac dir --x64 and --linux dir --x64 --arm64 (cross-builds fine: no native modules ship) → ditto -c -k --norsrc --noextattr --noacl --keepParent per .app, tar.gz of each linux-*-unpacked plus build/icon.svg → checksums.txt → gh release create --draft

## Key files

- web/src/store.ts — global zustand store, socket send/watchers, drafts and transcripts
- web/src/lib/held.ts — asleep hold queue keeping latest per kind with single-redraw catch-up
- web/src/App.tsx — root component, page switch, connect-once and transcript prewarm
- web/src/main.tsx — boot entry, pref-first paint, copy installer, fixture switch
- web/src/styles.css — manga theme tokens, glass capsules and rounded surfaces, motion-layer rules
- web/src/prefs.ts — localStorage-first pref cache in front of server prefs
- web/src/components/Queue.tsx — queued prompt card with the hold-to-send fill
- web/src/fixture.ts — canned ?fixture state for UI eyeballing without server
- web/src/tuner.tsx — dev-only peek-band and hero-frame art placer
- web/src/lib/beat.ts — slow shared tick clock for self-moving elements
- web/src/lib/quiet.ts — newest script line and quiet-time readout for running scripts
- vite.config.ts — dev server plus tuner-save endpoint with dev-origin check
- web/src/components/TeamPage.tsx — team roster, Stop/Refresh controls, liaison card and unstaffed chips

## Rules and traps

- No CSS animations for ambient motion — drive steps from lib/beat.ts or lib/spin.ts so Chromium composites one layer instead of repainting at display rate.
- Never touch the DOM when a tick changes nothing, and never move anything while asleep, out of view, or under prefers-reduced-motion. Asleep means unseen (document.hidden), never merely unfocused — a visible window that slept on blur froze chats mid-reply; focus only sets the peek band's drag region (data-unfocused).
- A pref set this session wins over an arriving server snapshot — do not let hydrate overwrite touched keys.
- Surfaces differ by shade, never by line or shadow: keep --edge invisible and use --rim for genuine frames.
- Menus opened from the prompt box must stay nearly solid — a see-through menu let the conversation show sharp under every row.
- Tuner page and tuner-save endpoint are dev-only and must never enter the app bundle or production build.
- Fixture mode is screenshots and timing only — it never talks to a server or spends tokens.
- Zip a .app with ditto -c -k --norsrc --noextattr --noacl --keepParent: plain ditto -c -k stores com.apple.provenance as ._ entries, and Finder's Archive Utility unpacks those as real ._ files inside Electron Framework.framework, breaking the signature (unsealed contents in an embedded framework).
- Never launch a second ruri build (a release copy, a test bundle) with only RURI_USER_DATA set: it claims port 7776 and SIGTERMs the running ruri's server (server/port.ts reclaim). Set RURI_PORT, RURI_CONFIG_DIR and RURI_USER_DATA, and open -n.
- electronLanguages keeps both en (macOS en.lproj) and en-US (Linux locales/en-US.pak): with en alone the Linux build ships an empty locales/. Smoke-test Linux tarballs with ruri-release-cache/v0.77.0/linux-smoke.sh, which must see ruri stay up, not just answer once.
- Every release also bumps Casks/ruri.rb in justin06lee/homebrew-tap (version and both sha256s; check with brew style, brew audit --cask --strict --online, brew fetch --cask) and ruri.codes' src/release.ts VERSION. Its links use releases/latest/download/<name>, so the asset names never change.

## What it talks to

- Protocol — store.ts types every client/server message from shared/protocol.ts
- Sidebar folders — the folder layout arrives in the server snapshot and folder changes go back as client messages typed in shared/protocol.ts
- Appearance — tuner.tsx writes src/peek.ts and styles.css carries theme tokens theme.ts paints into
- Chat runs and queue — store watchers deliver server transcripts, queue, progress and permissions
- Background scripts — the newest script line and quiet time arrive from the server over the protocol typed in shared/protocol.ts, and AgentCard and AgentsPage render them
- Terminals, agents and integrations — prefs.ts cache fronts server/prefs.ts over the socket
- Project hooks — store.ts and styles.css carry the hooks UI state and styling; the hook logic itself lives in the integrations layer
- Passwords vault — store.ts carries vault state the server sends over the socket for the Passwords page in Settings
- Accounts — store.ts sends a chat's own and a project's account picks over the protocol typed in shared/protocol.ts, and server/accounts.ts resolves which account a chat runs on
- Trusted agents — store.ts and PermissionBanner.tsx show handed cards with their 'asked of' line and deadline, and TrustedAgents.tsx sends the trust choice over the protocol typed in shared/protocol.ts; the handoff decision itself lives on the server in server/trusted.ts
