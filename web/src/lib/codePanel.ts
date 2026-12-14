import { create } from "zustand";
import type { FileDiff, TranscriptEvent } from "../../../shared/protocol";

/** One file a turn changed: every patch the turn made to it, in order. */
export interface ChangedFile {
  path: string;
  added: number;
  removed: number;
  /** The turn made the file. */
  created: boolean;
  diffs: FileDiff[];
}

/** The files a turn's tools changed, in the order they were first touched. */
export function changedFiles(events: readonly TranscriptEvent[]): ChangedFile[] {
  const files = new Map<string, ChangedFile>();
  for (const event of events) {
    if (event.kind !== "tool" || !event.diff) continue;
    const diff = event.diff;
    const file = files.get(diff.path);
    if (file) {
      file.added += diff.added;
      file.removed += diff.removed;
      file.diffs.push(diff);
    } else {
      files.set(diff.path, {
        path: diff.path,
        added: diff.added,
        removed: diff.removed,
        created: diff.created === true,
        diffs: [diff],
      });
    }
  }
  return [...files.values()];
}

/** The code sidebar (components/CodePanel.tsx): the file it shows and the
 *  rest of the turn's changed files, of the chat it was opened from, or
 *  nothing while it is shut. */
export const useCodePanel = create<{
  showing: { channelId: string; file: ChangedFile; files: ChangedFile[] } | null;
  show(channelId: string, file: ChangedFile, files?: ChangedFile[]): void;
  pick(path: string): void;
  close(): void;
}>((set) => ({
  showing: null,
  show: (channelId, file, files) =>
    set({ showing: { channelId, file, files: files?.length ? files : [file] } }),
  pick: (path) =>
    set((state) => {
      if (!state.showing) return state;
      const found = state.showing.files.find((f) => f.path === path);
      return found ? { showing: { ...state.showing, file: found } } : state;
    }),
  close: () => set({ showing: null }),
}));
