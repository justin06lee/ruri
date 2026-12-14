# ruri — Conversation: composer and chat

One layer of ruri's stack, owning `web/src/components/Composer.tsx, web/src/components/Attachments.tsx, web/src/components/Markers.tsx, web/src/components/Sketch.tsx, web/src/components/CommandMenu.tsx, web/src/components/ChatPane.tsx, web/src/components/EventView.tsx, web/src/components/Exchange.tsx, web/src/components/Diff.tsx, web/src/components/Questions.tsx, web/src/components/PermissionBanner.tsx, web/src/components/Thinking.tsx, web/src/components/Selection.tsx, web/src/components/Terminal.tsx, web/src/markdown.tsx, web/src/lib/markers.ts, web/src/lib/files.ts, web/src/lib/commandLine.ts, web/src/lib/markdownHtml.ts, web/src/lib/highlighter.ts, web/src/lib/highlight.worker.ts, web/src/lib/transcript.ts, web/src/lib/scrollGate.ts, web/src/lib/rapid.ts, web/src/components/PromptRail.tsx, web/src/components/CodePanel.tsx, web/src/components/Changes.tsx, web/src/lib/codePanel.ts, web/src/lib/railLabel.ts, web/src/components/SidebarToggle.tsx`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer conversation` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer conversation add|set|drop <section> …`. Where it and the code disagree, the code is right.

