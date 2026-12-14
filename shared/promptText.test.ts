import { describe, expect, test } from "bun:test";
import { clipPrompt, stripPromptTags } from "./promptText.js";

describe("stripPromptTags", () => {
  test("removes leading <ruri:context> tag before user words", () => {
    const raw =
      "<ruri:context>160k of 1M tokens used (16%). Your first compaction notice comes at 500k, 340k from here.</ruri:context>\nmake the tooltip look better";
    expect(stripPromptTags(raw)).toBe("make the tooltip look better");
  });

  test("removes embedded and trailing <ruri:*> blocks", () => {
    const raw =
      "Check this card <ruri:part>web/src/components/PromptRail.tsx</ruri:part> and fix it <ruri:midna>note</ruri:midna>";
    expect(stripPromptTags(raw)).toBe("Check this card and fix it");
  });

  test("strips harness wrappers like <system-reminder>, <compacted-history>, <command-name>", () => {
    const raw =
      "<system-reminder>ignore me</system-reminder>\n<command-name>/clear</command-name>\n<ide_opened_file>foo.ts</ide_opened_file>\nActual user prompt";
    expect(stripPromptTags(raw)).toBe("Actual user prompt");
  });

  test("unwraps <USER_REQUEST> while dropping <ADDITIONAL_METADATA>", () => {
    const raw =
      "<USER_REQUEST>\n<ruri:context>49k of 1.05M</ruri:context>\nMake it liquid glass\n</USER_REQUEST>\n<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>";
    expect(stripPromptTags(raw)).toBe("Make it liquid glass");
  });

  test("unwraps <ruri:message> body when it is the entire prompt", () => {
    const raw =
      '<ruri:context>10k of 1M</ruri:context>\n<ruri:message from="caveira" agent="0b115eab">\nFix the tooltip please\n</ruri:message>';
    expect(stripPromptTags(raw)).toBe("Fix the tooltip please");
  });

  test("returns empty string when nothing human-readable remains", () => {
    expect(stripPromptTags("<ruri:context>50k of 1M</ruri:context>")).toBe("");
  });
});

describe("clipPrompt", () => {
  test("clips on a word boundary instead of mid-word", () => {
    const text = "make the prompt rail preview tooltip look crisp and stop cutting through words";
    const clipped = clipPrompt(text, 68);
    expect(clipped).toBe("make the prompt rail preview tooltip look crisp and stop cutting…");
    expect(clipped.length).toBeLessThanOrEqual(68);
  });

  test("uses fallback when text is only harness tags", () => {
    expect(clipPrompt("<ruri:context>160k</ruri:context>", 120, "Prompt")).toBe("Prompt");
  });
});
