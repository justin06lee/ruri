# ruri — iPhone companion app

One layer of ruri's stack, owning `ios/`. The whole stack, and how the layers connect, is in `.ruri/architecture.md`.
Don't edit this file: ruri writes it. `ruri layer iphone-companion-app` prints it with every line numbered, what git says changed in this layer lately and what sessions learned working here; once you have read it that way, put right what your work changed — `ruri layer iphone-companion-app add|set|drop <section> …`. Where it and the code disagree, the code is right.

A SwiftUI phone client paired with one or more ruri computers over certificate-pinned lines, one shown at a time and switched from home. Home mirrors the shown computer's sidebar, including nested folders, with live status and usage limits; chats can be sent, queued, sent now or stopped, and history loads in pages as the reader scrolls up. Replies can include pictures and animated GIFs, and decoded images are cached to avoid repeated work during redraws. Drafts, attachments, sidebar moves and accounts go back to the Mac, which owns all state.

## Where to change what

- **Pairing and the Mac's door:** ios/Ruri/Connection/MacClient.swift, ios/Ruri/Model/Pairing.swift, ios/Ruri/Views/PairView.swift, ios/Ruri/Views/QRScanner.swift
- **Live status, home and projects:** ios/Ruri/RuriModel.swift, ios/Ruri/Views/HomeView.swift, ios/Ruri/Views/ProjectView.swift, ios/Ruri/Views/Rows.swift
- **Working indicator: the dragon head on rows and in replies:** ios/Ruri/Views/DragonHead.swift, ios/Ruri/Views/Rows.swift, ios/Ruri/Views/WorkingSpinner.swift
- **Usage limits card, account menus and a chat's model menu:** ios/Ruri/Views/AccountMenu.swift, ios/Ruri/Views/ModelMenu.swift, ios/Ruri/Model/Status.swift, ios/Ruri/RuriModel.swift
- **Sidebar layout: nested folders, stars, reordering and folds:** ios/Ruri/Views/SidebarList.swift, ios/Ruri/Model/Status.swift, ios/Ruri/Views/Rows.swift, ios/Ruri/Views/HomeView.swift
- **A chat's conversation, history paging and live stream:** ios/Ruri/ChatSession.swift, ios/Ruri/Views/ChatView.swift, ios/Ruri/Connection/MacClient.swift, ios/Ruri/Model/Chat.swift
- **Pictures in replies and attachments, GIFs, and the viewer a tap opens:** ios/Ruri/Views/AttachmentViews.swift, ios/Ruri/Views/PictureViewer.swift, ios/Ruri/ChatSession.swift, ios/RuriUITests/PictureTests.swift
- **Question cards asked by a chat, with their Back button:** ios/Ruri/Views/AskCards.swift, ios/Ruri/Views/Theme.swift
- **Markdown in replies, including tables:** ios/Ruri/Views/Markdown.swift, ios/RuriUITests/TableTests.swift, ios/Ruri/Views/MadeScreens.swift, ios/demo/mac/DevMac.swift
- **Screens from the computer menu, driven by touch:** ios/Ruri/Views/ScreenView.swift, ios/Ruri/Model/Screens.swift, ios/Ruri/Views/HomeView.swift

## How it works

- **Pairing a computer:** a ruri://pair link is opened, scanned or pasted — first launch, or Pair Another Computer… (PairSheet) → PairingLink parses it and refuses an expired one → MacClient connects pinned to the fingerprint and trades the ticket for this phone's key, kept in Keychain by device id → PairedMacs adds it (same fingerprint replaces the old entry) and RuriModel shows it
- **Live status to screen:** RuriModel opens the status stream while in front → each StatusReport replaces the picture, sidebar, limits and heard time → a chat whose turn ended but whose scripts or agents still run shows as working, with 'A script running in the background' → a dropped line reopens at once after a live one, then after longer waits; unreachable, the last picture shows with its age → HomeView renders Working now, Limits, Needs you, then SidebarList: zzz idle, dragon head working, blue dot needs-you, red mark stopped
- **Showing a picture in a reply:** the Mac pulls each picture a reply draws, or a tool opens, and sends it with that reply → ChatSession keeps it as an attachment on the reply; a tool's picture goes with the next text the session says, or shows alone if nothing follows → MacClient fetches the picture from the Mac and AttachmentViews decodes and caches it → ChatView places it under the reply's text; GIFs animate frame by frame → a tap opens it full size
- **Watching a background script:** ChatSession gets the Mac's running list for the open chat → RunningViews shows a pill row per script or agent above the prompt box: what it is for, its newest line, and 'printing' or 'quiet' with time → a tap opens its page: the status under the title, then the command and output with times, or an agent's own conversation → the open page refreshes every two seconds while it runs

## Key files

- ios/Ruri/Connection/MacClient.swift — the one door to the Mac's sharing port, pinned and key-bearing
- ios/Ruri/RuriModel.swift — the app's picture of the Mac: link state, status report, pairing
- ios/Ruri/Views/SidebarList.swift — the phone's sidebar list with nested folders, stars, handle drags and folds
- ios/Ruri/Model/Status.swift — the shown-layout filter that turns the Mac's sidebar into the phone's list
- ios/Ruri/ChatSession.swift — one chat's live conversation, history pages, outgoing prompts, draft, attachments and reply pictures
- ios/Ruri/Views/ChatView.swift — the conversation screen with queue, field, earlier-messages button, reply pictures and the chat's account menu
- ios/Ruri/Views/AttachmentViews.swift — picture and attachment views, animated GIF decoding and caching, and the full-size view
- ios/Ruri/Views/RunningViews.swift — the running pill rows above the prompt box and a script's or agent's page
- ios/Ruri/Views/DragonHead.swift — the chomping dragon head drawn for working rows and replies being written

## Rules and traps

- The phone must only read and send what its key allows; a readOnly key shows status only and cannot send chats
- Every connection, a screen's WKWebView too, stays pinned to the Mac's certificate fingerprint
- Live lines are closed in the background (iOS ends those sockets anyway) and reopen in front; only the shown computer's line is open, and answers from one switched away from are dropped
- The Mac owns conversation state, sidebar order, accounts, the prompt box's attachments and the running list; the phone shows what the Mac sent and must not invent turn or script state
- A phone attachment is held by the Mac's prompt box; the phone's strip mirrors it and a removal is sent to the Mac, never kept only on the phone
- A prompt sent from the phone carries the attached pictures without the region boxes drawn on them at the desktop
- Sidebar moves start only from the ≡ handle, so scrolling or tapping never reorders rows
- Table rows must grow with their wrapped cell text; a fixed row height makes a wrapped cell run into the row below (TableTests guards this)

## What it talks to

- Mac sharing port — MacClient talks HTTP and the live status stream over a line pinned to the Mac's certificate; pictures from the Mac are fetched through it, and only those a session actually showed
- Wire contract — the Mac's status, sidebar, usage, running list, chat messages and reply pictures are read as its own types, typed in shared/protocol.ts; the phone must match them
- Mac sidebar — folds and moves are sent to the Mac's own sidebar handlers, and the sidebar returns in the status report, nested folders included
- Mac usage gauges — the limits shown on the Limits card are the Mac's own numbers, carried in the status report
- Mac accounts — a project's account goes to POST /project/account and a chat's own account to POST /chat/account; the Mac decides which account runs
- Chat runs and queue — the Mac runs the turns, queues prompts, answers send-now and Stop, reports background scripts and agents as running, and takes a card's answer through its own card handlers
