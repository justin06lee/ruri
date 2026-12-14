/**
 * Clean human-readable prompt text for previews, tooltips, and titles.
 *
 * Prompts stored in transcripts or imported from CLIs can carry injected
 * harness wrappers — `<ruri:context>…</ruri:context>`, `<ruri:part>…</ruri:part>`,
 * `<system-reminder>…</system-reminder>`, `<compacted-history>…</compacted-history>`,
 * `<ide_opened_file>…</ide_opened_file>`, and the like. Previews should show
 * only what was actually asked, clipped on a clean word boundary.
 */

/** Harness wrapper tags whose entire block (opening tag through closing tag)
 *  is never user prose and should be stripped wherever it appears. */
const DROP_BLOCKS =
  /<(ruri:(?!message\b|answer\b)[a-z0-9_-]+|system-reminder|compacted-history|handoff-note|command-name|command-args|command-message|local-command-stdout|local-command-caveat|ide_opened_file|ide_selection|context_summary|additional_metadata|environment_context|turn_context|user_instructions)(?:\s[^>]*)?>[\s\S]*?<\/\1>\s*/gi;

/** Any remaining `<ruri:…>…</ruri:…>` block (such as peer messages). */
const RURI_ANY_BLOCK = /<(ruri:[a-z0-9_-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>\s*/gi;

/** Wrapper tags whose inner body IS the user's request (unwrap, keep content). */
const UNWRAP_TAGS = /<\/?(?:USER_REQUEST|user_request)(?:\s[^>]*)?>/g;

/** Unclosed `<ruri:…>` tail (e.g. if a prompt was already truncated mid-tag). */
const UNCLOSED_RURI = /<ruri:[a-z0-9_-]+(?:\s[^>]*)?>[\s\S]*$/i;

/** Leading generic harness block `<tag>…</tag>` before the user's words. */
const LEADING_TAG_BLOCK = /^<([a-z][\w:-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1>\s*/i;

/**
 * Strip injected `<ruri:…>` and harness wrapper blocks from a prompt so only
 * the human-readable message remains.
 *
 * If stripping every `<ruri:…>` block leaves nothing behind (for example, an
 * inter-agent message wrapped in `<ruri:message>…</ruri:message>`), the inner
 * text of `<ruri:message>` / `<ruri:answer>` is kept cleanly without tags.
 */
export function stripPromptTags(text: string): string {
  let cleaned = text.replace(DROP_BLOCKS, "").replace(UNWRAP_TAGS, "");

  // Remove `<ruri:message>` / `<ruri:answer>` blocks when user prose exists
  // alongside them, or unwrap their inner words when they are the whole prompt.
  const withoutAllRuri = cleaned.replace(RURI_ANY_BLOCK, "").replace(UNCLOSED_RURI, "").trim();
  if (withoutAllRuri) {
    cleaned = withoutAllRuri;
  } else {
    cleaned = cleaned
      .replace(RURI_ANY_BLOCK, (_match, _tag: string, inner: string) => `${inner.trim()} `)
      .replace(UNCLOSED_RURI, "")
      .trim();
  }

  // Strip any other leading `<tag>…</tag>` harness envelope blocks.
  for (;;) {
    const match = LEADING_TAG_BLOCK.exec(cleaned);
    if (!match) break;
    cleaned = cleaned.slice(match[0].length).trimStart();
  }

  return cleaned.trim();
}

/**
 * Flatten cleaned prompt text to one line and clip to at most `max` chars,
 * preferring a clean word boundary over cutting a word in half.
 */
export function clipPrompt(text: string, max: number, fallback = ""): string {
  const flat = stripPromptTags(text).replace(/\s+/g, " ").trim();
  if (!flat) return fallback;
  if (flat.length <= max) return flat;

  const limit = Math.max(1, max - 1);
  let cut = flat.slice(0, limit);
  const next = flat[limit];
  if (next && !/\s/.test(next)) {
    const space = cut.lastIndexOf(" ");
    if (space >= Math.floor(limit * 0.55)) {
      cut = cut.slice(0, space);
    }
  }
  cut = cut.replace(/[\s,;:–—-]+$/u, "").trimEnd();
  return `${cut || flat.slice(0, limit).trimEnd()}…`;
}
