import { memo, useMemo } from "react";
import type { TranscriptEvent } from "../../../shared/protocol";
import { changedFiles, useCodePanel } from "../lib/codePanel";

/**
 * The files a turn changed, closing it: how many and by how much, then a
 * row per file that opens it in the code sidebar (CodePanel.tsx). Nothing
 * for a turn that changed none, or one still at work. caveira's, as its
 * desktop app has it.
 */
export const ChangesCard = memo(function ChangesCard({
  events,
  channelId,
}: {
  events: readonly TranscriptEvent[];
  channelId: string;
}) {
  const done = events.some((event) => event.kind === "result");
  const files = useMemo(() => (done ? changedFiles(events) : []), [events, done]);
  const show = useCodePanel((s) => s.show);
  const open = useCodePanel((s) => (s.showing?.channelId === channelId ? s.showing.file.path : undefined));
  if (!files.length) return null;
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const removed = files.reduce((sum, file) => sum + file.removed, 0);
  return (
    <div className="changes">
      <div className="changes-head">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5M9 15h6M12 12v6" />
        </svg>
        <span className="changes-title">
          Changed {files.length} {files.length === 1 ? "file" : "files"}
        </span>
        <span className="diff-added">+{added}</span>
        <span className="diff-removed">−{removed}</span>
        <button
          type="button"
          className="changes-inspect"
          title="Inspect turn changes in the sidebar"
          aria-label="Inspect turn changes"
          onClick={() => show(channelId, files[0]!, files)}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M14 4v16" />
          </svg>
        </button>
      </div>
      {files.map((file) => (
        <button
          key={file.path}
          className={`changes-file${open === file.path ? " open" : ""}`}
          title={`Open ${file.path} in the sidebar`}
          onClick={() => show(channelId, file, files)}
        >
          <span className="changes-path">{file.path}</span>
          {file.created ? (
            <span className="changes-note">
              created · {file.added} {file.added === 1 ? "line" : "lines"}
            </span>
          ) : (
            <>
              <span className="diff-added">+{file.added}</span>
              <span className="diff-removed">−{file.removed}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
});
