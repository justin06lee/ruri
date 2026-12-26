# Changelog

Release notes, taken from the annotated `vX.Y.Z` tags (`git tag -n99`). Versions whose tag carries no notes list the subjects of what landed in them instead.

## Unreleased

- iPhone: hold a project or a folder in the list for its menu. A project can be renamed, starred, hidden, put in a new folder, or removed (asked first; files are never touched); a folder can be renamed, given a folder inside, or removed, what was in it staying. Hidden projects wait under the list, a tap from being back. Everything happens on the Mac too. Needs this version of ruri on the Mac.
- fix(ios): scrolling up a long chat on the iPhone no longer sticks, jumps or closes the app. Every message ever loaded stayed drawn, and a reply's pictures were all fetched and opened at full size at once, until iOS killed the app; and a page of older messages arriving mid-fling threw you to its top, where nothing more would load. The app now keeps only the messages near the screen drawn, holds what you are reading in place while anything around it changes, and fetches older messages well before you reach them. Pictures are opened at the size they show. A reply with more than 8 pictures shows its last 6, and a run of more than 40 steps its last 30, with the rest a tap at a time.
- fix(chat): scrolling up a very long chat no longer jumps, sticks or takes ruri down. The server ran out of memory when a chat showing thousands of pictures was opened: it copied them all at once, and each copy past the cap read the whole pictures folder over again (a folder of anyone else's in there stopped the trimming for good, so it only grew). Pictures are now copied a few at a time, room is made in one pass, and the copies are held to 2 GB of disk rather than 2,000 files. A chat bigger than 8 MB no longer has its window cut off, and reconnected, over and over as it opens. A run of more than 40 tool calls shows its last 10 under a line that opens the ones before, so a turn of fifteen thousand steps is no longer a million elements on the page. And older turns arriving at the very top leave what you are reading where it was, and go on arriving.
- iPhone chats stream inline Foresight suggestions from a paired Wails Mac. Accept one word or the whole suggestion by touch or keyboard.

- Upgraded Liquid Glass material and caveira-inspired components in ruri's own vibe: luminous multi-layer Liquid Glass (directional specular sheen, frosted saturation blur, lit top bevel, atmospheric lift) across Light, Dark, and Ember themes on every floating surface (sidebars, composer, queued cards, menus, switcher, dialogs, Settings trays/panes with recessed wells and non-wrapping labels). Bare icon-only buttons inside the composer and headers. Added a floating Liquid Glass sidebar fold toggle (`⌘\` / `Ctrl+\`), a glass-circle Copy reply button under finished turns, a turn-wide multi-file switcher and drag-past-limit snap-to-fill on the right code sidebar (with container-aware dragon sizing so they never collide), and a compact 3-line Liquid Glass prompt rail tooltip that strips `<ruri:…>` and harness wrapper tags across every prompt preview, tooltip, and title (`shared/promptText.ts`).

- Provider-agnostic usage, accounts, and mobile parity across all harnesses: Antigravity (`agy usage --json` and `agy login --status`) is now a first-class usage and account source alongside Claude and Codex, with both its Gemini and Claude/GPT quota pools surfaced on desktop dragon gauges (matched to the active model), Statistics, Settings → Accounts, `ruri tui`, agent `list_accounts`/`set_chat_model`, and the iPhone app's Limits card. Non-account harnesses that report limits also appear automatically on the phone's Limits card. Removed hardcoded Claude/Codex-only gates across the iOS `AccountMenu`, `server/status.ts`, `server/handlers/talk.ts` (`overHttp` now respects session MCP), `server/blocked.ts` (multi-provider connectivity probe and `RESOURCE_EXHAUSTED` quota detection), `server/commands.ts` (multi-root custom commands), `server/integrations.ts` (Antigravity plugin toggle), and `desktop/sshSetup.ts` (`agy` detection). Needs this build on the Mac and on the phone.

- caveira's styling in ruri, not its look: what floats is glass, as caveira's desktop app wears the system's. The sidebar and Settings' column are panes of glass; in Settings every row is a pane of its own, several floating together on a glass tray, and a switch's track caves into its row as a well (glass goes two layers deep and no further). The pencil under a prompt and a code block's copy are glass circles; the top bar's buttons are glass capsules. ruri keeps its own typeface, band art and dragons. The colours are caveira's palette (warm off-white, near-black) with the ink as the accent where Apple blue was.
- The prompt rail: short marks at the chat's left edge, one per prompt, the one being read a little longer. They swell toward the pointer, the one under it shows what was asked in a glass card, and a click goes there.
- The code sidebar: a finished turn that changed files closes with a card, "Changed 2 files +7 −3", a row per file. A row opens the file in a sidebar on the window's right — the left sidebar's twin, a rounded pane of glass the window's height — showing every patch the turn made to it. Esc or × closes it, its left edge drags it wider, and in a window under 1500px it lies over the chat instead of squeezing it.
- fix(screen): another computer's screen opened from a window onto this one no longer stays black (or white) the second time. The screen's script was kept by the window and checked again next time; the computer's "not modified" answer reached the framed page without a type, and the script was refused. The window now always asks for it in full, and a screen's computer no longer lets it be kept.
- fix(screen): another computer's screen that doesn't load says why in its sheet instead of showing a blank white frame: the computer refused this one's key (with what to do), the network's error, or that it hasn't loaded after 20 seconds. The frame stays black while it loads in a dark window, and a screen's page gives the screen its address before connecting, so its first connection no longer goes to the wrong place and retries.
- fix(linux): opening ruri on the screen of a Linux computer that serves your other devices (`ruri --serve`, the user service) no longer crashes it and takes the computer offline. The service hands over to the ruri on the screen without its `--ozone-platform=headless` (a ruri given a screen but told to draw nowhere crashed at its first window), steps aside with an exit code systemd restarts it on, and waits, a sleeping process, for that ruri to go: closed, crashed or logged out, the service serves again by itself within seconds.
- fix(devices): switching the window to another computer no longer shuts this computer's ruri down. Its chats go on working, the phone and other devices still reach it, and switching back shows it at once; before, every chat on it was stopped the moment you picked another computer, and opening ruri while it was set to another computer never started this one's at all. The page shown while the other computer is found now says this computer's chats keep running. On Linux, closing the window while it's onto another computer keeps ruri up when it's sharing itself with other devices, as it already did otherwise.
- A Linux computer on Wayland (KDE Plasma, GNOME, wlroots desktops) shows its screen in the computers menu and on the phone, live and driven like an X11 one, where it used to say "Wayland, can't capture". It goes through the desktop's own screen-sharing portal (xdg-desktop-portal's RemoteDesktop with a ScreenCast in it), so the first time, the person at that screen is asked in the desktop's own dialog whether to share it and allow remote control; the answer is remembered (the portal's restore token, in ruri's desk folder) and not asked again until they revoke it. While the question is up, the window says so — "Waiting for someone at tenet's screen to allow sharing it" — and goes live once it's answered. The picture is the portal's PipeWire stream, read with GStreamer, which needs its PipeWire plugin: `make` installs it with the rest of what ruri uses on Linux (`gst-plugin-pipewire` on Arch, `gstreamer1.0-pipewire` on Debian and Ubuntu, `pipewire-gstreamer` on Fedora), and a computer without it says which package to install. X11 screens work as before.
- Any account can be removed in Settings → Accounts except each harness's default (Work for Claude, Codex for Codex), the built-in Personal included. Removing one takes it off the list everywhere; its folder and sign-in stay on disk, and the projects and chats on it go back to the default. A built-in taken off comes back by adding an account under its name. And a turn that stops because its account isn't signed in now says which account and what to do ("This chat's account, Brother, isn't signed in. Sign in to it in Settings → Accounts, or put this chat on another account.") instead of the harness's bare "Not logged in · Please run /login".
## v0.78.0 — 2026-12-07

- fix(linux): `make` on Arch (and Fedora) installs what terminals and the bridge use with `pacman` (or `dnf`), by those systems' own package names (`xorg-xprop`, `imagemagick`, `python-gobject`), where it only knew `apt-get`; still with `sudo` only when something is missing. The AppArmor step is skipped where AppArmor is not running. The bridge's install hints name each distribution's package, not `apt`'s alone.
- fix(linux): `ruri --serve` set up over SSH as a user service no longer opens on a desktop's Wayland or X11 session. A KDE or GNOME login hands `DISPLAY` and `WAYLAND_DISPLAY` to the user's systemd, and the service started while someone was logged in took them, so it ran on that screen and went down at logout; the unit now unsets them (`UnsetEnvironment=`), and a unit an older ruri wrote is brought up to date the next time the computer is set up.

- A chat with many ports open no longer has its **localhost** capsules run over its name in the top bar. They sit in a strip of their own that takes the room left beside the name and the buttons, and scrolls sideways (a mouse wheel too) when there are more than fit, as tabs do.
- A screen on the iPhone looks like the app, not a web page, and moves more smoothly. The web bar over the picture is gone: the keyboard and close are glass circles in the corners, the screen's name sits between them with how it is coming ("Live · 24 fps", "Connecting…"), and one glass capsule at the foot takes the screen over and, tinted, hands it back. What the screen has to say shows a moment over the picture. A Mac's own screen is now watched through a ScreenCaptureKit stream while someone is looking (stopped three seconds after), so a frame takes about 8ms rather than 60: up to 30 frames a second where it used to top out near a dozen, in the window as well as on the phone. The phone also asks its Mac for its screens again as the Mac's news comes in: one asked while its ruri was updating never showed Screens until the app was reopened. Needs this build on the Mac and on the phone.
- Your computers' screens on the iPhone. The computer's name on the phone's home opens its menu as before, and under the computers there is now **Screens**: that computer's own screen, and every desk an agent has running on it ("lighthouse on tenet"). One picked opens full screen, live, over the same line pinned to the Mac's certificate that everything else on the phone uses. A tap clicks, a finger moved drags, two fingers pinch to zoom in (and move about while zoomed), two fingers moved scroll the screen, and the keyboard button at the top brings up the phone's keyboard, whose keys go to the screen. Using it takes it over, as in the window: an agent on that desk waits until you **Hand back** from the bar over the picture. **Done** closes it. A phone's key now reaches the screens (`GET /desk/screens`, `/desk/view` and its stream) as well as the status and chats; a phone paired for the status only still doesn't. Needs this build on the Mac and on the phone.
- A table in a reply on the iPhone no longer draws a wrapped cell over the row below it. A column whose words wrapped (a long description beside a port number, say) was measured at one width and drawn at another, so its second line ran into the next row. Each row is now as tall as its tallest cell at the width it is drawn at. Needs a new phone build.

