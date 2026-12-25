import { memo, useMemo, useState, type ReactNode } from "react";
import type { TranscriptEvent } from "../../../shared/protocol";
import { hiddenSteps, pieces, RUN_MORE } from "../lib/steps";
import { Icon } from "./chat/Icon";

/** A turn's events as they are drawn: each as itself, and a long run of
 *  tool calls as its newest few under a line that opens the ones before
 *  (lib/steps.ts says why). */
export const Steps = memo(function Steps({
  events,
  live,
  view,
}: {
  events: readonly TranscriptEvent[];
  /** The turn is still going. */
  live: boolean;
  view: (event: TranscriptEvent) => ReactNode;
}) {
  const drawn = useMemo(() => pieces(events, live), [events, live]);
  return drawn.map((piece) =>
    piece.kind === "event" ? (
      view(piece.event)
    ) : (
      <Run key={`run-${piece.id}`} events={piece.events} live={piece.live} view={view} />
    ),
  );
});

function Run({
  events,
  live,
  view,
}: {
  events: TranscriptEvent[];
  live: boolean;
  view: (event: TranscriptEvent) => ReactNode;
}) {
  const [opened, setOpened] = useState(0);
  const hidden = hiddenSteps(events.length, live, opened);
  const more = Math.min(RUN_MORE, hidden);
  return (
    <>
      {hidden > 0 && (
        <button
          type="button"
          className="folded-open"
          title={more < hidden ? `Show the ${more} steps before these` : "Show the steps before these"}
          onClick={() => setOpened(opened + RUN_MORE)}
        >
          <Icon d="M6 15l6-6 6 6" />
          {`${hidden.toLocaleString("en-US")} earlier ${hidden === 1 ? "step" : "steps"}`}
        </button>
      )}
      {events.slice(hidden).map(view)}
    </>
  );
}
