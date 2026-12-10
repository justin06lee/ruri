/**
 * The window's painting (the burning mountains, in the dark themes)
 * belongs to the top of a chat: it rides up with the conversation as it
 * scrolls, so a chat begins under it and runs on into the black. The
 * transcript says how far it has scrolled (ChatPane.tsx); anywhere else
 * (an empty chat, Settings) the painting is at rest. caveira's, as its
 * desktop app has it.
 *
 * It is moved by setting the one element's transform, not through React
 * or a CSS variable on the app, so a scroll costs a composited move and no
 * style work over the whole window.
 */
let painting: HTMLElement | null = null;

export function backdropRef(el: HTMLDivElement | null): void {
  painting = el;
}

/** Past this the painting is long gone above the window. */
const GONE = 4000;

export function scrollBackdrop(y: number): void {
  if (!painting) return;
  const by = Math.min(Math.max(0, Math.round(y)), GONE);
  painting.style.transform = by ? `translate3d(0, ${-by}px, 0)` : "";
}
