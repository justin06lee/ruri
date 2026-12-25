import type { TranscriptEvent } from "../../../shared/protocol";

/**
 * What a turn shows of its steps.
 *
 * Most turns are a few dozen events and are shown whole. One left to work
 * overnight is not: fifteen thousand tool calls in a single turn, every one
 * a row with its patch in it, was a million elements on the page, and
 * scrolling up into it stalled the window or took it down. Nobody reads
 * them one by one, so a long run of tool calls shows its last few and a
 * line that opens the rest, a stretch at a time. What was said between
 * them always shows.
 */

/** A run this long or shorter is shown whole. */
export const RUN_WHOLE = 40;
/** How many of a longer run's newest steps show. */
export const RUN_TAIL = 10;
/** How many more a click opens. */
export const RUN_MORE = 100;
/** While a run is still going its steps fold away this many at a time, not
 *  one by one as each new one arrives under a reader. */
const LIVE_BLOCK = 50;

export type Piece =
  | { kind: "event"; event: TranscriptEvent }
  | { kind: "run"; id: string; events: TranscriptEvent[]; live: boolean };

/** Whether an event is one of the steps a run is made of. An agent's or a
 *  script's card is not: it goes on moving, and is there to be opened. */
const isStep = (event: TranscriptEvent) => event.kind === "tool" && !event.agent;

/** A turn's events, with its long runs of steps gathered. `live`: the turn
 *  is still going, so its last run may be too. */
export function pieces(events: readonly TranscriptEvent[], live: boolean): Piece[] {
  const out: Piece[] = [];
  for (let at = 0; at < events.length;) {
    let end = at;
    while (end < events.length && isStep(events[end]!)) end += 1;
    if (end - at > RUN_WHOLE) {
      const run = events.slice(at, end);
      out.push({ kind: "run", id: run[0]!.id, events: run, live: live && end === events.length });
      at = end;
      continue;
    }
    // a short run, or whatever ended it
    for (end = Math.max(end, at + 1); at < end; at++) out.push({ kind: "event", event: events[at]! });
  }
  return out;
}

/** How many of a run's oldest steps are put away, with `opened` of them
 *  asked for. */
export function hiddenSteps(length: number, live: boolean, opened: number): number {
  const past = length - RUN_TAIL;
  return Math.max(0, (live ? Math.floor(past / LIVE_BLOCK) * LIVE_BLOCK : past) - opened);
}
