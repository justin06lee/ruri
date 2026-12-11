# Harness integration

How sessions on non-Claude harnesses — Google Antigravity (`agy acp`), Codex, OpenCode, Gemini, any ACP agent — reach parity with Claude sessions, through [`@justin06lee/yagami`](https://github.com/justin06lee/yagami)'s provider layer. yagami owns the wire contracts of each harness; ruri consumes provider-neutral events and typed requests (`server/sessions.ts`, `ProviderAgentSession` over yagami's `openSession`, with `ProviderTurnSession` as the fallback for providers without an agentic session layer).

## First-class Antigravity & session-MCP parity

- **Native Streamable HTTP MCP for every session-MCP harness** (`server/ruriMcp.ts`): `/ruri-mcp/<chatId>` and `/bridge-mcp/<chatId>` (beside `/desk-mcp/<chatId>`) serve the exact same tool definitions, Zod schemas, inline base64 PNG screenshots, and wait slices that Claude receives in-process — eliminating shell `curl` fallbacks and sandbox network failures on Google Antigravity (`agy acp`), Codex, and HTTP-MCP ACP agents.
- **Native system prompt append**: Antigravity advertises `_meta.antigravity.systemPrompt.append`; yagami passes ruri's briefing natively on `newSession`/`resumeSession` instead of stuffing `<system>` blocks into the first user message. Non-native ACP harnesses only inject `<system>` once on a fresh session, never after a reap-and-resume.
- **Exact context window & live occupancy**: ACP `usage_update` (`used`, `size`) streams live `context` events and authoritative `contextTokens`/`contextWindow` on `done` (avoiding cumulative multi-tool token inflation), and `listModels()` captures reported context sizes upfront (`1,048,576` for Gemini 4 Neon). Auto-compaction reserves `100k` at the top of 1M windows for Antigravity just as it does for Claude.
- **Modes, uploads, and reactive wakeups**: `ruri` maps permission modes onto Antigravity's `default` / `accept-edits` / `auto` / `plan` + `--dangerously-skip-permissions`, passes `--add-dir ~/.config/ruri/uploads` so native multimodal `read_file` can inspect attached videos/PDFs/audio across workspace boundaries, tracks async subagent/workflow launches (`invoke_subagent`, `run_workflow`, `swarm`) so the idle reaper won't kill running background work, and routes unsolicited post-turn ACP events through `onEvent`.
- **Ecosystem parity**: `server/integrations.ts` (`agy mcp` / `agy plugin`), `server/skills.ts` (`.agents/skills` & `~/.gemini/antigravity/skills`), `server/updater.ts` (`agy update` & Homebrew Caskroom version reading), `web/src/lib/marks.ts`, and `server/sessions.ts` diffs/tool aliases for Antigravity's PascalCase `read_file`/`edit_file`/`write_file` inputs.

## Codex app-server memo (September 5, 2026)

A dated record of the Codex integration as it was verified. Model names, test counts and the build state below are as of that date; the packaged app has since been signed with a local identity (`docs/permissions.md`).

Verified September 5, 2026. This work uses the installed Codex app-server through Yagami, preserving the user's CLI configuration and available model catalog. It adds no agent skills or instruction packs.

### Research and implementation

The [official app-server protocol](https://learn.chatgpt.com/docs/app-server) defines native questions, MCP elicitation, live plans, reasoning deltas, request resolution and exact thread forks. Yagami owns those wire contracts; Ruri consumes provider-neutral events and typed requests.

The [Astra guidance](https://developers.openai.com/api/docs/guides/latest-model) emphasizes task continuity, calibrated verification, and deliberate delegation. Those goals support preserving native conversation history and observable tool progress. They do not justify replacing the user's model, forcing maximum effort, or enabling extra agents globally. Model names and supported efforts continue to come from each installed harness.

- Native questions and MCP/ACP forms reach the question card. Option values, booleans, integers, optional fields, defaults and bounds survive the round-trip. Secret answers use password inputs and are absent from transcript events.
- Provider plans update one durable transcript event per turn. Provider item IDs cannot overwrite Ruri's event ID. Codex's completed proposed-plan document is also retained.
- Visible prompts explicitly identify the model payload sent underneath them, including split prompts, so native turn IDs attach to the correct exchange.
- Codex forks and rewinds retain real thread context. Rewinds independently take the discarded turns back out of the files and the repository from Ruri's own checkpoints when available. Unsupported providers and retired conversations use the existing compaction brief fallback.
- Reasoning summaries update live progress as they stream. Yagami fills missing completed-summary text without counting the deltas twice.
- Concurrent cold sends are rejected. Host input and approval requests are cancelled when the server resolves them or the turn stops. A failed resume reports an error instead of silently starting an empty conversation. Ruri retires a failed connection before retrying with the saved session ID.

### Verification

Yagami: 177 tests, typecheck and package build pass. Six new regression tests cover reasoning deltas, failed resume, cold-send concurrency, interruption, authoritative plan items and server-resolved requests.

Ruri: typecheck, production macOS app build, provider event integration, command parsing and file-checkpoint checks pass. A real Codex turn edited a temporary repository and rewound its files through Ruri. A separate real native fork retained a codeword from the exact source turn in a distinct thread. Browser checks cover masked secret input, integer validation, defaults, live plans and model-reported effort choices.

The packaged macOS app also boots with an isolated profile and advances native question cards correctly. The provider-event script retains regression coverage for required/optional answers, integer bounds, invalid numeric values, exact boolean and option values, single-answer cardinality and string lengths. The macOS build is unsigned; distribution signing remains separate.

During packaged-app automation, Electron logged a `sandboxed_renderer.bundle.js` startup error (`binding.startupData` was null). The question navigation and model effort controls remained functional. Its cause is unverified; this was not a clean-console check.

### Dependency and release

Ruri takes Yagami from the registry (`^0.8.2`); the packaged app bundles it and needs nothing else at runtime. For work on both at once, point the dependency at `file:../yagami` temporarily and build the sibling first, then return to the registry once the Yagami change is published.

The checks validate integration and reliability, not a measured increase in model intelligence or a universal performance optimum. No global model, reasoning, permission or delegation defaults were changed.
