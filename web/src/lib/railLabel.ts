/** A prompt's words cut to what the prompt rail's preview holds
 *  (components/PromptRail.tsx). */
export function railLabel(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "Prompt";
  return flat.length > 220 ? `${flat.slice(0, 219)}…` : flat;
}