- Agents test in desks of their own, not on your screen. A chat that needs a computer to run and look at what it built asks for a **desk**: a Linux machine with a browser, booted in about 25 seconds on a computer you choose, and gone when the agent is done (or after ten idle minutes). Your own screen is never theirs; the bridge is what's left for when no desk host is there. Desks run on any Linux x86_64 computer with KVM on your tailnet — Settings → Devices → **Desk hosts** lists them with how each is doing, "Could host desks" makes one more over SSH (hollow copied there and started as your account's own service, QEMU installed if it's missing, its desk image built), and **Desks start on** picks one or leaves it to the one with most free memory — and on this Mac itself: **Desks on <this Mac>** runs them under Apple's Virtualization framework, started only when an agent asks for a desk here and stopped five minutes after the last one, so nothing runs while nobody needs it. The first time builds this Mac's desk image, a few minutes. Every paired computer's screen and every desk an agent has running are in the computers menu at the foot of the sidebar, to watch or take over. Also fixed: chats were never actually offered desk tools, because ruri read bangboo's host list in the wrong shape.
- A picture a reply showed by its path no longer turns into a broken image when the file goes. Agents put their screenshots and GIFs in scratch folders under `/tmp` and clear them after (or macOS does), and the reply kept pointing there. ruri now keeps a copy of every picture a reply or a tool shows, the moment it is shown and again when it changes, and serves the copy once the file is gone (`~/.config/ruri/pictures`, the 2,000 looked at most lately). Pictures whose files went before this build stay broken: there was nothing to copy.
- Your computers, a click apart. The name at the foot of the sidebar ("you on charizard") opens a menu of every computer this one is paired with, a green dot on each that answers; a click and the window is onto it. Onto another computer, the same menu has **<name>'s screen**: that computer's whole screen, live, in a glass sheet over the window, with its mouse and keyboard yours to drive. The screen is bangboo and hollow, built into ruri as a helper (`ruri-desk`) that ships inside the app, so a computer with ruri needs nothing else installed; it starts when a screen is first opened and stops ten minutes after the last one closes. A dev server a chat started shows as a **localhost:5173 ↗** capsule in its chat's top bar; with the window onto another computer, a click carries that port to this one's own localhost (the same number when it is free) through the other computer's sharing door, pinned to its certificate, and opens it in your browser. A project moves to another computer from its right-click → **Move to**: its code (uncommitted changes and ignored files like `.env` too; `node_modules`, `.venv` and the like stay behind), its chats, memory, library and the pictures they show go across and open there under the same names, its folder here goes to the Trash, and the window follows it. Each chat's next prompt there starts a fresh session briefed on the conversation. Both computers need this build; the menu and moving are the desktop app's.
- The design sheet, in ruri. A project's "…" menu → **Design sheet** draws mycelium's sheet of its components on a page of the window's own: tokens, then atoms, molecules, organisms, templates, pages and unsorted, each a section you can jump to, and what the code holds that isn't on the sheet yet at the bottom. Each item is its component live, from the code as it is now, with a verdict — **Looks right**, **Change it**, **Discuss** — and a box to type a note in (Enter sends, Shift+Enter starts a line, a picture pasted or dropped goes with it); the thread under it is what you and the agents said. One that changed since you approved it shows **Approved** and **Now** side by side, both live, with **Keep new** and **Keep old** (old puts its own files back). Everything goes to the project's playground, into the review file gusteau keeps, so `gusteau review` hands it to the agent. Needs Live components on for the project, and mycelium's `myc`.
- An agent can move a chat that hit a usage limit instead of handing it to you. Two new tools for every chat: `list_accounts` shows each account signed in, how full its 5-hour, weekly and one-model windows are and when each resets, and the models you offer; `set_chat_model` puts a chat — one it may message, or itself — on another model, effort or account, from that chat's next turn. It follows messaging's rule: your talk settings say whom an agent may switch, and outside bypass mode you allow each switch on a card. Only models ruri lists and accounts you've already signed in; the switched chat shows a line saying who moved it. A message whose turn stopped on a usage limit now comes back to the sender saying which model and account hit it, when it lifts, which accounts have room, and how to switch and resend. `list_agents` also shows which account each chat runs on, and when that account's limit is spent. Other harnesses get the same over HTTP (`accounts`, `switch`). Picking another account for a chat, from the chip or the phone too, now starts its next turn on that account: the chat's idle process used to keep running on the old one until it closed.
- A picture opened on the iPhone is put away by dragging it down. A tapped picture used to open in Quick Look, where a drag down only slid it about on its black ground; closing it took the × in the corner. Pictures now open in a viewer of the app's own: the picture whole on black, pinched or double-tapped larger (and moved about while it is), a GIF still moving, with share and close in the corners (a tap hides them). Drag it down and it follows the finger while the conversation shows through behind; let go far enough or fast enough and it closes, less and it settles back. The same from **Open** on a picture held over the prompt field. A video or a file still opens in Quick Look. Needs a new phone build.
- A tap on a picture in an iPhone chat opens it again. Since pictures were drawn by a UIKit view (so that GIFs move), that view took every touch over it and handed none on, so a tap on a picture in a reply or a prompt did nothing; holding one over the field had the same trouble. It now leaves the touches to what holds it. A UI test taps each kind — a prompt's picture, a reply's, a GIF — on a made-up chat, with no Mac to pair with (`RuriUITests/PictureTests`). Needs a new phone build.
- Home on the iPhone. A **Home** row at the top of the phone's home screen opens Home's chat — the agent that opens projects, makes new ones and starts them off — as any chat opens there: read it, send to it, queue, stop. The Mac's chat endpoints take Home's id (`home`) as a chat of no project. Needs this build on the Mac and on the phone.
- A picture a session showed now draws on the iPhone, rather than a blank square. The phone asked the Mac for it at the wrong address — the `?` before its query went as `%3F`, so the Mac looked for a file of that whole name — and now asks at the right one. A picture also stands at its own shape (a wide GIF wide), and keeps its kind on its name, so a tap opens it in Quick Look as what it is.
- Every account's limits read again, on the phone and in the window. ruri reads an account's limits with its Claude sign-in, which runs out every 8 hours and was only renewed when Claude Code itself ran on that account — so an account not in use (an added Personal, say) never had a reading, and the rest went stale. ruri now renews an expired sign-in itself, the way Claude Code does, and keeps the new one where Claude Code reads it.
- The dragon's head on the iPhone faces the other way, and is drawn in the softer grey the window's heads are, rather than the full ink.
- A folder's agent is no longer told every time a project in its folder finishes or gets stuck: each notice was a turn it ran. It hears of them only once you ask, from the folder's right-click → **Tell its agent when a project finishes** (and **Stop telling…** to undo). Agents made before this start with it off.
- Pictures a session shows reach the iPhone. A reply that drew a picture (markdown `![…](…)`, a file on the Mac or one on the web) or a tool that opened one (what the window draws among the steps) showed nothing on the phone: its reader draws no pictures, and the steps were folded to one line. Now the Mac takes each picture out of the reply's words and hands it to the phone beside them, under the reply — one a tool opened goes with the next thing said, or on its own — and a GIF moves. A tap opens it whole. The phone may fetch from the Mac's `/readfile`, which serves only pictures a reply or a tool showed; a picture on the web it fetches from the web. Needs this build on the Mac and on the phone.
- A folder's agent. Every sidebar folder can have a chat of its own that minds every project in it, the folders inside it too: the speech mark on a folder's row (or its right-click → **Open its agent**) opens it, made the first time, so a folder that never asks for one costs nothing. It is not any project's chat and doesn't work in their code — it runs in a scratch folder of ruri's (`~/.config/ruri/folders/<id>`). It can list its projects with what each is doing, message any of them (landing in that project's own chat, as any message does), and read what one has said lately without disturbing it (`read_project`); it reaches no project outside its folder, and nothing else reaches it. When a project in the folder finishes or gets stuck (the same moments project hooks fire), ruri tells its agent in its chat — "ruri, about atlas" — behind whatever it is doing; right-click → **Stop telling its agent when a project finishes** turns that off. The folder's row lights while its agent's chat is open, its head chomps while the agent works, the agent goes by the folder's name, and removing a folder that has one asks first and closes its chat with it. Desktop only for now: the phone doesn't list a folder's agent.
- Folders in folders. A sidebar folder can hold folders as well as projects, to any depth: drag a folder onto another's name to put it inside (everything in it goes too; a folder never goes into one of its own), or right-click a folder → **New folder inside**. Each level stands a step further in; a folder's count and its dragon take in everything inside it; removing one leaves what it held where it stood, inside the folder it was in. A layout from before reads as it always did. The terminal window draws the nesting, and so does the iPhone (where a folder dragged onto a folder's name now goes in) — the phone needs a new build; an older phone build shows a nested folder's projects at the end of the list.
- On the iPhone, a question card's **Back** (to the question before) and a card's **Deny** are a plain grey capsule rather than glass of their own on the card's glass, which could take the finger before the button did. Needs a new phone build.
- midna the assistant is no longer mistaken for the project called midna. A chat that midna prompted would answer it with `message_agent` to "midna", which is the sidebar chat where midna's code is written: the answer landed there, in front of an agent that knew nothing of the prompt, and midna never heard it. Now a prompt midna sends (its id starts `midna-`) tells the model, in its own copy only, who sent it and how it is answered: by ending the turn, whose last message midna reads. The same is said again when ruri carries such a turn on after a compaction. And a message from a chat midna prompted to a project named midna, by `message_agent`, `ask_project` or its handle, is held back the first time with that explanation, and goes if sent again in the same turn (a real question about midna's code); `list_agents` marks the project as not the assistant. A chat the user prompted messages the midna project as before.
- The window wears the iPhone app's glass. What floats is glass, lit along its top edge and resting on a soft shadow: the sidebar is a rounded panel standing a little off the window's edge with the peek band across its top, the top bar's buttons are glass circles the conversation passes under, the Home strip (Chat, Statistics) and the jump pill are glass capsules, and a prompt waiting its turn is a glass card. What is pressed is a capsule or a circle: push buttons (Allow, Deny, Start, a dialog's), segmented controls, and the prompt box's pickers and tools, which now show their shape before the pointer finds them. Every corner is a step rounder (menus, cards, code blocks, fields, Settings' groups). The dragons, the band, the typeface, the three themes and where everything sits are as they were; a card in a conversation is still a shade off the page with no line round it. Two things put right on the way: a menu opened from the prompt box is all but solid (the conversation used to show through it sharp, under every row), and a card on the Projects page shows its project's name again (the state beside it had taken the whole row).
- The whole conversation on the iPhone. A chat on the phone went back only as far as the Mac's frames carry: the newest 150 things said since the chat last compacted, so a long chat, or any chat just after a compaction, showed a fraction of what the window scrolls back through — or nothing at all. Now the rest is paged in as you scroll up (or on **Earlier messages** at the top), eighty things at a time, back past every compaction to the first thing said, with what you are reading held in place while it lands; a chat that has said nothing since it compacted opens on what it said before. Needs this build on the Mac and on the phone.
- The dragon's head on the iPhone. What is at work — a chat on home, a turn running, a reply being written — is marked by the head ruri's window chomps, jaws open and shut twice a second in the theme's ink, where the system's spinner stood.
- Back from a script's or an agent's page (or the team, the library), the desktop chat is where it was: at the last thing said for a view that was following it, and where you had read back to otherwise. It used to come back scrolled to its very top and stay there until something new was said.
- The iPhone's running rows are pills, their ends fully round, and a script's page says how it stands under its name ("quiet 1m 29s") rather than in a bar button too small for the words; a short page sits at the top of the sheet, a long one still opens at its end.
- Tables draw on the iPhone. A markdown table in a reply used to show as its raw lines of bars and dashes; the phone's reader knew headings, lists, code, quotes and rules, and nothing of tables. Now one is a grid: its header in bold on a shaded row, each column set left, centre or right as its row of dashes says, cells wrapping past a width, and a table wider than the screen scrolling sideways rather than squeezing. A header still waiting for its dashes (a reply being written) reads as words until they arrive.
- The iPhone shows what a chat has running. A chat whose turn has ended but which left a script going, or has an agent still at work, used to read as at rest on the phone (zzz on home, nothing in the chat). Now home counts it as working ("A script running in the background"), the chat's title says so, and over the prompt field stands a row for each script and agent: what it is for, the newest line it printed, and whether it is printing or how long it has been quiet. A tap opens it — a script's command and its output in the stretches it arrived in, or an agent's own side of the conversation — kept up to date while it runs. Needs this build on the Mac and on the phone.
- The iPhone's prompt box no longer says "Hold to send now" beside the send button while a turn runs; holding the button still cuts in.
- The prompt box's attachments are the same on every device. A picture or file clipped to a prompt on the iPhone is in the desktop's box a moment later, and one clipped on at the desktop (or in another window) is in the phone's; taken off anywhere, it leaves them all, and a prompt sent from either goes with all of them and empties the box everywhere. Until now only the words travelled: a prompt written on the Mac with `[image #1]` in it and sent from the phone went without the picture. On the iPhone, hold an attachment over the field and it shows itself large, with **Open** (Quick Look: zoom, play, share) and **Remove**; the × on its corner takes it off as before. Needs this build on the Mac and on the phone; either one alone behaves as it did. Boxes drawn on a picture at the desktop are not sent when the prompt goes from the phone.
- The prompt box of a chat with nothing in it yet is as wide as it is in a conversation: up to 736px between the dragons, where it was 456px. It no longer changes width at the first prompt, and its pickers have room to stand unfolded.
- HEIC pictures draw. An iPhone photo (`.heic`, `.heif`) dropped, pasted or picked into the prompt box used to sit there as a file tile, went to the model as a path it could not open as a picture, and showed as a broken frame in the chat: the window (Chromium) has no decoder for the format. Now the computer ruri runs on makes a JPEG of one the moment it is attached (`sips` on a Mac, `heif-convert` or ImageMagick elsewhere, nothing over 4096px a side), so it has its thumbnail, takes regions, and the model sees it as a picture. The same holds for a picture given to the peek band, the sketch pad or a component's entry, and for one an older client sends as it is. A HEIC already in a chat, one a tool read and one a reply names by its path are served to the window as their JPEG too (made once, kept under `heic/` in ruri's config folder). Where nothing can convert it, it goes as a file, as before.
- `/clear` starts a chat over with nothing carried along. Type it in the prompt box (it is in the `/` menu) and the next prompt lands in a fresh session that knows nothing of the conversation: no brief, no resumed session, the context gauge at zero. It used to go to the harness, whose own `/clear` emptied its session only for ruri to hand the conversation back as a brief. The chat shows a **cleared** mark; what was said before it is not deleted — it folds away above the mark as history and `ruri recall` still finds it — but no later brief reaches back past it, not after a `/compact`, a switch of model or a lost session. `/clear now do this` clears and then sends the rest. It counts only at the head of a line, so a path or a route called `/clear` in a sentence clears nothing. The same on the phone, in `ruri tui` and on Home.
- ruri in a terminal: `ruri tui`. The desktop window drawn in character cells, onto the ruri already running — the sidebar in your order and folders with each chat's mark, the open chat streaming with its markdown, tool steps and patches, the prompt box with the model, account, effort and permission pickers, the queue (Enter on a prompt sends it now), permission and question cards answered from the keys, the context and account gauges, and Ctrl+K to go to a project. Drafts are the ones the desktop and the phone hold. It is a client like they are: it reads the token from ruri's config folder, runs no turn itself, and can be closed at any time. Start it with `~/.config/ruri/bin/ruri tui` (the app ships it; alias it or put the folder on your PATH), or `bun run tui` in a checkout; `?` lists the keys. Not in it yet: Settings, account sign-in, the library, the agents page, Statistics, rewind, attachments, the shell pane.
- A star or a default follows a model to the id it is listed under now. Claude's CLI lists a model under a versioned id one day (`claude-fable-5-2`) and under its alias the next (`fable`, named Fable 5.2). A star, the default, the small-tasks or the memory model left on the old id then stood on a model nothing offered: Settings → Models showed Fable 5.2 twice, one of them the default, and the iPhone's model menu had no Fable at all. Now each catalog that lands moves them to the same model's new id (same line, same version; `relisted` in `shared/modelLine.ts`). A chat's own pick is left alone.
- Local models. A model served by [Ollama](https://ollama.com) on this machine runs in a chat like any other: it is in Settings → Models with a **local** tag and Ollama's llama for a mark (search "local"), and a star puts it in the composer's picker. It runs on OpenCode's engine, so OpenCode has to be installed; it has no account, no limits and no cost, so the account chip and the reasoning level go away while a chat is on one. What makes it work is room: Ollama loads a model with a 4096-token window unless the model says otherwise, OpenCode's own instructions and tools are about 9,500 tokens, and a model handed the tail of that never saw its tools and answered that it had written a file it never touched. So a chat set to a local model is served by `<name>-ruri`, a copy of it with a 32,768-token window written in — made the first time a chat is set to it, sharing the model's files (no disk), remade when the model is newer, never listed as a model of its own (`RURI_OLLAMA_CTX` sets the size; a model that already sets one that large is used as it is). The context gauge reads against that window. A model Ollama says cannot call tools is left out, and a small local model is briefed in a few lines rather than ruri's whole briefing, which was thousands of tokens about things it has no room to do. `bun run local-test` runs a real turn on one. Fixed on the way: a session on a model with no reasoning level failed its first turn with "effort not found".
- The iPhone picks a chat's model. In the prompt box, beside the +, a button names the model the chat runs on and its reasoning level; it opens onto the models the Mac's own picker offers (the starred ones), grouped by who serves them — Claude, Codex, OpenCode, and the ones running on the Mac itself under "Ollama · on <the Mac's name>" — with the levels the chat's model takes under them. A pick is that chat's own, as in the Mac's composer, and a running turn finishes on what it started with. The account button in the bar now names the account of the harness the chat's model runs on (a Codex chat shows its Codex account) and goes away for a model with no account. `GET /status?ids=1` carries `models` and each chat's `model` and `effort`; `POST /chat/model {id, model?, effort?}` sets them, for phone keys only.
- Holding a queued prompt on the desktop looks the way it does on the iPhone: the card fills from its left edge over the hold, its words dimmed, and runs back out if you let go early. It replaces the thin accent line along the card's foot.
- Trusted agents. Settings → Trusted agents registers a project whose own chat decides in your place (midna, say); only that page can, no agent's tool does. Three things follow. A card that comes up in a turn the trusted agent started — a message of its to another chat — goes to it rather than to you: it is told in the call it is waiting in, or by a message in its chat, and answers with `answer_card`, **Always allow** included. Any chat can ask it for an approval or a decision with `ask_trusted` (`{"do": "trusted"}` over HTTP), which puts a question card up in the asking chat and brings the answer back. And a trusted chat has the run of ruri: `list_cards`, `answer_card` on any card but its own chat's, `read_chat`, `stop_chat`, and messages that skip the talk limits and the card that asks you first. You stay above it: a card asked of it shows in the window marked "asked of midna", yours to answer at any time; left for three minutes, or when the agent ends its turn without answering, it becomes yours and the phone is told then, not before; and each thing it answers is written into that chat's transcript. With no trusted agent open, `ask_trusted` asks you. Prompts are told apart by who sent them — yours, or an agent's message, marked by the server, never by what a prompt says — and work only agents prompted no longer pushes "finished" to the phone: the agent that asked hears how it ended. A trusted chat that holds ruri's tools (Claude) is never spoken for over `/talk/<id>`, where a chat's id is the only key. `bun run trusted-test` checks it with real turns.
- The default reasoning level is followed. Changing it used to stamp the old level on every project that had none of its own (and on Home), so a default of high left every existing project at xhigh, and each new chat in one started there. Now a chat nobody picked a level for runs at the default and follows it when it changes, a running session included; a level picked in the composer stands. Projects an earlier version stamped at xhigh go back to following the default.
- The iPhone answers the cards a chat waits at. Over the prompt field: leave to use a tool, with what it would run and **Deny** / **Allow**; leave to message another chat, with **Don't Send** / **Send It**; or a question, one at a time, with its options, **Other** for your own words, and **Send**. Until now a chat waiting on a card could only be stopped or cut into from the phone. Allow is for that once ("always allow" stays on the Mac), and a question asking for a secret or a page to open waits for the Mac. `POST /chat/answer` goes through the window's own card handlers; the Mac needs this update for the cards to show.
- A project's component library travels with its repo. The library is kept per install, and `.ruri/components.md` used to be written from it alone, so a clone, a second machine or an install that had lost its library cut the committed file down to whatever was named there (ruri's own went from 67 entries to a handful) and couldn't find the rest. Now the file is read back first: entries it lists and the install lacks are taken in, without pictures; one reworded in the file and untouched here takes the file's words; one changed or removed here stands. Nothing is ever dropped for being absent from the file.
- `make build` notarizes again on a Mac with no `notary` keychain profile: `scripts/notarize.sh` signs in to Apple with that profile when the keychain has it, and otherwise with the App Store Connect API key the iPhone app's TestFlight upload already uses. With neither it says what is missing instead of failing inside notarytool.
- The iPhone pairs with more than one computer. Tap the computer's name under "ruri" on home to switch to another, or **Pair Another Computer…**: other Macs, ruri on Linux, or a second ruri on the same Mac (told apart by its port). Your Mac → Computers lists them too, to switch or unpair each. One is shown at a time; switching shows its last picture at once, then goes live. Every computer paired gets the phone's notifications token and settings, each on its own so one asleep doesn't hold up the others; with more than one, each names itself under the notification's title, and tapping one switches to the computer that sent it. The Mac paired before moves into the list by itself. `demo/mac.sh test` runs the phone's unit tests without Xcode.
- The iPhone's home opens on **Working now**: every chat at work across your projects — a lead by its project's name, a teammate by its project and its own — each a tap from its conversation. They stay in their places in the list below too.
- Accounts, made general. Settings → Accounts lists every sign-in by harness with who it is, its plan, how full its windows are and how many projects run on it; **Sign in** opens a shell under the row running the harness's own login, which closes by itself once you're in; add one under any name, rename, sign out, remove. A project picks its account from the new **account chip** beside the model in its prompt box — its menu shows each account's 5-hour, weekly and premium bars, so the one with room is plain, and the chip turns red when its account is past 90% — or from its sidebar row's right-click; Home has its own. A chat can run on an account of its own over its project's: the chip picks for the chat it is in, marks the project's own, and offers "Make <account> the project's"; picking the project's is following it again. Chats on different accounts message each other as before — ruri's tools reach every chat in-process, whatever its account. `set_chat_account {chatId, provider, account?}` (no account: back on the project's); a chat carries `accounts` when it has its own. Settings → General's "Claude account" row is gone. On the iPhone a button at the right of a project's bar and its chats' names its account and switches it, each account listed with who it is and its fullest window, and the Limits card has a row per account, named once a harness has more than one; `/status?ids=1` carries `accounts` and each project's `accounts`, `usage` entries carry `account` and `provider`, and `POST /project/account {id, account}` and `POST /chat/account {id, provider, account?}` are open to a phone's key; on a chat's screen the button is that chat's own. Any number of accounts, Claude's or Codex's. Work (Claude Code's own config), Personal (`~/.claude-personal`) and Codex (Codex's own `CODEX_HOME`) are always there; every account you add gets a name you choose and a folder of its own beside them (`~/.claude-<id>`, `~/.codex-<id>`), listed in `~/.config/ruri/accounts.json`. A project picks one per harness (`accounts: {claude?, codex?}` on the project; the old `account` is still read as its Claude pick, and Home keeps its own in its settings), and every process ruri starts for it runs on that one — Claude with its `CLAUDE_CONFIG_DIR`, Codex with its `CODEX_HOME` — read at each start, so a running chat keeps its own. A chat resumed on another account has its transcript or rollout brought there first. An account you add shares your own instructions, settings, skills and commands with the default one (linked, never the sign-in). The usage gauges read every signed-in account: `usage.claude` and `usage.codex` are still the defaults', `usage["claude-personal"]` the personal one's, `usage["<provider>:<id>"]` any other's, and a chat's dragons show its own account. Over the socket: `set_account {projectId, account}` takes any account's id (the harness is the account's), `account_add {provider, name}`, `account_rename {id, name}`, `account_remove {id}` (its folder stays), `account_sign_in {id}`, `account_sign_out {id}` and `account_refresh`; the snapshot and `accounts` carry each one with who it is signed in as and its plan. `RURI_ACCOUNT_HOMES`, `RURI_CLAUDE_CLI` and `RURI_CODEX_CLI` are for tests.
- Settings → Passwords finds your ghostly vault on your tailnet. **On your tailnet** lists your devices on Tailscale, which are on, and which already run a vault — each is asked only for the description every Bitwarden-compatible server gives of itself, at 443 and 8443. **Use this vault** enrolls ruri there as `ruri@ghostly.local` (`ghostly init`), and a card under the row says the steps only you can do in the vault's web app one at a time — invite it, make its account (**Copy its password** puts ruri's on this machine's clipboard for 30 seconds, never on the page), confirm it by the fingerprint phrase the card shows, share a collection — with **Check again** after each. **Set up here** puts a vault on a device that has none: ghostly's own installer, run here or over SSH (your key, Tailscale SSH, or a password asked for once and never kept), serves it inside the tailnet; the card follows what it prints, then has you make your own account and **Close signups**, then **Use this vault**. **Install ghostly** does the agent's side on this machine. One job at a time, its card on every window. New socket messages `vault_look`, `vault_enroll`, `vault_setup`, `vault_signups_off`, `vault_install`, `vault_copy_password`, `vault_job_close`; `vault` carries `tailnet` and `job`. `RURI_TAILSCALE` names the tailscale command, `""` for none (tests and scripts set it).
- Tailscale is the only mesh ruri looks on. makima's peers are gone from Settings → Devices, which finds your other computers on your tailnet and the LAN; Tailscale is read once, in `server/tailnet.ts`, for Devices and the Passwords page alike, and this machine no longer lists itself there.

