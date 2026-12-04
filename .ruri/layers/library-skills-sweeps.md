# ruri — Library, skills and sweeps

One layer of ruri's stack, owning `server/components.ts, server/library.ts, server/libraryRefresh.ts, server/shots.ts, server/photographer.ts, server/sweep.ts, server/skills.ts, server/handlers/components.ts, server/handlers/skills.ts, server/checkouts.ts, shared/librarySearch.ts, server/designSheet.ts`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer library-skills-sweeps` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer library-skills-sweeps add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer keeps each project's component library (user names, handles, code refs, and screenshots), plus repo-wide naming sweeps and harness skills. The store is server/components.ts with the agent CLI in server/library.ts; handlers, refresh, screenshots, sweeps, and skills orbit it. Newcomer idea: the filesystem and git are truth. This layer indexes, names, and photographs what exists, and never renders it.

## Where to change what

- **Component store and naming tools:** server/components.ts, server/library.ts, server/handlers/components.ts
- **Agent library CLI (search/show/add/register):** server/library.ts, server/components.ts
- **Library page and app-side host:** server/handlers/components.ts, server/components.ts, server/library.ts
- **Keeping it true to the code (after each turn, at launch, Update everything):** server/handlers/components.ts, server/checkouts.ts, server/libraryRefresh.ts
- **Repo sweep naming unnamed UI:** server/sweep.ts, server/library.ts, server/components.ts
- **Mechanical screenshots of components:** server/shots.ts, server/handlers/components.ts, server/sweep.ts
- **Agent-taken photographs:** server/photographer.ts, server/handlers/components.ts, server/components.ts
- **Skills list/toggle/install:** server/skills.ts, server/handlers/skills.ts
- **Search shared by agents and the page:** shared/librarySearch.ts, server/library.ts
- **Live components (mycelium) and the design sheet, on or off per project:** server/mycelium.ts, server/designSheet.ts, server/handlers/components.ts, server/handlers/projects.ts

## How it works

- **Register and reuse a component:** agent runs ruri register --name (server/library.ts, paths read in its checkout via checkouts.ts) → the naming card or straight in (handlers/components.ts propose: bypass, or a teammate's chat) with the code's signature → later agents ruri search/show/add (copies land in their checkout; gaps reported) → after each turn and at launch checkLibrary holds signatures against the code (out of date, missing files followed, line anchors)
- **Sweep and photograph a repo:** server/sweep.ts skims source tops, exports, CSS classes for candidates → Names proposed and written via server/components.ts index → server/shots.ts boots dev server and captures selector rectangles → Unreachable entries go to agent photo chat via server/photographer.ts prompt
- **Skills management:** server/skills.ts scans global and project skill dirs → server/handlers/skills.ts pushes list and serves bodies → toggle moves folder to skills-off/, install/remove/update shell out to bmo
- **A library travelling with its repo:** syncIndexFile (launch, after each turn, every pushComponents) reads .ruri/components.md back (readIndexFile) → takeIn adds entries the install lacks, takes the file's words for one changed there and untouched here (LibraryFile.listed is the base) → the file is written from the library → listedAs records the new base

## Key files

- server/components.ts — per-project component index, store, mention detection, model tools
- server/library.ts — agent ruri CLI: search/show/add/register, copy planning, arg parsing
- server/handlers/components.ts — app-side host, naming tools, refresh orchestration, library endpoint, shared playground start
- server/sweep.ts — repo skim naming pass for unnamed UI files
- server/libraryRefresh.ts — files followed through git's renames (staged too) and the project's worktrees, line refs found again by anchor text or the component's own classes, commit history for the review
- server/shots.ts — dev-server boot and selector screenshot capture via CaptureHost
- server/skills.ts — filesystem-backed skill listing, toggle via skills-off, bmo shell-outs
- server/photographer.ts — prompt for agent-driven photos of unpictured/changed entries
- server/handlers/skills.ts — skills page messages, command menu data, pushSkills
- server/checkouts.ts — which checkout a session's shell is in (a git worktree counts), the project's worktrees, a component's code signature (codeSig) and the text of lines it reaches (anchorsAt)
- shared/librarySearch.ts — the one search the ruri command and the Components page share (stems, prefixes, UI synonyms, typos, partial matches ranked), and searchTerms/wordMatches for marking what matched
- server/designSheet.ts — the design sheet's data path: relays sheet, verdicts, notes and keep new/old between the window and the project's playground

## Rules and traps

- Never invent components or screenshots: files, selectors, and pictures must be observed from source or a running app.
- Out of date is decided by code signatures (shotSig/noteSig, plus filedIn for a worktree's work), not timestamps from turns: anything that files a picture or note must pass the signature of the checkout it was made in, or the next check adopts the project's code as current.
- Do not delete on skill disable: park to skills-off/ so bmo metadata and updates survive.
- Shots cannot cover login-gated, state-dependent, or non-web UI — route those to photographer agent flow, not shots.ts.
- Every path a session gives (files, shots, --dir) resolves against its checkout (checkoutFor), never project.path directly — teammates work in worktrees, and copies or reads in the main checkout were the bug.
- .ruri/components.md is committed and is how the library travels: it holds only what lasts (no picture paths, no out-of-date lines, line refs by anchor text). Never write it with writeIndexFile alone: syncIndexFile takes in what the file lists first (ComponentStore.takeIn), or an install lacking entries cuts the file down to its own.
- Whether live components is on is asked per project, never read from the setting alone: myceliumOn(ctx, project) in server/mycelium.ts — the project's own word (set_mycelium: on / off / default) over the setting in Settings. Turning it off for a project stops its play server.

## What it talks to

- Protocol — NamedComponent, ComponentProposal, Attachment, SkillInfo types in shared/protocol.ts
- Server runtime and transport — uploads storedFilePath, config/ruri dirs, dispatch, channel project resolution
- Bridge / Desktop shell — CaptureHost loads URLs in hidden window and captures element rectangles
- Agent harnesses — smallmodel naming pass feeds sweep; harnesses consume skills and library via ruri CLI
- Appearance (Components page) — imports shared/librarySearch.ts; reads NamedComponent confirmed/missing; sends component_current and component_update found:false
- Design sheet view (window) — handlers/components.ts exposes the shared playground start its data path uses; server/designSheet.ts relays mycelium's sheet to the window
