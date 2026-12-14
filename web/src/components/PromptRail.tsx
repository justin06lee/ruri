import { useEffect, useRef, useState } from "react";
import { usePresence } from "../lib/presence";

/** One prompt of the chat, as the rail knows it. */
export interface RailPrompt {
  /** The turn it opens (the Exchange's `data-turn`). */
  id: string;
  /** What was asked, for the preview beside its mark. */
  label: string;
}

/**
 * The prompt rail: a compact index at the pane's left edge, one short mark
 * per prompt in the chat, the one being read a little longer. Marks swell
 * toward the pointer; the one under it shows what was asked in a glass
 * card beside it, and a click goes there. caveira's, as its desktop app
 * has it.
 */
export function PromptRail({
  prompts,
  active,
  onJump,
}: {
  prompts: RailPrompt[];
  active?: string | undefined;
  onJump: (id: string) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ index: number; y: number } | undefined>();
  // the preview fades out where it was, with the words it had
  const [last, setLast] = useState(hover);
  if (hover && hover !== last) setLast(hover);
  const { shown, leaving } = usePresence(hover !== undefined, 160);
  const current = active ?? prompts.at(-1)?.id;

  // the mark being read stays in the rail's own view
  useEffect(() => {
    const el = rail.current;
    const line = el?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!el || !line) return;
    if (line.offsetTop < el.scrollTop) el.scrollTop = line.offsetTop;
    if (line.offsetTop + line.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = line.offsetTop + line.offsetHeight - el.clientHeight;
  }, [current, prompts.length]);

  // one prompt is nowhere to jump to
  if (prompts.length < 2) return null;
  const show = (index: number, line: HTMLElement) => {
    const track = rail.current;
    const raw = line.offsetTop - (track?.scrollTop ?? 0) + line.offsetHeight / 2;
    const maxH = track?.clientHeight ?? 0;
    // Keep the tooltip vertically bounded so top/bottom marks never clip it.
    const y = maxH > 56 ? Math.min(Math.max(raw, 28), maxH - 28) : raw;
    setHover({ index, y });
  };
  const preview = last ? prompts[last.index] : undefined;

  return (
    <nav className="prompt-rail" aria-label="Jump to a prompt" onPointerLeave={() => setHover(undefined)}>
      <div className="prompt-rail-track" ref={rail} onScroll={() => setHover(undefined)}>
        {prompts.map((prompt, i) => {
          const distance = hover ? Math.abs(i - hover.index) : Infinity;
          return (
            <button
              key={prompt.id}
              type="button"
              className={`prompt-rail-mark${distance === 0 ? " hot" : distance <= 2 ? ` near-${distance}` : ""}`}
              aria-label={prompt.label}
              aria-current={prompt.id === current ? "location" : undefined}
              tabIndex={prompt.id === current ? 0 : -1}
              onPointerEnter={(event) => show(i, event.currentTarget)}
              onFocus={(event) => show(i, event.currentTarget)}
              onBlur={() => setHover(undefined)}
              onClick={() => onJump(prompt.id)}
              onKeyDown={(event) => {
                const index =
                  event.key === "ArrowUp"
                    ? i - 1
                    : event.key === "ArrowDown"
                      ? i + 1
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? prompts.length - 1
                          : null;
                if (event.key === "Escape") setHover(undefined);
                if (index === null) return;
                event.preventDefault();
                rail.current?.querySelectorAll<HTMLButtonElement>("button")[index]?.focus();
              }}
            >
              <span />
            </button>
          );
        })}
      </div>
      {shown && preview && last && (
        <div
          className={`prompt-rail-preview${leaving ? " leaving" : ""}`}
          aria-hidden="true"
          style={{ top: last.y }}
        >
          <span className="prompt-rail-preview-text">{preview.label}</span>
        </div>
      )}
    </nav>
  );
}