- The iPhone's controls are Liquid Glass on iOS 26: the prompt box, the attach and jump-to-latest buttons, the Mac button, the queue's cards and its Send, notices and the quiet buttons — lit by the finger as the system's are — and the bars over each screen are the system's own glass edge. What leads a screen stays solid: the send and stop button in ink, the primary button in blue. Before iOS 26 the same shapes are drawn in the theme's shades.
- A chat on the iPhone opens on its latest message. Its conversation arrives from the Mac a moment after the screen opens, and the screen used to take its place before then; now it waits for the first of it, unseen, and shows it from the end.
- The iPhone shows your usage limits: a Limits card at the top of home with a row per harness (Claude, Claude personal, Codex) and a thin gauge for each window — 5 hours, the week, the premium model's week — with how full it is and when it resets; a gauge past 90% turns red. The numbers are the Mac's own gauges. `/status` carries `usage`.
- The prompt box is the same on every device. What you type in a chat and don't send shows in that chat's box on the phone and in every other window, so you can carry on writing it there or send it from there; sending it anywhere empties it everywhere. Words from elsewhere never land on a box that was typed in during the last two seconds, and they arrive without taking the focus. Only the words travel: attachments stay on the device they were added on. Over the socket a window is told `composer_draft {projectId, text}` when another device changes a draft; a phone's chat frame carries `draft`, and `POST /chat/draft {id, text}` writes it.
- The iPhone's home follows your sidebar: its folders (which fold and open), its order and its stars, each project in a folder set in under it. Hold the handle on a row's right to drag it: drop it on a row to put it before that one, in that row's folder, on a folder's name to put it in, or below the last row for the end. Moves and folds go to the Mac and every window follows; the Mac's changes reach the phone within two seconds. The handle also offers Move Up and Move Down to VoiceOver. An idle chat or project shows a faint zzz. `GET /status?ids=1` carries `sidebar` and each project's `starred`; `POST /sidebar {do: "move" | "fold", …}` is open to a phone's key.
- The iPhone app, redone. It wears ruri's look now — its typeface (Space Grotesk), quiet cards a shade off the page, grey bubbles, tool calls as a chip of steps — in light, dark or ember (Your Mac → Appearance). The prompt field is UIKit's own text view, so pasting works again, and a picture or file on the clipboard pastes as an attachment. A sent prompt no longer makes the conversation vanish: it keeps to its end while you are there, stays put once you scroll up, and offers a button back down. Holding the send button cuts in on the running turn, as holding Enter does on the Mac; with nothing written it is a stop button. Prompts waiting in the queue stand over the field as cards: hold one to send it now, × takes it out, and a queue standing by since a stop has a Send. Home goes straight to a project's conversation when it has no team, and to the waiting chat from Needs you. New routes for a phone's key: `POST /chat/send` takes `now`, `POST /chat/queue {id, do: "now"|"remove"|"send", itemId?}` and `POST /chat/stop {id}`; a chat's frame marks a cutting-in prompt `now` and a standing-by queue `held`. The app needs iOS 18. `ios/demo/mac.sh` builds and runs it on the Mac as a Mac Catalyst window, without Xcode, on made-up data or paired with a scratch ruri.
- Chats message each other again, project to project. In One chat mode (the default) a project's chat can message any other project on your sidebar: `list_agents` shows each one and what it is doing, `message_agent` (by the project's name, in any script, or its handle) sends it a message and brings back its answer, and `ask_project` does the same by name or opens a folder as a project first. The message lands in that project's own chat, where you see it and the answer, in a dashed bubble saying whose it is — no hidden liaison is made, as `ask_project` used to. A chat at work is interrupted for it and sent back to its work after (`delivery: "queue"` waits instead); `reply` is `wait` (the default, which now holds for a project's chat as it says), `later` or `none`. Outside Bypass each message waits on a card in the sending chat. Claude chats get the tools; a project chat on any other harness is told the same over `POST /talk/<chat>`. Team mode is unchanged: another project is still reached through its liaison.
- A script left running says how it is doing. Its card in the chat shows the newest line it printed and, once it goes silent, how long it has been quiet ("printing", "quiet 3m 05s", "nothing printed yet"). Its page reads like a chat you can't write in: the command, then each stretch of output with the time it arrived, a line between them for every silence ("printed nothing for 22s"), and at the bottom whether it is printing now or for how long it hasn't. Every session is also told, in its brief, to make anything long-running report progress as it goes: a first and a last line, a line per item with counts, a heartbeat through silent steps, unbuffered, never quieted. Claude chats only (a background Bash); the times of the stretches are kept in memory, so after a relaunch an older script's output shows whole. A script's card carries `printedAt` beside `activity`.
- Passwords can live in a [ghostly](https://github.com/justin06lee/ghostly) vault (Settings → Passwords). On a machine where `ghostly` is installed and an agent is enrolled (`ghostly init --server https://your-vault --name ruri`), what you share with that agent in any Bitwarden app shows up in ruri by itself, a new secret you add is stored in the vault (on stdin, never a command line), Generate has the vault make the password, Forget moves one to the vault's trash, and Move to ghostly takes one out of ruri's own file. ruri reads each value into memory and never writes it to its disk; agents use them exactly as before (`{{name}}`, `$RURI_SECRET_NAME`, redaction). An item marked for master password re-prompt is listed as people only and never read. The vault is asked at launch, on Refresh, when the page opens and every 15 minutes; a secret you take back leaves ruri at the next of those. With no ghostly, or a vault that doesn't answer, secrets stay in `~/.config/ruri/secrets.json` as before, and the page says which. `RURI_GHOSTLY` names the command to run (`""` for none). Over the socket: `secret_save` gains `generate` and `collection`, plus `secret_move {id}` and `vault_refresh {full?}`; the server sends `vault {state}` and each secret carries `store: "ghostly"` when it is the vault's.
- The sidebar is yours to arrange. Drag a project to any place in the list, onto a folder to put it in, or a folder to carry everything in it. Folders: the button beside "Projects" makes one (so does a project's right-click → New folder, around that project); click folds or opens it, double-click renames, its X removes it and leaves its projects where it stood. A folded folder still shows how many of its projects are at work. The order is kept by the server (`sidebar` in `projects.json`), so every window agrees; a starred project keeps its star but no longer jumps to the top. Home's `open_project` files a project into the sidebar folder named in `folder`, making it if there is none. Over the socket: `sidebar_move {id, folderId?, beforeId?}`, `folder_add`, `folder_set`, `folder_remove`, answered with `sidebar`.
- A project's right-click is one menu: its drawing, the folder it is kept in, and live components for that project.
- Live components can be on or off per project, over the setting in Settings: the project's right-click → Live components → Default / On / Off, or Settings → General for the open project. `set_mycelium {projectId, mycelium: "on"|"off"|"default"}`; the project carries `mycelium` when it says for itself.
- The shell is a pane along the bottom of the chat instead of taking over the input box: Ctrl+` or the composer's menu opens it, its top edge drags to resize (the height is remembered), and the prompt stays usable above it. Quit a shell (`exit`, Ctrl+D) and its tab closes; the last one closing closes the pane and puts the caret back in the prompt.
- Hold a queued prompt to send it now: press and hold its card for as long as holding Enter takes to cut in, and it goes out in place of the running turn, the rest of the queue keeping its order behind it. With nothing running it goes at once. `queue_now {projectId, itemId}`.
- A default reasoning level, chosen like the default model: Settings → Models → Default reasoning. Chats nobody picked a level for run at it; a chat that picked its own keeps it. `set_default_effort {effort}`, answered with `default_effort`.
- No model is named in ruri's code any more. The default model and the small-tasks and memory stand-ins come from what each harness lists, the highest version of a line winning; with nothing crowned the default is the one the catalog marks as its own. A star or a role on a model passes to the newer model of the same line when one appears.
- Compaction is the agent's call. A chat gets a notice near 500k and again at four fifths of its window (800k of 1M), and decides each time whether a handoff note and a fresh session is worth it or the job is better finished as it is. ruri compacts a chat itself only at the top of its window (100k short of it on Claude; at four fifths on the other harnesses, as before), or near a soft limit if you set one (`RURI_COMPACT_SOFT_TOKENS`, off by default now).
- Home finds projects named in any script (공항, café): names are compared with one spelling per character, case and Latin accents aside. It opens a project it can already place by its path, and uses `find_project` only for one it can't.
- A project runs on one of two Claude accounts: Settings → General → Claude account, for the open project — Work (Claude Code's own config, as before) or Personal (`CLAUDE_CONFIG_DIR=~/.claude-personal`; `RURI_PERSONAL_CLAUDE_DIR` moves it). Every Claude process ruri starts for the project runs on it: its chats, teammates, liaison, your own agents from the agents page, and the small-model work done for it (titles, notes, prompt splits, sheets, memory) when that runs on a Claude model. Switching doesn't stop a running chat; its next start is on the new account, and a resumed session goes with it (ruri copies its transcript into that account's folder first). Over the socket: `{"type":"set_account","projectId","account":"work"|"personal"}` (a chat's id works too), answered with `projects`, where the project carries `account: "personal"` (no field means work). The usage gauges read both sign-ins: `usage.claude` is still the work account's, `usage["claude-personal"]` the personal one's, and a chat's dragons show the account its project spends from.
- midna's own hook is opt-in, chosen by midna: it hears a project go idle or blocked only for chats it watches (`set_chat_watch {chatId, watch}`, kept on the chat as `watched`, and a "midna is watching" note in the chat's header) or a prompt it sent with `notify: true` on `send`, and the event carries only those chats. Nothing watched, no event: your own chats finishing no longer wake midna. Hooks you set yourself hear everything, as before.
- Live components (Settings → General → Live components, off by default; needs [mycelium](https://github.com/justin06lee/mycelium)'s `myc` on the machine): the component library is tied to the code. An entry with a root (`ruri register … --root file#Symbol`, `ruri edit <slug> --root …`, or the "starts at" field on its page; ruri ties the obvious ones itself) gets its files traced from the code, follows renames and moves, and is marked when its root is gone. `ruri show <slug>` then gives exactly the component's code across files, and its page renders it from the code as it is now (Live | Picture), with the props `--example 'name={…}'` gives. The Components page counts what the code holds that nobody has named. It writes a `.mycelium/` folder into each project it is used in.
- iPhone: attach pictures and files to a prompt with the plus beside the field: Photo Library, Take Photo or Choose File (up to 20, about 100 MB). They sit as thumbnails above the field, each with its own X, and show in the bubble once sent; a tap opens one in Quick Look. Big pictures and HEIC go as a JPEG the model can read. The Mac needs this update too.
- `project.idle` and `project.blocked` events carry an optional `lastPrompt`: who wrote the project's latest prompt (`user`, `midna` or `agent`), the chat it went to, and its `clientId`.
- A long prompt holding several tasks goes out one task at a time, each its own turn, in your own words: while it is sorted it waits in the queue, then the tasks stand there to edit, move, combine or remove. A prompt that is one job stays whole, and so does any prompt if the small model is slow or wrong. Settings → General → Split prompts turns it off. midna's prompts are never split.
- `make self-update`: a chat inside ruri can update it. The new build is made and signed while ruri runs, then swapped in from outside it once no chat is at work; chats carry on after the relaunch. Log: `~/Library/Caches/ruri-update/update.log`.
- The Dock icon follows the theme: a dark and an ember version of ruri's three diamonds take over while the app is on those themes (by hand or by the clock). A quit ruri shows the light one.
- A phone paired to read the status only can be let send without pairing again: Settings → Devices → Paired devices → Allow to send. The iPhone says exactly that where it can't send, with Try Again, and hands its notification token over again when it next comes to the front.
- iPhone notifications: a project finished, or a chat needs you (a question, an approval, an error), each switchable in the app (Your Mac → Notifications). Tapping one opens the project. Quiet hours run from 21:30 until Fajr, worked out on the phone from a rough location (ISNA, 15°; 05:30 without one); in them a notification arrives silently, or they end with one summary. The Mac sends straight to Apple's push service with the team's key, read from `~/.local/share/ruri/apns`.
- The Mac app is signed with the Developer ID, with hardened runtime and a secure timestamp, then notarized and stapled on every `make build`. It opens on any Mac with no "Open Anyway". The first install of it asks for ruri's privacy grants once more, because the signer changed.
- iPhone: tap a chat to read its whole conversation, live, with tool calls folded into steps, and send it a prompt from the field at the bottom. While a turn runs, the prompt waits in the queue and says so; a failed send offers Try Again. A raised hand marks a chat waiting on you. A phone paired before this reads the status only until it is paired again. `make testflight` in ios/ uploads a build for team 65UN46K6FA.
- fix(hooks): a session that dies mid-turn (its CLI crashed, its stream broke) tells midna it is blocked on that error, not idle with its half-finished reply; and a chat stopped by the usage limit, or a lost connection, with prompts still queued no longer counts as at work for good — midna hears it is blocked, with when the limit resets.
- fix(hooks): an event midna hasn't taken yet is kept on disk and tried again every 15 minutes for up to six hours after the first four tries, and a relaunch (make update) goes on with it — before, it was dropped after about 13 minutes, or at once when ruri restarted mid-retry. midna drops a repeat it already has.
- feat(compaction): a soft limit you can set — with `RURI_COMPACT_SOFT_TOKENS` (or the `ruri-compact-soft-tokens` preference: `300000`, `300k`, `1M`) ruri compacts a chat at its turn's end once its context is within 5% of it, whatever its window. Whichever comes first wins: the soft limit or the top of the window. It is ruri's usual compaction, not a model's summary: the transcript says the chat is near the soft limit and handing off, the zigzag mark folds the history, every prompt stays word for word and every exchange on file, and a prompt waiting in the queue goes on into the fresh session. Unset (the default), there is none.
- Turning By the clock on or off no longer moves its label and switch; the dial opens beneath them.
- The peek band editor's menus open over everything instead of being cut off by their tray.
- The greeting is a one-line field, centred in its row; it grows only as you add lines.
- Devices is tidier: the settings sit in one tray, and paired devices and computers are fold-away lists of plain rows (name, a faint word, its action), with no trays or descriptions.
- One Update automatically switch replaces every "by itself" checkbox; the coding CLIs are a fold-away list led by their makers' marks, with no descriptions and Update only when one is behind.
- Integrations' sections fold away; each row is led by its harness's mark, a plugin's on/off is a switch, and only real controls look like buttons.
- Carrying a file over the glass input box no longer flickers.
- Design taste (gusteau) is on by default.
- The agents page's brief box is glass like the input box, and its Start button is the send button's ink.
- An attachment tag always has exactly one space either side, and the caret never stands inside the tag or its spaces: a click inside goes to the nearer edge (left of the left space when you click between the space and the tag), an arrow key steps straight through, and Delete on the front space or Backspace after the back one takes the whole thing. A pasted file leaves the caret just past its tag.
- Text on the sketchpad is set in Space Grotesk, the app's own font; the font picker is gone.
- The left column keeps the sidebar's width in Settings, and the peek band stays across its top on every page.
- A second double-click on the peek band animates the window back to its size, as the title bar does, instead of snapping.
- The By the clock switch in Settings → Appearance is a switch again, not a blue circle.
- The peek band editor is tidier: one toolbar for the picked picture (Replace, Bring forward, Send back, Remove), then grouped trays (Look, On hover, Position) with real switches and short labels.
- Long descriptions in Settings give way to a small ⓘ that opens a card explaining the setting.
- Settings → Models leads each row with its provider's hand-drawn mark and ends it with the star; the provider name is gone.
- Settings → Privacy & Security keeps up with System Settings: it reads macOS again when you come back to the window and every few seconds while the page is open.
- fix: Bypass permissions asks for nothing. Some commands (an `rm -rf`, a `kill`) still reached ruri's permission card in bypass mode, and a turn already running when you switched to Bypass kept asking until it ended. Both now go through, and a card already up when you switch goes through too.
- A permission card's Allow is the send button's colour (ink, or cream and white in the dark themes), not blue.
- A conversation runs to the window's top edge: the top bar floats over it and takes no room, and the text fades out across its height. Sidebar rows are rounder, and the input box is glass: translucent and blurred behind, with a bright hairline along its top and a soft shadow.
- The top bar is the page's own colour, with no band or material behind it; the conversation, Settings and Statistics fade out under it, the way the conversation fades into the input box at the bottom.
- Project rows wear a small hand-drawn icon (moon, leaf, mushroom, rocket, cat… 28 of them) instead of a letter tile; each project gets one from its id, and right-clicking the row picks another.
- Space Grotesk is back, dark mode is neutral black with no blue cast, project rows wear a monogram tile, and the dragon gauges sit higher so their subtext shows. Hand-drawn marks are back for model makers, and every permission mode and effort level has its own drawing. The loader is eight thin spokes, status dots are gone everywhere, long help text is cut to a line, the Projects page is a grid of small live views (Working, Recently done, Idle), a project page's toolbar is its name, and Settings is tidier.
- A project's chat is told to write its handoff note and compact at 500k instead of 100k.
- Less blue: selected rows, your prompts, summaries, send and push buttons are grey or ink; blue stays on primary buttons, links, focus and switches. Model, effort and permission pickers sit in the composer bar again (no Details), Settings keeps your name and gear at the foot of a narrower category list, and the dragon gauges, thinking doodle and working dragons on sidebar rows are back.
- Design taste (Settings → General, off by default): with gusteau installed, new chats read your taste with `gusteau brief` before interface work, run `gusteau check` after, and record what you approve or correct with `gusteau learn`. Settings says where gusteau was found and has "Learn from project"; a finished turn in a project with `.gusteau/` gets a quiet line under it with the design check's result.
- Mac presentation throughout: blue source-list selection, unified material toolbars, category-based Settings with preserved edits, readable message bubbles, tonal project/statistics lists, quieter galleries and agent views, and shared alert, permission, viewer and drawing controls. Layout follows a four-point spacing rhythm; navigation and typing no longer replay entry animations.
- The composer has an Attach files button and keeps model, effort and permission controls under Details. Working and completed-turn internals, and team model/context metadata, open on demand. Destructive actions use red; every theme keeps the system-blue accent.

- No more heavy rims: every 1.5px border and 2px outline is a 1px hairline, the focus ring is softer (3px at 30% blue), and a file dragged over the input box draws a hairline of blue and a faint wash instead of a thick ink edge.
- The Agents button wears a clean two-figure glyph (SF Symbols' person.2) instead of the little robot, and every line icon is drawn at one weight, 1.75.
- The drawing pad draws smoother: every pointer sample is used (coalesced events), the pen eases out a hand's tremble and lays its stroke as curves through the samples instead of straight joins, and finishes where you let go. The eraser is a real eraser now, in its icon and in use: drag it across strokes and whatever it touches goes (the ink itself, not the box around it), one undo per drag, with a ring for a pointer. Tool glyphs are drawn a hair lighter.
- The model, effort and permission pickers under the input box are capsules, washed grey on hover and a shade deeper while open.
- Less blue: toolbar and composer icons are grey again and go ink on a grey wash when hovered; a working project's status pill is a grey wash too. Blue is kept for buttons, links, selection, a toggle that's on, and send.
- Ember's accent is Apple blue now, like light and dark: buttons, selection and focus look the same in every theme.
- remove(btw): the btw button, its side panel and `/btw <question>`, with the server's side chat behind them (`side_chat`, its read-only brief and refused tools). A btw chat made before stays on file, out of every list.
- remove: prompt splitting. The scissors button, its More-menu item and the hint line under the input box are gone, and so is everything behind them: the `send_split` message, the queue's `split` flag, `dispatchSplit` and the small model's `splitPrompt`. A prompt goes out as written, one turn.
- feat(ui): the peek band is back across the sidebar's top, with Settings → Peek band; its editor picks and focuses in blue, and the screentone under it stays gone
- refactor(ui): one scale for every corner, one feel for every motion, one focus ring. Corners come from five steps (`--radius-xs` 4 · s 6 · m 10 · l 14 · xl 20, and pills at 999px) instead of a dozen loose pixel values; hover and press feedback is `--quick` (140ms) and anything moving or appearing is `--move` (200ms), both easing out; every focused thing wears the blue focus ring (no more dashed or ink outlines); good states (granted, online) are system green (`--ok`) and a working project card's status is a blue wash instead of an ink block.
- refactor(ui): the attachment tags look like Mail's address tokens: blue words on a pale blue pill that deepens a shade on hover, instead of an ink-rimmed chip that turned inside out. The pill is opaque over the box's white so the prompt's own words under it never bleed through; the thumbnail a hovered tag points at gets the blue focus ring.
- refactor(ui): buttons are Apple blue. Push buttons are tinted (blue words on a wash of the blue, `--tint`), borderless ones are blue words, icon buttons and the composer's glyphs are blue with a wash on hover, and a toggled toolbar button sits on a stronger wash instead of a solid fill.
- refactor(ui): every loader is the macOS activity indicator: twelve spokes fading behind the darkest, ticking a spoke at a time on ruri's own clock, in place of the turning circles (the working line, busy sidebar rows, the Agents page and running agent cards).
- feat(ui): the drawing pad is back, laid out like Markup: a toolbar with close and the name on the left, the tools and the stroke widths as segmented controls and colour wells in Apple's system colours in the middle, undo, clear, open a picture and a blue Attach on the right, over a white sheet on grey. The text box shows its font and size pickers at once (no Font… step), and the viewer's Draw on it button is back.
- remove(ui): the usage gauges around the composer (context, 5h, weekly and the model's weekly bar). The composer is one centred 760px column; the windows are still on Statistics (`UsageGauges.tsx` is gone).
- refactor(ui): the small pieces are Mac ones. Count badges are red (`--badge`), switches are Mac switches with a white knob on the accent, tags such as Relay and the permission badge are grey pills (`--fill`), and queued prompts are outlined bubbles labelled in sentence case (Queued, Standing by, Combined). Labels are in the system font with tabular figures; code-ish ones keep the mono. The working line says "Working…" by a spinner on ruri's own clock (`beat("spin")`, no infinite CSS animation) instead of rotating words; the dot screen and stripe textures are gone; Home's tabs read Chat and Statistics.
- feat(ui): the chat header is a Mac toolbar. The project's name sits on the left; btw, Team (team mode), Agents and a "…" menu holding Skills and Components (a blue dot on it when there are new components) sit on the right; a page opened from it shows a back chevron, the project's name and the page's. The sidebar's foot is your name in small grey and the settings gear, with no avatar or rule above it, and the hidden fold reads "Hidden" with a count.
- remove(ui): the peek band and its Settings editor, the music player and Settings → Music, the doodled model marks and the empty-chat face, the thinking doodle and the chomping dragon on busy sidebar rows. An empty chat shows only its title, a busy row a small spinner, and the sidebar's top is a plain title bar to drag the window by (`PeekBand.tsx`, `BandEditor.tsx`, `Player.tsx`, `Marks.tsx`, `lib/audio.ts`, `lib/marks.ts`, `band.ts`, `pictures.ts`, `lib/effects.ts` are gone). The server's music routes and picture storing are untouched.
- remove(ui): the drawing pad and the Ideas, Tracker, Talk and Architecture pages, and their header buttons. The server still splits prompts into tracker items and still keeps the talk rules in `talk.json`; only the pages are gone.
- feat(ui): an Apple pass across the app. Apple's system accent (blue, `#007aff` / `#0a84ff` in dark, orange `#ff9f0a` in ember) fills primary buttons, the menu highlight and on-states; menus, dropdowns and the command menu are translucent blurred material with soft shadows, confirm dialogs are sheets, and the switcher is shaped like Spotlight. Settings groups its rows into rounded System Settings trays, option pickers and Home's chat | statistics tabs are Mac segmented controls (only the picked option is a raised key), board pages open on a plain large title instead of a card, and your prompts are rounded iMessage-style bubbles under a hairline chat header. Labels are sentence case, dashed lines are solid hairlines, bold is semibold, borders are thinner, and text fields stand on a hairline ring with a focus ring (new tokens `--accent`, `--focus-ring`, `--control-shadow`, `--menu-bg`, `--material`, `--sheet-shadow`).
- feat(ui): an Apple-style composer and sidebar. The input box is a rounded field with no outline, lifted off the page by a soft shadow in light (a hairline step in dark and ember) that deepens a touch on focus; the shell, draw and split buttons are bare gray glyphs, and send is a filled round up-arrow that fades while there is nothing to send. Sidebar rows are a macOS source list: 13px, about 28px tall, a gray fill on the selected row and no bolding; the "Projects" label is small and semibold, no longer all caps.
- feat(ui): the system font (SF on a Mac) instead of the bundled Space Grotesk, so there is no web font to wait for at launch; the sketch pad's "Grotesk" option is now "Sans" (saved drawings keep working). The dragon gauges are plain usage gauges: a number over a thin bar, with the name and the reset countdown under it, red only past 90% (`web/src/components/UsageGauges.tsx`; `Dragon.tsx`, `dragonArt.ts` and `scripts/trace-dragon.py` are gone).
- feat(theme): calmer, more modern light, dark and ember palettes. Light is pure white with an off-white sidebar, dark near-black with each surface a shade lighter, ember a warm brown-black with parchment text instead of orange. Still no outlines; the manga dot screen is a flat tint, the stripes are softer, the diff colours cleaner, and sidebar rows are flat, with a soft ink tint on hover and on the selected one.
- feat(resume): chats that were at work when ruri closed or crashed carry on when it opens again. The channels with a turn in flight are kept in `~/.config/ruri/resume.json` (`server/resume.ts`); a quit freezes the list as the server closes, so what the quit ended is still in it. Three seconds after launch each gets one prompt (`↻ ruri was closed while you were working…`) to finish what it was doing — once per launch, so a turn that keeps dying is not looped. A turn you stopped, or that ended, is not carried on, nor is Home's.
- remove(usage-guard): the usage guard is gone, in the server and on screen. Nothing steps chats down from Opus or Fable to Sonnet, nothing pauses a project or parks agents' messages, and the "week N% · agents paused" label, the "paused" chip and the dollar amount on each sidebar project row are removed (`server/usageGuard.ts`, its `guard` socket message and snapshot field, `ruri-usage-steps`, `ruri-usage-guard`, `ruri-guard-keep`). Workers still run on Sonnet unless a job is marked hard. The Statistics page still shows cost and what is left of each provider's usage windows.
- feat(one-chat): One chat mode is the default — a project is one chat again, the same one every time you click it, and it does the work itself (reads, edits, runs, tests, commits) instead of handing jobs to teammates; nothing spawns unless you ask, and then it is Claude Code's own subagent, one at a time. It keeps `ask_project`, `wait_for_answer` and `list_agents` for other projects (Claude chats; other harnesses get no cross-project talk in this mode). A chat runs only when sent a message (the `send` socket message by chat id is unchanged). Settings → General → "Projects run as" One chat | Team (pref `ruri-sessions-mode`, `team` = the lead/team machinery as before, workers included). Idle/blocked project hooks work in both modes. The short-lived sessions list in the sidebar is gone: one row per project in both modes.
- feat(btw): a side panel for quick questions — the **btw** button in a project chat's header, or `/btw <question>` in the composer, opens it on the right. It talks to the project's side chat: a hidden session of its own (Sonnet on Claude), read-only (Edit, Write, subagents refused), so the main chat is neither interrupted nor filled up. Esc closes it.
- fix(ios): the working spinner sits right before the project's (or chat's) name instead of out by the time, and the project list's preview lines render markdown (`**Handoff:**` was shown raw).
- fix(ios): no status dots: what is at work shows the system's small spinner, and nothing else is marked; while the Mac can't be reached the screens are grayed out. Text is the system font (SF) and code SF Mono, as before — no font is set anywhere else. The tour now ends with the Mac going away (`7 offline`).
- fix(ios): the iPhone app renders markdown in what a chat says and asks: bold, italic, inline code, links (tappable), headings, bullet and numbered lists, quotes, and fenced code in a horizontally scrolling block (`ios/Ruri/Views/Markdown.swift`, a small block parser with no dependency). A collapsed team row shows the same words flattened to two lines. The scratch server's lighthouse question is markdown now, so the tour shows it; `demo/record.sh` no longer trips on `$OUT…` under a C locale.
- fix(team): a worker's finished report no longer sits unseen. Q6 held it for the lead's next prompt, so a lead that had ended its turn waiting on its workers never got one (mira's Evals and Briefs, cobalt's Hub finished and the lead went on saying "I'll report when both finish"). Now a report is held only while more is due — the lead's turn is running, or another hand-off to the team is still out — and the last one wakes the lead with all of them; a lead's turn ending lets what it held go in. A watchdog on the guard's clock (`sweepTalk`) fails a task whose worker has had it for 3 minutes with no turn, no place in line and no retry, and tells its lead as a failure does (a prompt of its own); a job that cannot even start fails its task at once, in the lead's call.
- feat(team): a project's teammates are workers: each job a fresh session, a task on the project's list (docs/token-efficiency.md, "The new design", approved by Justin 2026-10-22).
  - A teammate is a charter now: its name, duty and layers, and no conversation. A job handed to one starts a worker: a fresh session briefed with the charter, its layers' sheets, the project's catch-up and the job, and nothing of earlier jobs. A follow-up while the job is open (the lead answering its question) goes on in the same session; the next job starts fresh again (`server/workers.ts`).
  - Workers run on Sonnet at `medium` effort; a lead adds `hard: true` to `message_agent` for a job that needs Opus (`ruri-worker-model`, `ruri-hard-model`). At most two of a project's workers work at once (`ruri-worker-max`); the rest wait in line.
  - Every job is a task on the project's task list (`~/.config/ruri/tasks/<project>.json`, `server/tasks.ts`): its worker, model, status (queued, working, blocked, done, failed), cost and report. Leads read it with the `tasks` tool (`{"do": "tasks"}` over HTTP); any chat with `ruri tasks [id]`. A finished report reaches the lead with its next prompt, cut to 1500 characters, the whole of it on the list.
  - A project's lead and liaison compact themselves at 100k.
  - Projects switch one at a time, mira first, each only while none of its chats is at work and no message is out to or from it; a job in flight finishes the old way. Each project's charters are written to `~/.config/ruri/charters/<project>.md` as they stood at the switch. New projects start on workers. `"ruri-workers-migrate": "off"` stops the switch; `workers: false` on a project keeps it on teammates.
- feat(cost): ~~the usage guard~~ — added and removed within days; see the remove(usage-guard) entry above.
- fix(usage): the usage endpoint is left alone for five minutes after a 429 and asked at most once a minute, and a harness a read missed keeps its last good reading: Claude's gauges had been blank for hours, every quick retry answered 429.
- feat(cost): spend less on every chat (docs/token-efficiency.md, Q2–Q6).
  - Teammates compact themselves at 150k, not half their window: their whole history is re-read on every model call (`server/selfCompaction.ts`).
  - A lead hands a run of small items to one teammate, never one item each to several, and keeps at most two at work at once (`server/team.ts`).
  - A test, build or lint run's long output reaches the model as its failures, its last 60 lines, and where the full log is, with the exit status kept (`server/trimOutput.ts`).
  - Teammates think at `medium` effort, never above their project's; the `ruri-member-effort` preference says otherwise.
  - A teammate's finished report waits for its lead's next prompt instead of waking it; a question, a blocker or a failure still wakes it (`TalkBook.held`).
- fix(ledger): each turn's cost is its own, not its CLI's running total. A chat's Claude CLI stays up across turns, and the `total_cost_usd` on its result line is the whole process's so far; ruri recorded that as the turn's cost and the ledger added it up, so every earlier turn was counted again on each new one (a week that cost about $3.3k read as $33k). A turn now costs what that total stepped by, the first after a launch priced from its own tokens (`server/turnCost.ts`). The ledger's past days are rebuilt once from the CLI's transcripts a minute after the first launch with this (`server/ledgerRebuild.ts`); a day whose transcripts are gone is estimated from its tokens.

## v0.77.1 — 2026-10-21

- fix(linux): ruri starts and stays up on a Linux computer with no screen (over SSH, or a service started at boot). It died a second after its server came up: a framed window's title bar on Linux comes from the GTK theme, GTK is never loaded without a screen, and Electron asks it for the frame anyway (SIGSEGV, a call to address 0). Every window ruri makes — its own, the bridge's, the library's screenshot window — is frameless when there is no screen (`desktop/headless.ts`), where a title bar has nothing to show. With a screen, nothing changes.
- fix(linux): the Linux builds ship their strings. `electronLanguages` kept `en`, which on macOS is `en.lproj` but on Linux matched no `.pak` at all — Chromium names it `en-US.pak` — so every process started with an empty `locales/` and no strings loaded. `en-US` is kept as well, and is Chromium's fallback for every other language.

## v0.77.0 — 2026-10-20

- feat(hooks): ruri tells a meta-agent when a project's team is done or stuck, so a project can run without the user watching it. When the lead, the liaison and every teammate have had no turn running and nothing queued — nothing in the background, no answer owed — for a minute after being busy, the project's hooks get `project.idle`, once a busy period and not after a Stop or a rewind; when a chat ends a turn asking you something or waits at a card, unanswered for 15 s, or the work stops on an error with no retry coming, `project.blocked`. A hook is a command (the event as JSON on its stdin) and/or a webhook (POSTed, with an optional bearer token); with none set and midna installed, the global hook is `midna event --source ruri --title "<project> is idle" --json -`. The event names the chats that worked, each one's last reply in about 600 characters, and what the project spent since it went busy. A failing hook is retried at 5 s, 30 s, 2 min and 10 min with the same event id, and never holds the project up; midna's refusals (not paired, over its 64 KB, a bad field) aren't retried, the payload is kept under that 64 KB however big the team, a webhook to midna's `/v1/inbound` gets midna's envelope, and midna's receipt shows with the delivery. **Settings → Integrations** has a Hooks section: with "everywhere" picked it edits the global hook — a command, a webhook URL and a bearer token — and says where midna was found and that its command is the default until a hook of your own is set, with a way back; with a project picked, the project can keep the global hooks off and have its own as well. Either can be switched off and kept. A saved token shows only as "••••••• set", with Replace and Clear, and never reaches a window. **Send test event** sends a `project.test` to whatever that scope reaches; "What a hook is given" folds out the JSON, the `RURI_EVENT_*` and `RURI_PROJECT_*` variables, the timeouts, the bearer header and the retries; and recent deliveries list each event on its way to each hook — delivered, sending, retrying (its tries, and when the next is due) or failed, with the HTTP status or exit code it got.

- feat(library): the component library says what is true and finds what is meant. **Out of date** went by which turn touched a component's files, so a lead merging a branch whose agent had already re-taken the picture marked it outdated, and so did every edit to a big file an entry claimed — ruri's own library had 90 of 289 pictures marked, most of them wrongly, and the marks flipped in the committed `.ruri/components.md` after nearly every turn. Now it goes by the code: what an entry's own files said when its picture and note were filed — in the worktree they were filed from — held up against the project after each turn and at launch; a re-shot branch is current before and after its merge, a change undone is no change, `ruri edit <slug> --current` (and `component_current` from the page) says a picture still holds, and the first launch asks git once which old marks were real. `.ruri/components.md` holds only what lasts — no picture paths, no out-of-date lines, a line it reaches named by its text — and is written only when that changes. Pictures whose files had gone (141 across the libraries) are let go instead of drawn broken. The `ruri` command works in the checkout the agent's shell is in, git worktrees included: `ruri add` from a worktree used to copy into the main checkout behind the agent's back, and `ruri register` couldn't see the files it had just written; a refresh no longer retires an entry whose files live on a branch not merged yet. Moved files are followed as they go missing (a staged `git mv` too), not only on **Update everything**, and a line an entry reaches into is found again by its text. `ruri register` insists on `--name` in a person's words — names like "name everything button" and "navbar" came from handles — and turns away code-like names, code already another entry's, files that aren't there and the shared stylesheet as a file of its own; `--alias` adds a name the user calls it by; a picture that can't be read fails the edit. Naming from a teammate's or the liaison's chat never waits on a card in a chat you aren't in; a name you give or keep is marked `confirmed`. Search, the command's and the page's (`shared/librarySearch.ts`), finds by stems, prefixes, interface synonyms and one-letter typos and ranks partial matches instead of dropping them — "confirmation dialog", "price cards" and "navigation" found nothing before — with did-you-mean, `ruri search --all`, `ruri list <project>`, and other projects' matches when none are here. A prompt names a component with or without its article and with spaces or hyphens, the longer name winning, five at most, and a one-word name the sweep guessed doesn't fire. `ruri add` from another project picks the folder the project's components live in when none is set, lists the imports that won't resolve and the packages to install, says which shared files it didn't bring, and never folds into an unrelated entry of the same handle. `bun run library-test` proves it on Haiku turns; naming-test, whose card cases already failed on master, sets the mode on the chat and covers teammates.

- fix(team): what the user does in a teammate's chat no longer cuts across the team. **Send now** in a teammate's or the liaison's chat, while its turn is another agent's job, used to stop the job, and its sender got "stopped" for an answer. Now your prompt goes next, ahead of everything else waiting, as another agent's message would, and the chat says why; Stop still ends the job. The note a teammate stopped mid-turn gets — so it doesn't take the cut-off call for a refusal — now rides on its next prompt of any kind, your own words included, instead of waiting for the next agent's message and landing on a turn it wasn't about; and a stop from the team page by you says so, no longer "stopped by the user, not by the user". A teammate's and the liaison's AskUserQuestion is refused through the same hook as a lead's subagents, with how to ask instead — in plain words, or of whoever handed it the job — rather than taken off its tool list with a bare "No such tool"; no question card goes up in those chats.

- feat(team): every teammate, and the liaison, is a chat you can open. A card on the team page opens that session's chat in the pane: its whole transcript, the composer, its queue and stop, everything the lead's chat has. Type to it and it answers you there. The header says whose chat it is ("Word list · teammate of orchard · its duty", or "Liaison · liaison of orchard"), and its "‹ orchard" button goes back to the lead in one click. The sidebar keeps one row a project, lit while any of its chats is open; the row, the switcher and rapid fire still go to the lead. A card says "this chat" when the team page was opened from that chat. Members and the liaison are told the user may open their chat: a prompt in plain words, not a `<ruri:message>` and not one of ruri's own notes, is the user, and they answer it there. They still have no question cards (`AskUserQuestion`), since a turn held at a card holds every job queued behind it; they ask in plain words and end the turn. A teammate retired or refreshed while its chat is open sends the window back to the lead.

- fix(team): a lead or the liaison refused a tool hands the job over instead of doing it itself. Asked to work out what collecting from 25 sites needs, mira's lead called the Agent tool three times — Claude Code's own prompt still describes it — got a bare "No such tool available: Agent" each time, said it would run the probes itself, and spent the turn writing and running a Go program through Bash. Now Edit, Write, NotebookEdit and the Agent tool stay on a lead's list and a PreToolUse hook refuses them (it holds in bypassPermissions too), answering with what to do instead: hand the job to the teammate whose layer it is (`add_teammate` with the layer and the job, reply later), parallel parts to several teammates at once — a teammate may split its own job with subagents. Its shell stays for looking, and ruri watches it: a command that writes files, builds or runs a program, or every third look into the project in one turn with nothing handed on, brings a line mid-turn — beside the context line — telling it to stop and hand the job over; reading the catch-up and the sheets, and `ruri` itself, don't count. The lead's words gain one line: if a tool is refused, never do the job another way. team-test proves it on a real turn: a lead with an empty team asked to probe three files with subagents in parallel adds a teammate and hands it the job, with no bare error and no shell of its own.

- fix(talk): a message a lead, the liaison or any agent handed on always gets its answer. The turn that answers it is the one the last answer it waits on starts, and two ways round that left the asker waiting for good: the agent taking that answer with `wait_for_answer` while it was on another job, and the answer being taken out of its queue before it went in. Now an answer taken elsewhere sends the agent back to the message with a prompt of ruri's carrying it — behind whatever it is doing, the answer quoted — whose last words are the asker's answer; one taken out of its queue tells the asker so, unless more answers for it are still to come; and a message nobody waits an answer on is simply done with. A message, or an answer, rewritten to nothing in a queue (or to commands alone) now counts as taken out, and its sender hears so — it used to vanish, its sender waiting on it.
- feat(team): the team page catches up with the delegating lead. Each teammate has **Stop** — it ends the turn the teammate is on and sends it nothing new, its conversation kept; only a teammate at work can be stopped — and **Clear** is **Refresh** now, a fresh session in its place with only its name, duty and layers. The liaison has a card of its own above the team, dashed to set it apart: how it stands, what it is doing (the tool it is running), the messages from other projects it is answering and the ones it has handed to the team and is waiting on. Before anyone outside has written, one quiet line says there is no liaison yet. The layers of the stack no teammate holds yet trail the team as faint chips; the lead makes one the first time a job there comes up. Nothing on the page speaks of memory or slots any more: the line under the title says how many teammates are at work across ruri, and only with `RURI_TEAM_MAX` set does it give the cap and how many are waiting for a slot — the one case a teammate can be "waiting for a slot". The `team` message carries `liaison` and `freeLayers`, and a letter to or from the liaison updates an open team page.
- feat(compaction): every agent minds its own context and compacts itself, the way Codex does. Each prompt to a project's chat — the lead, a teammate, any agent ruri runs there — brings a `<ruri:context>` line: how many tokens of its window it has used, and how far that is from the point where it compacts itself (`412k of 1M tokens used (41%). You compact yourself at 500k, 88k from here.`). On Claude the line comes again mid-turn as the context climbs, from a hook between tool steps — every twentieth of the window, and every fortieth once past the point — with the step's tool results counted before the next call reports them (Opus 4.7 and later get no such figures from the API itself). `mcp__ruri__context`, or `{"do": "context"}` on the talk endpoint for other harnesses, tells it any time. At its point — half the window unless the `ruri-self-compact-at` preference or `RURI_SELF_COMPACT_AT` says otherwise (`0.4`, `40%`, `500k`, or `off`) — it finishes the step it is on, writes a handoff note (what it is doing and for whom, how far it got, what is next, the files and decisions that matter, what not to redo) and calls `mcp__ruri__compact` (`{"do": "compact", "file" | "note"}` over HTTP). Then it ends its turn, and ruri compacts it the way it always has: every exchange stays on file, a fresh session gets the brief. The first prompt that session gets is the agent's own note, with word to carry on, so nobody has to say anything. A message from another agent that the job was answering is still owed: the turn that compacted answers nothing, and the last words of the turn that finishes the job are the answer. A note that is too short, a call far below the point, or one made while an agent or a script it started is still running is refused with the reason; a stopped turn takes its note with it. ruri's own compaction at about four fifths of the window stays behind it all, for an agent that never gets round to it. The system prompt's words about all this never change, so the cache holds; the figures ride with the prompts. A fresh session gets a quarter of the point as room before it is held to it, so a point set low can't have it compact again before it has done anything. `bun run agent-compact-test` runs it on real turns: two teammates — one on a prompt typed into its chat, one on a message from the lead — each set to compact just above where it starts, work through four big files, compact themselves partway and finish in the fresh session. The teammate's answer to the lead is the finished job. With `AGENT_COMPACT_CODEX=<model>`, a Codex teammate does the same over the talk endpoint.
- feat(team)!: a project's lead delegates every task, and other projects reach its liaison. The lead talks with you, decides whose job each thing is, hands it over and relays the answer — features, fixes, investigation, even reading code to answer a question all go to a teammate. Its hand-offs always come back "later" (a "wait" is taken as "later"), so it ends its turn and stays free for you; in a Claude chat it can't Edit, Write, NotebookEdit or start agents of its own (Read, Grep, Glob and Bash stay, for looking), and other harnesses are told. Its teammates are the stack's layers: one per layer, made the first time a job for that layer comes up — `add_teammate` with a layer's handle takes the layer's name and description as the teammate's name and duty and can hand it its first job in the same call (a name and duty for a project with no stack), and the roster lists the layers with no teammate yet; a teammate is reached by its layer's handle too. `manage_teammate` (was `reset_teammate`; `{"do": "manage", "action"}` over HTTP, `reset` still read) stops a teammate's turn without sending anything new (its next message says the lead stopped it, not you, so it doesn't take the cut-off call as a refusal), compacts, refreshes it — a fresh session for the same name, duty and layers, with the messages waiting for it moved over (`clear` is still read as `refresh`) — or restarts it; `message_agent`'s delivery queues behind its work or interrupts it. A message from another project — `ask_project`, or `message_agent` by the project's name, its liaison's handle or its lead's — goes to its liaison: a second lead, out of your sight and the sidebar (`liaison: true` on its session), made the first time an outside agent writes. It runs the same team with the same tools and limits, has no user (no AskUserQuestion: a decision it needs goes back to the agent that asked), and a job it hands on is answered when the answer comes back — the turn handing it on ends with the asker still waiting, and its words in the turn the last answer starts are what the asker gets. The lead's roster shows what the liaison has going. A teammate that compacts itself in the middle of someone's job still answers them: `carryLetter` hands the message on to the prompt that carries it on. Every teammate may work at once — the memory budget is gone (the machine's readings, `slotsFor`, the machine lines in the roster and the instructions); `RURI_TEAM_MAX`, when set, still caps them. `bun run team-test` runs it on real turns: a lead with an empty team adds the right layer's teammate and hands off untold, an outside project's question lands at the liaison and is delegated, and every control on a teammate mid-turn and asleep.
- refactor!: everything that let a project hold several chats for you at once is gone. Fork (the branch under a prompt's pencil), new, close and rename chat, the small model's role titles, and the "make a lead for an emptied project" fallbacks — a project's lead is there from its first moment and goes only with it, and its team changes only by the lead's hand or the team page's. `start_chat` is `ask_project` (`{"do": "project"}` over HTTP): it hands a job to another project's lead and never opened a chat since the team change. An agent reaches its own team and every other project's lead, nothing else, and the talk page's rules are per project — one for every project, one of a project's own over it — with a team always free to talk among itself (a project set to "no one" used to cut its lead off from its own team); old per-chat rules are let go, and a chat one listed reads as its project. Windows are sent only Home's and the leads' transcripts, the projects page shows each lead's lines, rapid fire announces the project alone, and Home is told of leads, not sessions.
- feat(team)!: a project is one chat — its lead — with a team behind it. The sidebar has a row per project and nothing under it; the lead is the one agent you talk to, and every other chat in the project is a teammate it hands work to: a persistent chat with a name, a duty (a part of the project, usually some of its layers) and its whole conversation, asleep between jobs (its process closes a moment after its turn) and woken by a message on the session it left. The lead manages the team with tools of its own — `team` (the roster and the machine), `add_teammate`, `update_teammate`, `reset_teammate` (compact, restart, clear) and `retire_teammate`, over HTTP too for other harnesses — and teammates message each other and the lead directly; their cards come up in the lead's chat. How many teammates may work at once follows the memory the machine has free above a reserve for your own apps (at least one, at most one per two cores up to six; `RURI_TEAM_MAX`), and a message beyond that waits for a slot. The first launch makes every project a team: one chat becomes its lead, several get a new lead and become its teammates, named and dutied after what they were called; unused chats go. `start_chat` hands a job to another project's lead instead of opening a chat there. The lead's header has a team page — each teammate's state, duty, context and last words, the machine's room for them, and Compact / Restart / Clear / Retire; chats from outside ruri are brought in from there, as teammates. `bun run team-test` runs it end to end on real turns.
- perf(devices): a window onto another computer answers as fast as one on this computer. Everything the user does shows before the server has it: a prompt is on screen the moment Enter goes down — the bubble with the chat at work and the stop button, or its card in the queue behind a running turn — under an id the server then gives the real event, so it lands where the guess stood and nothing moves; a picture sent with it is drawn from the composer's own copy rather than fetched back. Renames, stars, hiding, removing a chat, a chat's model, effort and permission mode, dragging and folding the queue, and answering a card all show at once too, and hold against whatever the server sends until it catches up. A prompt sent with no line to the server shows, says it will go, and goes when the line is back; one sent down a socket that died is sent again on the next and the server, knowing it by its id, does not run it twice — and an outbox kept in the window's storage carries it across a reload. A chat opens on the last of it the window already has instead of a blank pane, and the pointer resting on its row (or the quick switcher's pick) asks for the rest before the click. A window onto another computer asks every ten quiet seconds whether the server is there and drops a socket that has died without saying so, every window reconnects at once rather than after a second and a half, and a reconnect keeps the chats on screen. The desktop shell no longer reloads the page when it finds the computer again at the same address, keeps the page up through an outage rather than swapping in the can't-reach page, sticks to the address the page's caches are filed under, and gives a far window a 256 MB cache. Through the sharing door the page goes brotli-compressed with ETags (the bundle comes down at about a quarter of its size, and index.html as a 304), the socket compresses anything over a kilobyte, and uploads are kept for good. Measured over a 300 ms round trip, against the same chats: Enter to bubble, working line and stop button 39 ms (was 410 and 465), and a chat clicked without hovering first shows its newest messages at 140 ms (was blank for 1.2 s).
- feat(devices): ruri on one computer, used from your others. **Settings → Devices** lists your other computers — the machines on your makima mesh and your tailnet, and ruris on the same LAN that answer a broadcast — and **Set up** on one signs in to it over SSH (your key, or a password typed once and never kept), starts ruri there to keep running in the background (a systemd user service, or a launchd agent, with no window and no screen needed), pairs this device and moves the window there: its own server and harnesses stop, so a board or a laptop with 8 GB holds a window and nothing else, however many chats run. If ruri isn't on that computer, **Install ruri there** builds it from source on Linux. A computer that can't be signed in to shows six words instead (**Invite a device**: BIP39's words, one device, once, for fifteen minutes) to type on the other — each side proves the words over the host's own certificate without sending them, so nothing in the middle can pass for the host, and a typo past a word's first four letters is forgiven. The line is TLS with a certificate of ruri's own, pinned once paired; every request and socket shows that device's key, kept on the host only as a hash, and **Unpair** takes one device's back. A window onto another computer follows it from address to address, shows which computer it can't reach and picks up by itself when it answers, and goes back to this computer in one click. What is for someone at the host's screen — its folder dialog, macOS's grants, carrying its window — isn't offered to a far window. `ruri --serve` runs a host with no window (and with no display at all, drawing nowhere) and prints six words; `ruri --invite` prints more and `ruri --quit` stops it; a ruri then opened on that host's screen takes over from it. `bun run sharing-test` checks the door.
- perf(architecture)!: a project's repo is read when someone works in it, and `.ruri/` goes into git. Home opening a workspace of projects set off a read of every repo and a sheet for every layer of each — on one machine, 25 projects and about 250 `codex exec` runs of ~300 MB apiece, back to back for an hour and a half, for projects nobody had asked anything of — and an empty project read its repo again on every fold. Now nothing is read at launch or when a project is opened: a prompt in a project, or its Architecture page, reads its index, and each layer's sheet is written when a turn first reaches that layer or you open it on the page. A project too young to read is drawn by its folds as the work fills it in, and read once it has grown enough; a fold adds a layer for ground the work broke that no layer owns, and places new files in the layers they belong to. A read is kept the moment it lands, so a quit halfway no longer starts it over. The small model's calls take turns in two lanes — what you are waiting on (a title, a prompt the scissors are cutting) first, background work one at a time — and Codex runs them with no tools, low effort and no session file, a quarter of the CPU of a full agent run. The architecture, the layers' sheets, the component index and a new `.ruri/architecture.json` are now meant to be committed: a teammate who clones the project opens it with the same shape, taken from that file rather than read from the repo again. `catchup.md` — one person's chats and git of the moment — stays out of git, as do the drop files sessions write; a layer's file no longer carries what sessions learned there (`ruri layer <handle>` still prints it), and "commits since the read" moved to the catch-up, so the committed files don't change with every commit. The `.ruri/.gitignore` an older ruri wrote (`*`) is replaced.
- perf(composer): a keystroke costs a third of what it did. Every keystroke in Home restyled the whole deck (a `:has()` selector looked at again on every change inside it), and every keystroke anywhere fitted the box from script — a style recalc and a forced layout of the page. The box now sizes itself (`field-sizing: content`) and no stylesheet rule uses `:has()`: measured on a Jetson, 12 → 4 ms of main-thread work a keystroke in Home, 7.8 → 3.6 ms in a chat.
- perf(chat): a reply streaming in lays out only what is new. Each paragraph re-rendered the whole reply and replaced every node of it; now each finished block goes into the page once and only the block still being written is replaced. Following the bottom no longer leans on the browser's scroll anchoring, which moved the scroll position mid-layout and stalled the page on the compositor every paragraph (it is back the moment you scroll up, holding your place as older turns load). Measured: 30 → 21 ms of main-thread work and 9 → 2.7 ms of layout a paragraph, in a 36-turn chat with a subagent at work. `bun run perf typing|stream` measures both.
- perf: less work on the main process while agents run. A streaming chat's file no longer serialises the whole chat every second (each event's JSON is kept with it: 13 → 3 ms a write for a 2 MB chat); a subagent's card goes out at most twice a second instead of on every tool call; the sheets file is written once a burst, and a burst of sheet changes asks git once; the hourly notes pass skips chats it already found whole; an agent card's clock stands still off screen, and the new-component star stops turning after twenty seconds. The page's assets are kept between launches instead of fetched again.
- perf(desktop): the server runs in a process of its own. It ran inside Electron's main process, whose thread is also the one every keystroke, click and scroll reaches the window through — so whenever the server read a history, wrote an archive or waited on git, typing waited with it. Now the shell forks it as a utility process and answers what it needs of the shell (the bridge's windows, the folder picker, screenshots, macOS's grants, carrying the window) over the port between them. Measured on a Jetson with the server kept busy: a keystroke reaches the page in 1.9 ms (p90 5.9) where it took 38.7 ms (p90 47.4); quiet, both take 2 ms. The main process no longer loads the Agent SDK (its bundle went from 1.6 MB to 117 kB), memory is about the same, and a server that crashes is started again in its place — the window reconnects on the same port, the bridge's windows stay — where a crash in the server used to be a crash in the app. The meters count the app and the server together, and `/healthz` names the app's pid, so a newer launch reclaiming the port stops the whole leftover app rather than a server its shell would restart.
- fix(statistics): on Linux the meters say what ruri is using now. `ps` there gives a process's CPU over its whole life, so a window that had just launched read 379% for minutes after it had gone quiet (measured at that moment: 4%); and it added up resident sizes, counting the pages Chromium's helpers share once per helper — 922 MB for what was 312. The page now reads `/proc` itself: CPU is the time each process spent between two readings, memory its proportional share (PSS), which adds up to what is really held. It no longer forks a `ps` every two seconds either, which cost more than ruri idling; with the page up ruri spends about 2% of a core, and with it closed, 0.4%. macOS keeps `ps`, whose %CPU there is already a recent average.

- feat(linux): ruri runs on Linux. `make` builds an unpacked Electron app for the machine's architecture and installs it for the user alone — `~/.local/opt/ruri`, with `ruri.desktop` and the icon under `~/.local/share` so it is in GNOME's app grid and dock — and `git pull && make` updates it the way macOS does, the running copy moved aside rather than pulled out from under itself. On Ubuntu 24.04 and later it installs, once and with sudo, the AppArmor profile Chromium's sandbox needs there, and apt-installs what terminals and the bridge use when it is missing. The shell takes its PATH from the login shell there too, keeps Chromium's storage in `~/.config/ruri/chromium` instead of spreading it through ruri's config, keeps the desktop's own title bar, and quits when the window closes. The bridge's native side has a Linux half (`desktop/linuxApps.ts`): apps found by the name the app grid shows, their `.desktop` id or a command, started without taking the focus, photographed off the X server and driven over AT-SPI — spoken over D-Bus directly, so GTK 4 apps answer like GTK 3 ones — with `app_ui` taking a few lines of Python (`click(find("OK", "push button"))`) where macOS takes AppleScript. The statistics page finds each agent's chat through `/proc` (Linux's ps has no -E), Codex's standalone install updates itself with `codex update`, Ctrl stands in for ⌘ (Ctrl+K, Ctrl+Enter; the terminals' tabs are Ctrl+Shift+T and Alt+1–9), and Settings → Permissions says Linux has no grants to ask for. macOS builds and behaves as before.

- feat(talk): agents decide for themselves, and start chats of their own. `list_agents` says what each chat is doing — working for how long, on what, running which tool, how many prompts queued behind it, answering another agent, waiting on an answer or on the user — and `message_agent` takes `delivery`: `interrupt` (the default) or `queue`; a message that couldn't interrupt tells its sender why. `start_chat` (`{"do": "new"}` over HTTP) opens a new chat in any open project, or a folder by its path, optionally on a model of the agent's choosing, and sends it a first message whose answer comes back like any other — a fresh agent to ask about a codebase. `talk-replies-test` runs all three against real Claude and Codex.
- feat(talk): a message from another agent interrupts a chat at work instead of queuing behind it. The running turn stops, the message goes in at once (ahead of the user's queue, which follows), its bubble says "cut in", and the model deals with it — the turn is the message's alone, so an answer is exactly its last words — and then a prompt from ruri sends it back to what it was doing, before the user's queue. It still waits in line when the turn is answering another agent that wants the answer, when the chat is waiting on an answer of its own, or when it is waiting on the user at a card. `talk-replies-test` has a case for it: a chat ninety seconds into a command is messaged, answers in seconds, and takes its command up again (`TALK_REPLIES_CASES=8` runs just that).
- fix(talk): an agent's message always gets its answer back, unless it asked for none — and waiting for it works on every harness. A wait used to be one call held for up to twenty minutes, which a harness's shell cuts off long before: Codex hands a command back after thirty seconds whatever it is asked, OpenCode kills one at two minutes, Gemini one silent for five. The answer then landed in a call nobody was reading, and once the sender's turn ended it was dropped outright — so was every answer to a sender whose wait the user stopped. A wait is now held in slices each harness can hold (ten minutes of Claude's tool call; twenty seconds on Codex, ninety on OpenCode, four minutes on Gemini), each ending "not yet" with the message's letter id, and `wait_for_answer` — `{"do": "wait", "letter"}` over HTTP — waits again. An answer that finds no call holding for it goes to the sender's chat as a message, where a wait coming back for it still takes it out of the line; the letters in flight are kept on disk, so a relaunch sends on one still waiting in the other chat's line, delivers an answer that had landed, and reports a turn that never finished with what it had said. `POST /talk` waits by default, as the tool does; "none" is the fire-and-forget, and the other agent is told nobody is waiting. `talk-replies-test` runs it all against Claude and Codex (and OpenCode) with the other chat kept busy.

- fix(sessions): a chat can't lose its session, however often its model moves between harnesses. A switch from Claude to Codex (or OpenCode) started the new harness on a conversation it had never heard — asked for a codeword planted on Claude, Codex answered only its own — and a switch back started Claude over too ("None. This is the start of our conversation."), since the chat kept one session id and the harness it left overwrote it. A chat now keeps a session on every harness it has run on: the one it comes back to is resumed, told only the exchanges that ran elsewhere while it was away, and a harness it has never run on starts from a brief of the whole conversation. What each session holds moves on only when a turn on it ends, so nothing is spent by a start that fails: quitting or crashing the app after a `/compact` before the fresh session's first reply used to take the brief with it for good, and now the next prompt is told again. A rewind's fork point waits for its fork to be made (a build on another harness, or a start cut off by a quit, used to spend it and resume the old session at its tip, rewound exchanges and all); a rewind keeps each harness's session only if nothing it took out went to it. A switch never retires a turn that is running. A Codex thread or OpenCode session that is gone ("no rollout found", or an ACP agent answering with a new session) heals the way a lost Claude session does — a fresh session, briefed, the prompt sent again — instead of failing every prompt after. Session ids and fork points are written the moment they change; the server writes everything down before it goes on SIGTERM or an uncaught exception, as it did on SIGINT; and Home's kickoff prompt goes through the same door as a typed one — the chat's own model, its queue, its catch-up. `bun run session-stress-test` does all of this to one chat against the real CLIs, asking for its codewords after every step.
- fix(gauges): the dragons always show their numbers — over an empty chat too, and in a narrow window they shrink instead of vanishing. A chat switched onto plain Opus 5.5 no longer draws its context dragon full: each model's window is read back from what earlier turns reported, so a relaunch still knows Opus has 1M, and a chat already past 200k is never measured against 200k. Claude's models keep their versioned names ("Opus 5.5", not "Opus") when the Home session reports its list before the startup catalog lands.
- fix(models): "Opus 1M" is Opus 5.5 again, measured against the window it has. The Claude CLI stopped listing its `[1m]` models once the plain ones had the million-token window themselves (`opus` reports 1,000,000, as `opus[1m]` does), so a default left on `opus[1m]` sat on a row named from its id. Stars and roles on a `[1m]` id the CLI no longer lists now move to the plain model it does. And a Claude chat's context gauge takes the window the CLI reports with each turn, rather than guessing 200,000 for any id without `[1m]` — which read a chat on plain Opus 5.5 as five times fuller than it was. `model-window-test` checks both against the real CLI.
- fix(settings): a model's role tag can't be lost by unstarring it. Unstarring the small-tasks model or the default released the role, and the tag vanished with nothing left to drag it back from; a model wearing a tag now keeps its star until the tag goes to another model. A starred model or a role's holder also keeps its row in the catalog when its harness stops listing it — the Claude CLI no longer lists `[1m]` models, which had taken an `opus[1m]` default's tag off the page.
- feat(models): every model wears its maker's doodle — beside its name in the composer's model picker and on the picker itself, in the agents page's picker and in Settings' model list: Claude's spark, ChatGPT's tile, Gemini's sparkle and the rest, the lab's mark where the product is only a name, the harness's own when no lab is known. The rule under the peek band is solid; it read as dotted where the screentone showed through it.
- feat(chat): over an empty chat, the marks of whoever made its model — doodled in felt-tip: Anthropic × Claude, OpenAI × ChatGPT, Google × Gemini, xAI × Grok, Moonshot × Kimi, Alibaba × Qwen, Z.ai × GLM, Mistral × Le Chat, Meta × Llama, DeepSeek's whale and MiniMax beside their names lettered by hand, and for a model no lab claims, its harness's mark (OpenCode, Goose) × its name. The lab is read off the model — an OpenCode provider that names one, the model's own name, or a harness that only runs its maker's models — so OpenCode's own gateway serving Muse Spark shows Meta's. The lines follow the theme's ink, the brand colours sit a hair off them, and picking another model before the first prompt changes them.
- feat(chat)!: the hero face is gone — the cropped manga panels over an empty chat, Settings → Hero face and its editor, and the pictures themselves. A fresh chat keeps its title and Home its greeting; the greetings move to **Settings → Greeting** (one line always said, several taking turns a launch at a time, none for no title), kept as their own preference and read from the old one until the first change, so a list you set carries over.
- feat(band): the peek band changes with the theme. A fresh install's band is one mountain path — by day on light, under the stars on dark, at sunset on ember — and any picture in Settings → Peek band can be kept to light, dark or ember, or any two, so a band of your own can turn with the theme too. The hand-cut heads it used to come with are gone, from the app and from a band that still named them; **Restore the default** puts the mountain path back. The app icon is the thinking indicator's dragon on a paper tile (`build/icon.svg`, `make icon`), and the README banner is the same dragon in a panel. The art tuner (`make tuner`) is gone with the art it placed.
- feat(architecture): the stack is an index, and each layer has a sheet of its own. Every session is shown the stack before it starts — a line a layer, with its handle — and reads the sheet of the layer it's about to work in (`.ruri/layers/<handle>.md`, or `ruri layer <handle>`): where to change what inside it, how it works, its key files, its traps, what it talks to. The repo read cuts any layer owning more than 30 files into its parts and places every file in a layer; turns fold only into the sheets of the layers whose files they changed, so the architecture stays short however big the project gets. On the Architecture page each stack bar opens its layer's sheet, every line correctable.
- fix(sessions): "opencode: ACP connection closed" no longer fails a prompt. OpenCode keeps everything in one SQLite database, and when two start in the same moment — a chat's and the small model titling its prompt, both on OpenCode — one can find it locked and exit on the way up; a warm process could also die while the chat sat idle. Either way the agent never heard the prompt, and the next one worked. A turn whose harness process dies before saying anything now opens it again, on the session it had, and sends the same prompt — twice at most, never after a stop, and never for a sign-in or a missing harness. `acp-start-test` runs both against the real OpenCode.
- fix(sessions): "No conversation found with session ID" no longer ends a turn. A resume that fails as it starts — the session's file gone, or a rewind's fork point not in it — hands its prompt to a fresh session briefed on the conversation, the way a `/compact` would, and the chat carries on with a line saying so. The check before a prompt now also lets go of a process that died holding the old id (the next build used to resume that id again, straight past the check), and looks for Claude's transcripts under a project's real path, so a folder reached through a symlink (`~/Workspace`) is checked too. `lost-session-test` runs both failures against the real CLI.
- fix(attachments): an SVG attached to a prompt reaches the model and shows in the transcript. Its thumbnail was served as octet-stream and drew as a broken frame, and the model was sent an image type it doesn't take, so it saw neither picture. A picture the model can't take (SVG, BMP, AVIF, …) now goes as a PNG the composer draws, with the original's path beside it; one nothing can draw (HEIC) goes as a path; a thumbnail that won't draw shows as a file tile.
- feat(components): the library keeps up with the code. **Update everything** (was Name everything) follows moved files, retires entries whose code is gone, has the small model rewrite notes the code has outgrown and judge whose look changed, and gets every entry a current picture — by selector where that reaches, and by an agent in a "Library pictures" chat where it doesn't. Pictures are newest first, so a retaken one is the one shown; a turn that edits a component marks it changed; cards whose code moved on say **outdated**; sessions are told to update what they change.
- feat(architecture): the page draws the shape only — where the work stands (git's line, status, and the memory cards) is gone from it; `catchup.md` is still written and read.
- fix(chat): the compaction brief scrolls with the wheel without a click first.
- fix(sessions): a chat no longer dies with "No message found with message.uuid" after a rewind and a `/compact`. A rewind's fork point was kept per chat with nothing saying which Claude session it was a point in; `/compact` moved the chat to a new session and left the point behind, and the next time its process was rebuilt — here, an agent's answer arriving — the new session was resumed at the old one's message. The point now names its session, is handed only to a build resuming that session, is taken by whatever builds next either way, and goes when the chat leaves the session; a start that fails before any turn no longer leaves the chat resuming the fork it never made; and before a prompt resumes a Claude session, the session and its fork point are checked against Claude's own transcripts — one that isn't there is let go of for a brief of the conversation, rather than failing every prompt after. Points saved by earlier versions, which name no session, are dropped.
- feat(memory): the catch-up leads with git's account and every line says where it came from. `.ruri/catchup.md` opens with the branch, what's uncommitted, what's unmerged and the last commits, read from git as it is written and again after every turn; an open item naming a branch says what git makes of it. Each memory line carries the day it was learned (in your time, not UTC's), the exchange it came from (`7a3637b4#16`) and who wrote it. Agents write down what they learn first-hand with `ruri note decision "…" --why "…"` (or `failed`, `worked`, `trap`, `open`), list and retire lines with `ruri memory` / `ruri forget`, search every exchange in the project with `ruri recall <words>`, print one whole with `ruri recall show <ref>`, and read git and their own changes with `ruri state`. The small model keeps lines by id, exactly as stored, and rewords only its own — never an agent's or yours.
- feat(compaction): a brief that leads with the state and weighs the recent. It opens with git's account, the files the conversation changed and what the last reply offered to do next; the last three exchanges come at length, your words as you wrote them; and as it goes out it adds the earlier exchanges and memory lines that share your next prompt's words — no model call, so the send stays instant.
- feat(architecture): where to change what, and a page you correct. The architecture sheet leads with the things a session is likely to be asked to change and the files each lives in — drawn from every source path in the repo, grown from the files turns change, only ever real files — and says how many commits ago the repo was read. On the page, hover any line to rewrite or strike it, pin a memory line so nothing rewrites it, or add your own with a card's +; your lines are pinned.
- feat(memory): a project's catch-up is its working memory now, not a list of features. `.ruri/catchup.md` holds where the work stands, the decisions made and why, what worked, what was tried and failed and why, the gotchas and rules, and what's still open — dated, merged and pruned by the small model from every chat's finished turns (read long enough to catch what an agent tried mid-turn), and written from the chats' histories whole the first time. The project's shape moved to `.ruri/architecture.md`: the purpose, the stack as layers from the top down, the paths through the system as flows, features, where things are, how to run it, conventions — written from the repo, folded forward from work. Every session is pointed at both, in words that never change. The new Architecture page in the chat header draws them — the stack as bars, flows as boxes and arrows, the memory in cards — with Read the repo and Read the chats. The per-chat compaction digest keeps decisions with their reasons and what failed, too
- feat(components): a component library per project. The Components page is a gallery under the project's name — search over a grid of cards, each with its picture, name and handle — and each component opens onto its page: pictures, the install command, what it is, its own files and the places it reaches into, tags, packages, where it is on screen, and its code in tabs with line numbers, opening at the line an entry points to. Agents use it from their shell with the `ruri` command on every project session's PATH: `ruri search`, `ruri list`, `ruri show <slug>` (with code), `ruri add <slug> --dir <folder>` (copies it into place; the folder is remembered; `ruri add <project>/<slug>` takes one from another open project), `ruri register`, `ruri edit`, `ruri remove`, `ruri dir`. Claude sessions carry it as the `ruri:components` skill, whose description never changes so the prompt stays cached. Interface only: the sweep names interface and nothing else, `ruri register` refuses backend files, and entries from the old index with no interface in them are set aside in `components/<projectId>.not-ui.json`. Harnesses without ruri's tools register with `ruri register` instead of the `.ruri/components.jsonl` drop file
- fix(sketch): on dark and ember the pad is the theme's paper and the pen starts in its ink, so the text box no longer writes black on near-black; the red, blue and green are lifted on the dark themes, drawings follow the theme they are opened in, and Home's chat/statistics strip no longer covers the pad's toolbar
- feat(talk): agents talk to agents, across projects. A chat's agent lists the others it may message (`list_agents`) and messages one (`message_agent`; `POST /talk/<chat>` for harnesses without ruri's tools): the message arrives in that chat as a prompt marked as whose it is, queued behind whatever it is doing, and its answer — the chat's last word at the end of that turn — comes back into the waiting call, later as a message, or not at all. In Bypass it just goes; in any other mode a card in the sending chat asks first. The new talk page in the chat header sets who may message whom — for every agent, per project, per chat: anyone, only these, or no one — and lists the latest messages and where each has got to. Two chats waiting on each other, and chains six agents deep, are refused
- feat: long lists scroll instead of stretching the page. Past a set number of items — six for most, eight for models, skills and the statistics tables, four chats on a project card — a list holds at that height and scrolls, with half of the next item showing so it reads as more below: Settings' MCP servers, plugins, marketplaces and plugin search, the models, the vault, the harnesses and the macOS grants table, the skills page, the statistics page's projects and running agents, and the projects page's cards
- feat(sidebar): the Projects row counts the projects at work — a turn running, a card waiting on you, agents or scripts still going — beside its dragon, instead of every open project; with nothing running it shows neither. The dragon there sits a hair higher, level with the digits
- fix(sidebar): the peek band's hovers work, and the band still drags the window. While ruri is the window in use the band is no drag region at all — every picture sees the pointer, hover effects and hover pictures included, even where pictures overlap or fill the band — and pressing anywhere on it (picture or gap) and dragging carries the window, moved by the shell only while the button is down; a double-click zooms. Behind another app it is the title bar again, so the first press drags the window natively as it comes forward. Nothing polls the cursor
- feat(settings): the hero face is yours to set. Settings → Hero face: hide it, or show one face always (★) or one drawn at random — each project keeping its own, a new one every launch, or every visit — and optionally draw another by clicking it. Add up to 24 faces of your own (PNG, JPEG, GIF, WebP, AVIF, animated PNG, SVG) to the twelve, leave any out of the mix, replace or remove them; frame the picked one by dragging and scrolling it at its real size, or type it, with Fit, Fill and Reset. Each face can have a hover picture, a GIF mode (always, on hover, still) and swap ink and paper in the dark themes; the frame can be a circle, rounded, square or nothing, 64–240px, with or without its rim, on white, paper or nothing, and takes one of the peek band's ten hovers. Home's greeting is a list that takes turns. The defaults are exactly what it was
- feat(settings): the peek band is yours to set. Settings → Peek band shows it at twice its size: add any pictures — PNG, JPEG, GIF, WebP, AVIF, animated PNG, SVG — up to sixteen, drag them into place, scroll to size, arrow keys to nudge, stack them forward and back. Each picture has its own hover (lift, sink, grow, pop, tilt, spin, wiggle, bounce, glow, fade) with a strength and a speed, an optional picture to swap in while hovered (a GIF there plays from the start each time), and, when it moves, whether it plays always, only on hover, or never — held still while ruri isn't the window in use. It can keep its own colours in the dark themes or swap ink and paper like the line art, and be mirrored. Restore the originals puts the five heads back. Hover in the title bar no longer costs the drag: a picture with a hover leaves the drag region and carries the window itself when pressed and dragged, a double-click zooming it as the title bar's would
- feat(projects): a live card on the projects page lists only its active sessions — working, waiting on you, errored, or with agents still at work in the background — instead of every chat in the project down to the ones that finished hours ago. Its head opens the first of them; an idle card still shows where each chat left off
- fix(home): Home opens a project once. Asked to open one already in the sidebar, it no longer adds a second: the same folder reached through a symlink (`~/Workspace` onto an external drive), in another letter case or by a path relative to the workspace root is the one already open, and so is another folder answering to an open project's name — a backup, a worktree, a second clone. Home is told "already open", any kickoff goes to the open one, and `new_project` makes no folder for a name that is already open
- fix(projects): ruri stays out of a blank project folder, so `bunx create-next-app@latest .` (and `bun create`, `git clone`) run in a new repo instead of refusing it for a `.ruri/` they don't recognise. While a folder holds nothing but what create-next-app builds around — `.git`, `.gitignore`, `LICENSE`, editor folders — ruri keeps its catch-up brief and component index to itself and clears a `.ruri/` it left there before as a prompt goes in; the turn that gives the project something real writes them
- feat(sidebar): the row dragons chomp while their chat works — two drawings on the thinking doodle's half-second clock, frozen when scrolled out of view or when ruri is not the window in use — and a hover bites twice with a shake and holds the jaws open until the pointer leaves. The Projects row wears one beside its count while anything is working
- fix(sidebar): a row dragon no longer stays after the work is done. Answering a card with no turn running (a background agent asking after the turn was over) set the chat back to "working" with nothing left to end it; a Codex or ACP chat answered that way stayed on "permission". A process gone mid-turn now leaves its chat idle, and a background card whose task has left the CLI's own live set is closed if its end never arrives
- fix(sessions): a turn Claude Code starts on its own — a background task ended, and it wakes to answer — is a turn. The chat shows as working, prompts queue behind it, and its process is no longer reaped mid-answer (the model used to never hear its task had finished). A prompt sent as it woke used to be signed "done" by the woken turn's result, half a second in, while its real answer ran on after with the chat marked idle; each prompt is now echoed back as the CLI takes it up (`--replay-user-messages`), and a result that comes before the echo is folded into the prompt's own turn
- feat(queue): a turn that fails for a dropped connection or a usage limit holds the queue instead of sending the next prompt into the same wall. The bar under it says why — "the connection dropped", "the connection is back", "usage limit reached until 9:20 PM" — and Send queued sends it when you say. A dropped turn's retry waits for the connection to come back instead of spending its tries against a dead line; "Can't reach the API server" and "Connection refused" now count as dropped connections
- fix(statistics): the running agents' table no longer butts against the tiles above it
- feat(settings): Integrations — the MCP servers, plugins and marketplaces Claude Code and Codex use, listed (everywhere, or for a project), added, removed, searched and installed from Settings through each CLI's own commands, with a server's secrets shown by name only; warm chats on the changed harness restart as each goes idle
- feat(settings): the harnesses keep themselves current. Every coding CLI on the machine is looked at on the hour — version, newest, how it was installed — and brought up to date the way it came (its own updater, bun, npm, brew), never under a chat that is mid-turn on it; warm sessions on an updated one retire as each goes idle. Settings → Harnesses shows them, with Check now, Update, and a switch to update any one by hand
- feat(composer): cut in instead of queueing — ⌘Enter, ⌘-click send, or hold Enter past a ring that closes round the send button stops the running turn and sends the prompt in its place, with anything already queued following it
- perf: the small model stops heating the machine. Every recall note, tracker split, title and brief update is a CLI process, and a `codex exec` started every MCP server in the user's `config.toml` for each one — measured at 463 MB across nine processes for twelve seconds, several times a turn, per chat. Codex now answers them without the user's config (167 MB, three processes), they run two at a time across the app instead of all at once, and a project's catch-up brief folds its turns in together at most every ten minutes instead of after every one
- feat(queue): folding one queued prompt into another keeps the line's order — the one nearer the front reads first, whichever was dragged — and the fold wears an undo for eight seconds that puts both back where they stood
- feat(sidebar): a session at work has a small dragon's head where its X goes (a folded folder has one for the sessions inside); hovering the row makes it chomp twice
- feat(home): the chat and statistics pages slide past each other, the strip's pill gliding across, instead of the pane redrawing
- feat(agents): scripts the model leaves running in the background show on the agents page as cards of their own — running, then how they exited — and open onto their command and output
- fix(agents): an agent the model sends on again (after a failure, or with more to do) picks its own card back up instead of staying "failed" — within a process and across a process that closed in between
- feat(projects): a project counts as working while agents or scripts it left running are, with its turn over — on the projects page and in the sidebar
- feat(rewind): a rewind puts back everything the discarded turns did, and nothing else. ruri checkpoints the tree as each turn ends as well as as its prompt goes out, and takes each discarded turn's own change back out of the tree as it stands — so a shell edit, a generated file or a commit goes back too (Claude's own checkpoints never saw those, and were used first), while an edit of your own between turns or another chat's work in the same repository stays; a file both changed has the turns' lines merged back out, or goes back whole and is named. Branches and tags the turns moved go back (a commit taken back, a branch or tag they made taken away, HEAD back on its branch) unless their commits are already pushed, and everything from before the rewind stays reachable under `refs/ruri/<session>/undo`. The context dragon now moves with it: it reads what the conversation held once the kept exchange was over, where it used to keep the tip's number on Claude and drop to zero elsewhere; a fork opens reading its branch point, not the source's tip. Rewinding the first prompt after a compaction keeps the compaction's brief instead of starting the model on nothing, and a tool that can change a file waits for its prompt's checkpoint to be written
- feat(ideas): the box an idea is written in is a real one — it grows with what is written (Shift+Enter for a new line), takes pictures pasted, dropped or picked, and keeps whatever is in it until it is added, through leaving the page and through a relaunch. An idea's pictures show under it, can be added or taken off while editing it, and ride into the composer with it
- feat: Tab flips between the Home agent and the projects page, whenever nothing else wants the key; coming back lands on Home's chat with the caret in its box
- fix(chat): a fresh session's header buttons — agents aside, the skills, components, ideas and tracker pages — open before the first prompt too. The hero was drawn ahead of the page the buttons pick, so pressing one lit it and changed nothing

- perf: ruri stops costing the battery once you look away. A chat open in a window keeps its agent process warm so the next prompt is instant, but "open" now means open in front of someone: a warm `claude` is 200-odd MB and goes on asking for the CPU while it sits there, which is what had macOS naming ruri under *Using Significant Energy* with nothing running. A chat open only in windows nobody is looking at keeps its process for a minute (`RURI_ASLEEP_REAP_MS`) instead of ten, and the statistics meters — a `ps` over every process on the machine, twice a second — stop sampling altogether. Switching apps for a moment costs nothing; walking away gives the memory and the battery back

- build: eslint, prettier and editorconfig; `bun test` unit tests and `bun run test:scripts` for the token-free integration scripts; CI on GitHub Actions
- build: runtime packages listed under `dependencies`; the bundle is unchanged
- build: builds are signed with a local self-signed identity (`make identity`), so macOS privacy grants survive a rebuild; the grant reset runs only for an ad-hoc build, and only for the services ruri uses
- fix(desktop): quit waits (up to five seconds) for the bridge and the server to close; links open outside only for http, https and mailto; navigation off the app's origin is denied; the login-shell PATH sniff no longer blocks start-up
- fix(dev): the tuner's POST endpoints on :5173 take requests only from the dev page's own origin
- refactor(manager): the Home prompt no longer carries the Aoki Ruri persona
- docs: the README split into `docs/` (features, architecture with the security model, testing, permissions, harness integration, roadmap); LICENSE (MIT), CONTRIBUTING and this changelog

## v0.76.0 — 2026-09-15

- flat paper: no rules around panels, no drop shadows, surfaces told apart by shade; capped boxes in the chat take the wheel only once you are in them

## v0.75.0 — 2026-09-15

- perf: the agent ring turns in 30 steps at 15 a second instead of 8 at 4
- perf: asleep (behind another app, minimised, hidden) ruri draws nothing: no live stream, server messages held unapplied, running animations paused; waking catches up in one render and fades the new things in
- feat: the agents page, a page of its own behind a robot button that is always in the chat header
- feat: agents of your own, with a brief, a model, follow-ups, stop, and a hand-off of the report to the composer

## v0.74.1 — 2026-09-15

- Folded exchanges light up whole on hover again
- Open prompts fold instantly on click, with a dashed-edge hover preview
- Open replies fold by a full-height rail instead of a click anywhere

## v0.74.0 — 2026-09-14

- Compaction briefs list at most 40 exchanges; older ones fold into a small-model digest
- Compaction list shows the digest range and real exchange numbers
- Click an opened prompt or reply to fold it back

## v0.73.0 — 2026-09-13

- Only the open chat streams; other chats catch up when opened
- Agent processes close the moment their work is done unless the chat is open; background subagents hold them until they finish
- Nothing animates outside the open chat; movers tick at their real change rate on their own layers
- Empty prompt box no longer re-measures every 400ms

## v0.72.2 — 2026-09-13

- No infinite CSS animations: one 2-4 Hz clock drives everything that moves
- Everything holds still while ruri is behind another app
- Music waveform/notes at 15 Hz, audio engine off animation frames

## v0.72.1 — 2026-09-13

- No more 30-second agent progress summaries; an agent's card shows the last thing it did

## v0.72.0 — 2026-09-13

- Subagents (Claude Agent tool, Codex spawn_agent) as live cards in the chat
- The agents panel: each agent's own conversation, live, and the list of all
- Agent logs persisted apart from the chat; stale running agents settle to stopped

## v0.71.2 — 2026-09-13

- The dragon gauges share the thinking indicator's softer ink

## v0.71.1 — 2026-09-13

- The thinking indicator shares the dragon gauges' ink

## v0.71.0 — 2026-09-13

- A folded prompt or reply opens on its own; full exchange opens both
- Opening lands at the top of what opened, not its end
- The whole missing-note backlog is written right after launch

## v0.70.0 — 2026-09-12

- Exchanges above a compaction always shown, folded to their notes as chat
- Small model falls back to the other harness's cheap model when spent
- Missing recall notes backfilled in the background

## v0.69.0 — 2026-09-12

- feat: transcripts split into a live part and a capped append-only history
- feat: /compact collapses the chat; an earlier view shows what came before, folded
- fix: idle reaper spares sessions with background work
- fix: no fallback-font flash at launch
- chore: bundle sweep that sees the running app, make tidy, launch-time cleanup

## v0.68.0 — 2026-09-12

- perf: bridge windows and launched apps close a few seconds after the turn ends, unless taken over
- perf: new-component stars turn on one shared 10 fps clock that stops when unseen
- chore: yagami ^0.8.2 from the registry; make no longer builds a sibling checkout

## v0.67.0 — 2026-09-12

- perf: idle chats' agent processes close after ten minutes and resume on the next prompt
- perf: replies stream a paragraph at a time; chat messages stop re-rendering together
- perf: the music engine only runs while playing and releases the audio device on pause
- perf: Home keeps its newest 50 events; the component star turns three times and stops
- fix: yagami v0.8.2 ends every CLI with its whole process tree

## v0.66.0 — 2026-09-12

- perf: main bundle deduped and minified (4.9 → 2.1 MB), English-only Electron locales (−47 MB), lossless PNG re-deflate
- perf: connect snapshot carries transcript tails; chats load on open (18 MB → 0.5 MB)
- perf: Chromium cache capped and cleared, stale bridge partitions pruned, orphaned uploads swept
- perf: cursor poll only while focused; compact atomic archive writes

## v0.65.1 — 2026-09-10

- Home's close_project replaces remove_project (same behaviour, clearer name)

## v0.65.0 — 2026-09-10

- hide projects without closing them: the hidden fold at the foot of the sidebar
- Home agent tools: new/find/open/hide/unhide/remove/list projects, by name
- find_project scoped to the workspace root, stops inside repos

## v0.64.0 — 2026-09-10

- feat(permissions): the grants as macOS holds them, asked for by hand; reset on update; pictures in replies open the viewer

## v0.63.1 — 2026-09-09

- fix: no pencils in the sidebar; a carried role tag no longer blinks the row; pictures a reply points at by path show up

## v0.63.0 — 2026-09-09

- feat(switcher): tap the right Option key for a search that goes anywhere

## v0.62.0 — 2026-09-09

- feat: rename sessions and projects in the sidebar; carry, fold and rewrite queued prompts; the composer bar folds when it cannot fit
- feat(port): reclaim the port from a ruri that outlived its app; GPT Luna as the small model; the star only favourites
- fix(composer): chips no longer vanish when a line ends flush with the edge

## v0.61.1 — 2026-09-06

- Reverts v0.61.0 (the detached server and the harness updater); the app is one process again

## v0.61.0 — 2026-09-05

- The app and the server are two processes: ⌘Q (or a crash) never takes a session
- A newer app makes the old server step aside once idle; make update interrupts nothing
- Every installed coding CLI is checked hourly and updated the way it was installed

## v0.60.0 — 2026-09-05

- The default model is a role: a third star crowns it; the newest Fable is the floor
- Crowning pins everything that exists to the old default; only new chats and projects move
- Small-tasks and default tags drag between catalog rows
- Dropped turns are always retried; the switch is gone

## v0.59.0 — 2026-09-05

- Result events record which models answered and the turn's prompt-cache reads
- model-switch-test proves switching under a running turn and switching back keeps the cache

## v0.58.0 — 2026-09-05

- Model, effort and permission mode are per chat; the project keeps only what a new chat starts on
- A pick made during a running turn waits for the turn to finish
- Forks keep their source chat's settings

## v0.57.1 — 2026-09-05

- Recall notes that comment on the message instead of compressing it are retried, then dropped for a plain cut

## v0.57.0 — 2026-09-05

- Home is two pages under a tab strip: the agent's chat and the projects board
- Projects page redesigned: spend tiles, live cards first, status pills, no clipping

## v0.56.3 — 2026-09-03

- fix(composer): the box refits itself on a resize, so the marker chips stay on their words instead of vanishing until the next keystroke
- fix(drafts): a draft save the socket dropped goes again on reconnect, bytes and all
- test: bun run chips-test drives the real app through a resize

## v0.56.2 — 2026-09-03

- feat(questions): Enter in the Other box moves to the next question; Shift+Enter is a new line; Enter on the last question sends when everything is answered

## v0.56.1 — 2026-09-03

- fix(questions): the card shows one question at a time again; the strip that leaked past the card's edge is gone, and only the slide is kept

## v0.56.0 — 2026-09-03

- fix(composer): a chip's pill is never cut at the box edge; two chips side by side read as two
- feat(rewind): ruri's own per-prompt file checkpoints — the files go back on every harness, not just Claude
- feat(composer): the command menu — type / and see everything that would actually run

## v0.55.1 — 2026-09-02

- fix(composer): chips shaped by the textarea's own computed style, moved with its scroll, stepping aside on disagreement
- fix(composer): a slash command chips only once whitespace follows it; a space is kept between a chip and a word typed against it
- fix(transcript): selection flags hide once their line reaches the textbox
- fix(pages): Components, Ideas, Skills and Tracker scroll edge to edge
- fix(header): the Skills button is a puzzle piece
- fix(sketch): air between the pad's name and Attach

## v0.55.0 — 2026-09-01

- composer: chips aligned to their words; commands as chips; click opens, hover lights, Backspace removes whole markers; removing an attachment strips its markers; height and caret survive the shell
- sketch pad: text box with fonts and sizes placed by click; saved as drawn; Escape no longer closes it
- transcript: selection flags at each end of a selection, draggable, edge-scrolling
- the bridge: a session sees and drives what it built — hidden browser window over CDP, background desktop apps over CDP or Accessibility, an MCP server for Claude and an HTTP endpoint for every other harness, and a preview strip with take-over

## v0.54.0 — 2026-09-01

- questions: answers persist across navigation; multi-question cards slide, and a picked single-choice answer moves on by itself; a card whose tool call moved on sends answers as a prompt
- prompts: slash commands inside a prompt run first; quoted ones are inert
- composer: attachment markers are chips (hover, drag to move, click to place the caret); a sketch pad with pen, arrows, boxes, ellipses, labels; draw on attached pictures
- home: the board — every project as a live card with its spend, from a per-day ledger; the agent finds projects by name instead of guessing
- chat: fork a conversation at any exchange; import Claude and Codex chats started outside ruri
- catch-up: the brief is written whole from the repo for new projects (stack, how to run, layout, conventions), per project, with a rebuild on the Components page
- fixes: the player opens on the playing track; the ideas badge no longer escapes to the window corner; rewind brings attachments back; session naming no longer fails on task-shaped prompts

## v0.53.1 — 2026-09-01

- The model picker names the version: Opus 5, Fable 5.1, Haiku 4.5

## v0.53.0 — 2026-08-31

- Name everything already in the repo, with screenshots and new-component stars
- The context gauge measures against the window its own model has, not one a harness it no longer runs left behind
- Each limit window says how long until it rolls over
- The model picker marks a 1M model when its ordinary sibling is listed too

## v0.52.2 — 2026-08-30

- A region drawn against the picture's edge closes there instead of looking open-ended

## v0.52.1 — 2026-08-30

- Region drags survive leaving the picture
- The rapid-fire line's right edge sits on the textbox's

## v0.52.0 — 2026-08-30

- No stale frame when switching sessions
- The rapid-fire line carries its own surface and reads clearly

## v0.51.2 — 2026-08-30

- The theme dial is legible at a glance, and dragging it selects nothing

## v0.51.1 — 2026-08-30

- The settings pane scrolls from anywhere in it, not only over the column of settings

## v0.51.0 — 2026-08-29

- The theme schedule is a 24-hour dial, its ring painted in the three themes

## v0.50.1 — 2026-08-29

- Each project's shells open in that project's directory

## v0.50.0 — 2026-08-29

- Settings redone as a normal scrolling page: grouped rows, one scrollbar, uniform alignment

## v0.49.2 — 2026-08-29

- The settings header card actually gets its gap above the theme row

## v0.49.1 — 2026-08-29

- Clicking a component's screenshot opens it; a corner x removes it

## v0.49.0 — 2026-08-29

- The naming card shows the model's screenshot of what it built, kept with the entry

## v0.48.0 — 2026-08-29

- Terminal tabs: as many shells per project as you need, remembered across launches (⌘T, ⌘1–9)
- Window preferences persist: theme, theme clock, unfolded folders, player volume — kept on the machine, with the app's port pinned
- Edge presses on animated buttons land, via pointer capture
- 2.5x less main-thread blocking per session switch; startup bundle 906kB → 570kB
- Room between the settings header and the first row

## v0.47.3 — 2026-08-29

- Rapid fire's controls sit 14px above the textbox, right-aligned with it, instead of level with the dragons' heads
- make install no longer deletes the running app's bundle: the old one is moved aside, so installing an update never kills the session that asked for it

## v0.47.2 — 2026-08-29

- Settings sits 64px below the window's top edge instead of flush against it, and that band drags the window

## v0.47.1 — 2026-08-29

- Opening a session lands at the newest message: only a gesture (or a move upward) can unpin the view, and the switch holds the bottom while the tail settles

## v0.47.0 — 2026-08-29

- Components are named from the chat: the model registers what it built and a card asks what to call it; the manual add box is gone
- mcp__ruri__name_component / mcp__ruri__list_components, with .ruri/components.jsonl for harnesses without ruri's tools
- Click a skill to read its SKILL.md, rendered
- Rapid fire's controls move above the composer, out of the header
- Settings becomes a page instead of a card that could not fit

## v0.46.0 — 2026-08-29

- Ideas: a per-project board nothing writes but you
- Components: your names for parts of the interface, indexed into .ruri/components.md and handed to prompts that name one
- The vault: credentials the model can use without reading — {{handles}} filled at the tool boundary, $RURI_SECRET_* on every harness, values redacted back out of the transcript
- Skills: both scopes listed, installed and removed through bmo, with an off switch ruri invented
- Catch up is no longer a page: it writes itself into .ruri/catchup.md and the session is told it is there
- Rapid fire announces each hand-off with the project's name
- The tracker page loses its misleading X; the header buttons close up

## v0.45.0 — 2026-08-29

- three hero faces are now the titlebar's own hand-cut heads (v3, v6, v8)
- hero circles fit the picture whole and are framed from there, so non-square art can be placed rather than blind-cropped
- art tuner: per-face x/y/zoom fields, arrow nudging, fit/fill, faces first and the raw pages folded away

## v0.44.0 — 2026-08-29

- the art tuner (place, frame, and cut the heads); rewind survives a compaction

## v0.43.0 — 2026-08-29

- windowed transcripts, cached markdown, idle prewarm: 144ms switches become 28ms

## v0.42.0 — 2026-08-29

- catch-up briefs, a shell in the composer, ember mode on a clock, bypass by default, edge-press fix

## v0.41.0 — 2026-08-29

- rapid fire is the chat itself, and the hand-off takes a beat

## v0.40.1 — 2026-08-29

- the usage gauges open on numbers; a failed read retries in seconds

## v0.40.0 — 2026-08-28

- rapid fire walks the chat pages; a patch names its own file, no chip above it

## v0.39.2 — 2026-08-28

- rapid fire opens at the bottom of the exchange, and its questions get the picker

## v0.39.1 — 2026-08-28

- one question at a time, no chip above it

## v0.39.0 — 2026-08-28

- the model reads a file's path where the marker was; you keep the marker

## v0.38.0 — 2026-08-28

- regions numbered across the prompt, marked at the caret

## v0.37.4 — 2026-08-28

- an image preview's click target is the image

## v0.37.3 — 2026-08-28

- a queued prompt edits in the composer, attachments and all

## v0.37.2 — 2026-08-28

- sentences from a harness keep the space between them

## v0.37.1 — 2026-08-28

- harness turns read in order, patches end where they end

## v0.37.0 — 2026-08-28

- gauges, patches, tool names, and rewind on every harness, not just Claude

## v0.36.0 — 2026-08-28

- attachments survive a quit with the draft that holds them

## v0.35.0 — 2026-08-28

- the image viewer covers the window, patches wrap, drafts survive a quit, and rewind finds its prompt

## v0.34.1 — 2026-08-28

- the jump pill sits just above the textbox, whatever the dock's height

## v0.34.0 — 2026-08-28

- the composer floats over the transcript on no background of its own

## v0.33.0 — 2026-08-28

- tracker names outcomes, not clauses

## v0.32.0 — 2026-08-28

- permission modes for agentic harnesses

## v0.31.0 — 2026-08-27

- bigger dragons, labels on the hint line, self-healing context

## v0.30.0 — 2026-08-27

- SVG dragons

## v0.29.0 — 2026-08-27

- inline diffs, no tracker auto-open

## v0.28.0 — 2026-08-27

- read images preview inline

## v0.27.0 — 2026-08-27

- dragon gauges for context, 5h, weekly, and the model-scoped window

## v0.26.0 — 2026-08-27

- hairline compaction tear, AskUserQuestion picker

## v0.25.0 — 2026-08-27

- auto tracker items are bound to the prompt they were split from: edit & rewind removes the discarded prompts' items and the edited prompt re-extracts fresh ones on send

## v0.24.0 — 2026-08-27

- tracker is a strict prompt splitter, fired at send time (fixes requests lost to interrupted turns / continue follow-ups)
- Finish review assembles the fix-it prompt mechanically — no model
- repeat mode is session-only, never persisted

## v0.23.0 — 2026-08-27

- effort dropdown loses the Default entry; unset = xhigh everywhere
- rewind pencil opens the prompt in an editable card; Rewind & send rewinds then dispatches the edit as the next turn

## v0.22.0 — 2026-08-27

- player repeat button: off / loop playlist / loop track
- reasoning-effort switcher in the composer (per project + Home)
- tracker extracts from the user's prompts only
- attachment markers insert without touching typed text
- closing the last session keeps the project folder
- stopped-response line drops the stop-square icon
- yagami 0.6.1: file rewind works (edit-pencil after stop)
- set_model/set_permission_mode now reach live sessions

## v0.21.1 — 2026-08-26

- chore: @justin06lee/yagami ^0.6.0 from npm (file: stopgap removed)

## v0.21.0 — 2026-08-26

- feat: Codex/OpenCode/ACP sessions run their real interactive engines verbatim (yagami 0.6.0 openSession) — own config/sandbox/approvals, tool chips, Allow/Always/Deny cards
- dep: yagami via file:../yagami pending the 0.6.0 npm publish

## v0.20.0 — 2026-08-26

- feat(home): ephemeral chat — wiped at every launch and on navigating away/back (running turns finish first)
- feat(titlebar): the skyline is a full drag region again; hover lifts now ride a main-process cursor poll

## v0.19.0 — 2026-08-26

- feat(models): star a catalog model twice to crown it the small-tasks model (summaries, titles, splitting, tracker); any harness; persisted; RURI_SMALL_MODEL/haiku as fallback
- feat(home): chat header removed on Home — transcript flush under the skyline

## v0.18.0 — 2026-08-26

- feat(home): manager works on ANY harness — non-Claude Home opens sidebar projects via a .ruri/open.jsonl drop file drained at end of turn (kickoff prompts included)
- feat(home): sharper manager prompt (naming projects = open them; never Finder) + RuriDragon personality (Home only)
- composer placeholder is always 'Message ruri…'

## v0.17.0 — 2026-08-26

- feat(models): picker shows bare model names — no harness suffixes, ACP group prefixes stripped
- feat(models): catalog re-probes every installed harness when Settings opens (30s throttle)
- feat(music): note icon constant; analyser waveform sits between title and chevron; floating notes more visible

## v0.16.0 — 2026-08-26

- Account bar under the music player: local user stub + settings gear + connection dot
- Title bar is purely the peek skyline (gear no longer hides behind head five)

## v0.15.3 — 2026-08-26

- Titlebar peeks laid out by hand in the peek tuner (bigger, overlapping, corner to corner)
- Hover actually works in the app (heads exempt from the window-drag region)
- Retouched B/W ruri3, inverting with the theme

## v0.15.2 — 2026-08-26

- Titlebar peeks are the user's own hand-cut PNGs
- Hover = a slight upward lift revealing the face, nothing more

## v0.15.1 — 2026-08-25

- Skyline heads are transparent PNG cutouts peeking over the halftone (no white panels)
- Pops bounded to real art; dark mode inverts ink cutouts, colored art exempt

## v0.15.0 — 2026-08-25

- Peek skyline: five head panels collaged across the title bar, hover pops the face down
- Live music visuals: analyser-fed five-bar waveform + floating notes
- Hero pool rebaked with the second round of editor tuning

## v0.14.0 — 2026-08-25

- Unset model = Fable; the ambiguous 'default' entry is gone everywhere
- Peek piano: hoverable manga-chip filmstrip across the title bar
- Hero pool grows to 13 with the new downloads (editor up for tuning)

## v0.13.1 — 2026-08-25

- Titlebar: peek parade (four heads lined up over the header edge)
- Fable + Codex GPT-5.6-Sol starred out of the box
- Home composer offers any starred model (manager tools stay a Claude perk)
- Dark mode: opaque gray hero ring instead of white bleed-through

## v0.13.0 — 2026-08-25

- Settings: searchable device-wide model catalog; starred models are what the composer picker offers
- Clean model names (no 'default' alias, no parentheticals; provider labels separated)
- Titlebar: centred horns, wordmark removed

## v0.12.2 — 2026-08-25

- Hero pool baked from the user's editor framing; flexing panel dropped (10 variants)
- Model picker fully populated at app launch (Claude + all harnesses), no session required

## v0.12.1 — 2026-08-25

- Titlebar mark: Ruri peeking over the header edge (transparent horns+head crop, dark-mode invert)
- Music play button matches the other ghost controls
- Hero crops loosened (ruri5 promo text fully excluded, ruri2 recomposed)

## v0.12.0 — 2026-08-25

- Sessions on any yagami-driven harness: Codex, OpenCode, Gemini, any ACP agent (provider:model ids in the picker, sandboxed turns with resume)
- Randomized Ruri hero faces (11 cropped variants; per-launch on Home, stable per project)
- Configurable music library path in Settings
- Model/permission dropdowns on the Home composer
- Chrome art unselectable/undraggable; Home row uses a house icon

## v0.11.0 — 2026-08-25

- projects are folders of parallel sessions; each session auto-named by its role after the first turn
- prompt attachments: images/videos with markers, previews, full-size viewer, drag-to-annotate regions sent as crops
- prompt splitter: long messages split into near-verbatim sub-prompts fed one by one (strictly no invented content)

## v0.10.1 — 2026-08-25

- connection dot appears only while reconnecting
- home hero tagline removed
- workspace path is plain text, not a chip

## v0.10.0 — 2026-08-25

- settings modal via the sidebar gear: theme switch + workspace root
- folder groups are one level only (no recursive nesting)
- sidebar can never scroll horizontally

## v0.9.0 — 2026-08-25

- sidebar folder tree (nested, collapsible, persisted)
- starrable projects with a Starred section
- row cards blend into the sidebar

## v0.8.4 — 2026-08-25

- sidebar: Home, then one Projects heading, flat list, roomier rows
- hero: icon/title/composer tightened vertically

## v0.8.3 — 2026-08-25

- unselected sidebar rows get subtle card backgrounds with gaps
- no description under hero titles; no path under the header title
- logo back in the traffic-light-cleared position

## v0.8.2 — 2026-08-25

- centered hero on every fresh session, composer included
- Space Grotesk UI font (bundled)
- ghost dropdown triggers; borderless dark mode; logo hard top-left

## v0.8.1 — 2026-08-25

- model/permission dropdowns live inside a taller composer (menus open upward); header decluttered
- dark mode: borderless — background elevation separates components, hairline edges only, indicators stay white
- face image padded so horn tips clear circular frames

## v0.8.0 — 2026-08-25

- Home workspace-manager agent: the default view is a Claude Code session at the workspace root with MCP tools to open projects and kick their sessions off from one prompt; hero view (face, sup., centered composer, workspace line); Add-project button retired
- dark mode: black/dark-gray surfaces, white ink, gray borders

## v0.7.0 — 2026-08-25

- music player in the sidebar (ported from home): folder-per-playlist library in ~/Music/ruri, two-deck crossfading Web Audio engine, Range-streaming from ruri's own server
- dark mode (inverted manga), persisted toggle
- turn memory: haiku summarizes every prompt/response pair as it finishes; older turns fold to their notes instantly and expand on click; transcripts + summaries + session ids persist across restarts
- feature tracker: auto-extracted per-project checklist of things to test by hand, with notes, manual/background items, and send-to-composer

## v0.6.0 — 2026-08-25

- add-project opens the native macOS folder picker (typed-path fallback in browser dev mode)
- custom manga dropdown components replace native selects
- code-block copy is an icon button; result-line check/cross are SVG
- header status pill removed (redundant with sidebar dots)
- face crop: white headroom above the horn tips

## v0.5.0 — 2026-08-25

- manga theme: monochrome ink-on-paper UI (warm low-blue paper, screentone shading, shape-coded statuses, grayscale highlighting)
- Ruri face mark in sidebar/empty states replacing the kanji
- app icon: horns + top of head in a white manga panel squircle
- RURI_USER_DATA isolation for dev/screenshot runs

## v0.4.0 — 2026-08-25

- sessions migrate to @justin06lee/yagami 0.5.0 AgentSession: terminal parity (CLAUDE.md/skills/hooks/allow-rules now actually load), always-allow with the CLI's suggested rules, per-project model and permission mode, live model switching
- front-end overhaul: markdown transcript with highlighted code + copy buttons, model picker, permission-mode switcher, plan cards, smart autoscroll, lapis design system, token-free fixture mode

## v0.3.1 — 2026-08-19

- README banner: vectorized Ruri Dragon panel (user's screenshot), henri-style frame
- App icon: original dragon-girl mark (lapis bob, ivory horns, gold spark)
- make launch opens /Applications/ruri.app explicitly

## v0.3.0 — 2026-08-18

- feat(desktop): Electron shell — ruri.app, single-port UI+WS, login-shell PATH recovery, warm sessions survive window close
- build: app icon (lapis gem), electron-builder dir target, Makefile (make = build → install → launch)
- refactor(server): importable startServer() with static file serving
- fix(web): stable zustand selectors — production UI crashed on mount (latent since v1)
