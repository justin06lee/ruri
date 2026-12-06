import { useEffect, useState } from "react";

/**
 * Something that animates out as well as in: shown while `open`, and for
 * `ms` after it closes, with `leaving` set for that stretch so its styles
 * can play the way out. Nothing snaps away mid-frame.
 */
export function usePresence(open: boolean, ms = 160): { shown: boolean; leaving: boolean } {
  const [lingering, setLingering] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  // closing: keep it a moment longer (state set while rendering, as React
  // allows for a value derived from the previous render's)
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setLingering(true);
  }
  useEffect(() => {
    if (open || !lingering) return;
    const done = setTimeout(() => setLingering(false), ms);
    return () => clearTimeout(done);
  }, [open, lingering, ms]);
  return { shown: open || lingering, leaving: !open && lingering };
}