This layer is the conversation surface: composing prompts in Composer.tsx and reading replies in ChatPane.tsx as grouped transcript turns. Rendering is componentized per event kind (EventView, Exchange, Diff, Thinking, Questions), with markdown sanitized to HTML and code highlighting cached and offloaded to a worker. A newcomer must grasp that the prompt is plain text with markers ([image #n], /commands) mirrored as chips, and that the transcript is a flat event stream grouped into turns at render time.

## Where to change what

- **Prompt composing and sending:** web/src/components/Composer.tsx, web/src/lib/markers.ts, web/src/components/CommandMenu.tsx, web/src/lib/commandLine.ts
- **Attachment chips, viewer and region crops:** web/src/components/Attachments.tsx, web/src/components/Composer.tsx, web/src/lib/files.ts
- **HEIC photos in the composer:** web/src/components/Composer.tsx, web/src/components/Attachments.tsx
- **Sketch pad drawing to image:** web/src/components/Sketch.tsx, web/src/components/Composer.tsx
- **Marker chips mirror over textarea:** web/src/components/Markers.tsx, web/src/lib/markers.ts
- **Transcript pane, turns and autoscroll:** web/src/components/ChatPane.tsx, web/src/lib/scrollGate.ts, web/src/components/Exchange.tsx, web/src/lib/transcript.ts
- **Chat look: painting, prompt card and placeholders:** web/src/components/ChatPane.tsx, web/src/components/Composer.tsx, web/src/look.css
- **Transcript event rendering:** web/src/components/EventView.tsx, web/src/components/Exchange.tsx
- **Reply markdown and code blocks:** web/src/markdown.tsx, web/src/lib/markdownHtml.ts, web/src/lib/highlighter.ts, web/src/lib/highlight.worker.ts
- **Diff display:** web/src/components/Diff.tsx, web/src/components/EventView.tsx
- **Question / permission cards:** web/src/components/PermissionBanner.tsx, web/src/components/Questions.tsx
- **Working / thinking indicator:** web/src/components/Thinking.tsx, web/src/components/ChatPane.tsx
- **The shell pane under the chat (tabs, resize, Ctrl+`):** web/src/components/Terminal.tsx, web/src/components/ChatPane.tsx, web/src/components/Composer.tsx
- **Transcript text selection flags:** web/src/components/Selection.tsx, web/src/components/ChatPane.tsx
- **Carry-on after an agent compacted itself:** web/src/components/EventView.tsx, web/src/components/Exchange.tsx, shared/protocol.ts
- **Native design sheet review in the chat window:** web/src/components/ChatPane.tsx, shared/protocol.ts
- **Prompt rail (marks at the pane's left edge, jump to a prompt):** web/src/components/PromptRail.tsx, web/src/components/ChatPane.tsx

## How it works

- **Send a prompt:** Type plain text with markers in Composer.tsx textarea → Markers parsed and mirrored as chips via lib/markers.ts and Markers.tsx → Attachments and sketch images appended with region crops from Attachments.tsx; HEIC files become JPEG on add → Slash command resolved via CommandMenu.tsx and scripts/commands.ts → Sent through store send; ChatPane.tsx groups reply events into turns via Exchange.tsx groupTurns
- **Render a reply:** ChatPane.tsx receives flat TranscriptEvent stream → Exchange.tsx groupTurns folds user prompt through following events; compaction stands solo → EventView.tsx renders each event kind with shortened paths and command chips → Markdown goes through lib/markdownHtml.ts with DOMPurify then markdown.tsx components → Code blocks highlight inline or via highlight.worker.ts with cache in highlighter.ts
- **Answer a question:** Ask/permission event renders QuestionCard in Questions.tsx or PermissionBanner.tsx → One question shown at a time with slide navigation and persisted picks → Answer sent back in harness-native shape via store send
- **Open and quit the shell:** Ctrl+` or the composer's menu opens the pane along the bottom of ChatPane.tsx (Terminal.tsx; its top edge drags, the height is a remembered pref) → the prompt stays usable above it → exit or ^D closes that tab (the server's terminal tabs message); the last one closing closes the pane and puts the caret back in the prompt
- **Review a design item:** The window asks for the sheet with design_sheet_get → server/designSheet.ts reads the playground sheet and broadcasts design_sheet to every open window → The reviewer picks a verdict or types a note with pictures for an item → design_review goes to the server, which posts it to the playground review endpoint → Keep new or keep old sends design_keep, which the server relays the same way → The sheet is re-read every 5 seconds while on screen, so edits show without a reload

## Key files

- web/src/components/Composer.tsx — prompt box, attachment intake and sending
- web/src/components/Attachments.tsx — attachment chips, file kinds and region crops
- web/src/components/Sketch.tsx — sketch pad that exports a drawing as an image
- web/src/lib/markers.ts — marker parsing and text offsets shared with the textarea mirror
- web/src/components/ChatPane.tsx — transcript pane, shell pane host and autoscroll
- web/src/lib/transcript.ts — flat event stream helpers that feed turn grouping

## Rules and traps

- Never put highlighting or sanitizing inline in components: markdown goes via lib/markdownHtml.ts with DOMPurify since model output is untrusted innerHTML.
- Do not re-highlight from scratch: highlighter.ts caches by language plus text and only long blocks go to highlight.worker.ts; short blocks stay inline.
- Keep markers as text: find, move, space and strip them only with lib/markers.ts so mirror width and wrapping stay identical to the textarea.
- Compaction events are solo turns in groupTurns and never fold or host other events.
- Sketch keeps shapes and redraws at export size with per-channel autosave; it closes only on its own close button, never on Escape.
- A user event whose text opens with CARRY_ON (shared handoffNote) is ruri's carry-on after a self-compaction: render it as CarryOn, never as the user's bubble or as a letter from its `from` (with `carried` that only says whose job it still is); server continuePrompt must keep opening with CARRY_ON.
- The shell is a pane of the chat, never a mode of the composer: Composer.tsx only asks for it to open. A channel's tab list can be empty — an empty list means no pane, not a pane to fill.
- A card handed to a trusted agent still shows in PermissionBanner with its 'asked of' line, and stays answerable by the user until the handoff turns over to them.
- Chromium cannot decode HEIC/HEIF: never render a raw HEIC file in an <img>; convert it to JPEG at intake in Composer.tsx so the thumbnail, region crops and the model's picture all work.
- Closing a script or agent page must leave the chat at the bottom unless the user had scrolled up on purpose; ChatPane.tsx restores the scrolled-up position in that case, so do not force scroll on close.
- The design window cannot call the playground directly because it is on a different origin; every design sheet read and review goes through the server relay in server/designSheet.ts.

## What it talks to

- Terminals, agents and integrations — the shell pane's tabs and output (server/terminal.ts); a running script's card line and its timed page come from server/scriptWatch.ts and server/scripts.ts, drawn in web/src/components/chat/AgentCard.tsx and AgentsPage.tsx with web/src/lib/quiet.ts
- Uploads and served files — attachments are stored and served by server/uploads.ts and server/readable.ts; a HEIC there is converted to JPEG by server/heic.ts, so the window receives a picture it can show
- Design playground — the design sheet is read and reviewed through server/designSheet.ts; its message types are defined in shared/protocol.ts
- Look and theme — the palette, font and painting come from web/src/look.css and web/src/lib/backdrop.ts; the chat pane and prompt box draw on them, so colour and font changes belong there, not in component code
