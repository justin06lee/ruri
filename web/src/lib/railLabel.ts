import { clipPrompt } from "../../../shared/promptText";

/** A prompt's words cleaned of injected `<ruri:…>` / harness wrappers and
 *  clipped on a word boundary for the prompt rail's tooltip
 *  (components/PromptRail.tsx). */
export function railLabel(text: string): string {
  return clipPrompt(text, 160, "Prompt");
}
