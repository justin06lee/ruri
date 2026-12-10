import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HOME_ID, MODEL_IMAGE_TYPES, type AttachmentUpload, type Project } from "../../../shared/protocol";
import { fileToBase64 } from "../lib/files";
import { keepLocal } from "../lib/localFiles";
import { heicAsJpeg, isHeicFile } from "../pictures";
import {
  clearComposerDraft,
  composerDrafts,
  quietBump,
  send,
  sendPrompt,
  setComposerDraft,
  showError,
  stopTurn,
  useRuri,
} from "../store";
import { tooBigNotice, useConfirm } from "./Confirm";
import {
  AttachmentStrip,
  cropRegion,
  drawAsPng,
  fileKind,
  Viewer,
  type ComposerAttachment,
  type Region,
} from "./Attachments";
import { CommandMenu, commandPrefix } from "./CommandMenu";
import { DragonGauges } from "./Dragon";
import { MarkerMirror } from "./Markers";
import {
  backspaceHits,
  findMarkers,
  holdMarkers,
  holdMarkersAt,
  markerSpan,
  markerText,
  releaseMarkers,
  removeMarker,
  snapSelection,
  stripMarkers,
  type Marker,
} from "../lib/markers";
import { SessionControls } from "./SessionControls";
import type { SketchBackground } from "./Sketch";
import { Icon } from "./chat/Icon";
import { NO_QUEUED } from "./chat/empty";
import { MOD } from "../lib/keys";

/** The bar's flex gap, plus a little air, in the fold measurement. */
const BAR_GAP = 14;

/**
 * The composer's lesser buttons behind one, for a box too narrow to show
 * them all: the shell and the sketch pad. Send stays out, and
 * so does stop — those are the ones a hand reaches for.
 */
function MoreActions({
  shell,
  onShell,
  onSketch,
}: {
  /** The shell pane is open: the same item puts it away. */
  shell: boolean;
  onShell(): void;
  onSketch?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const pick = (fn?: () => void) => () => {
    setOpen(false);
    fn?.();
  };
  return (
    <div className="more-actions" ref={ref}>
      <button className={`more ${open ? "active" : ""}`} title="More" onClick={() => setOpen(!open)}>
        <svg className="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open && (
        <div className="dropdown-menu up more-menu" role="menu">
          <button className="dropdown-item" role="menuitem" onClick={pick(onShell)}>
            <Icon d="M4 17l6-6-6-6M12 19h8" />
            {shell ? "Put the shell away" : "Shell"}
          </button>
          {onSketch && (
            <button className="dropdown-item" role="menuitem" onClick={pick(onSketch)}>
              <Icon d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
              Draw
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** How long Enter is held, while a turn runs, before the prompt cuts in —
 *  stops the turn and goes in its place — rather than queueing behind it.
 *  Long enough that no ordinary press gets there; the ring on the send
 *  button fills over exactly this long. */
export const CUT_IN_HOLD_MS = 600;

/** The composer's files as the wire takes them: the bytes, a PNG of a
 *  picture the model would not take as it is, and each drawn region cut
 *  out as a picture of its own. */
function encodeUploads(files: ComposerAttachment[]): Promise<AttachmentUpload[]> {
  return Promise.all(
    files.map(async (att) => {
      // a picture the model would not take as it is goes with a PNG of it
      const picture =
        att.kind === "image" && !MODEL_IMAGE_TYPES.includes(att.mediaType)
          ? await drawAsPng(att.objectUrl, att.mediaType)
          : null;
      return {
        id: att.id,
        kind: att.kind,
        mediaType: att.mediaType,
        name: att.name,
        n: att.n,
        data: await fileToBase64(att.file),
        ...(picture ? { picture } : {}),
        ...(att.regions.length
          ? {
              regions: await Promise.all(
                att.regions.map(async (region) => ({
                  n: region.n,
                  data: await cropRegion(att.objectUrl, region),
                  mediaType: "image/png",
                  rect: { x: region.x, y: region.y, w: region.w, h: region.h },
                })),
              ),
            }
          : {}),
      };
    }),
  );
}

export function Composer({
  channelId,
  project,
  busy,
  onSent,
  onSketch,
}: {
  /** The session (or Home) this composer sends to. */
  channelId: string;
  project: Project;
  busy: boolean;
  /** Fires right after a prompt goes out (rapid fire advances on it). */
  onSent?: () => void;
  /** Open the sketch pad — blank, or on one of the attached pictures. */
  onSketch?: (background?: SketchBackground) => void;
}) {
  const projectId = channelId;
  const saved = composerDrafts.get(channelId);
  const [text, setText] = useState(holdMarkers(saved?.text ?? ""));
  const [atts, setAtts] = useState<ComposerAttachment[]>(saved?.atts ?? []);
  const [viewing, setViewing] = useState<string | null>(null);
  /** The attachment whose chip the pointer is over — lit in the strip, so
   *  a chip and its thumbnail read as one thing. */
  const [hot, setHot] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  /** The shell pane is open under this chat (ChatPane puts it there, a
   *  split at the foot of the pane): the `>_` button opens it and puts it
   *  away, and the box goes on being a box either way. */
  const shell = useRuri((s) => s.shellOpen[channelId] === true);
  const setShellOpen = useRuri((s) => s.setShellOpen);
  const counter = useRef(saved?.counter ?? { image: 0, video: 0, file: 0, region: 0 });
  /** Where the caret was last seen in the prompt — a marker drawn in the
   *  viewer lands there, since the textarea lost focus to the overlay. */
  const caretRef = useRef(0);
  /** How the caret last moved — a key steps it through a tag, a click puts
   *  it at the tag's nearer edge — and where it stood before. */
  const navRef = useRef<"key" | "mouse">("mouse");
  const lastCaret = useRef<number | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** The slash word the caret sits in, which is what opens the command
   *  menu — null when it is nowhere near one, or when Escape put it away
   *  until the word changes. */
  const [slash, setSlash] = useState<{ at: number; word: string } | null>(null);
  const dismissed = useRef<string | null>(null);
  /** The menu's own handler for the keys it owns while it is open. */
  const menuKey = useRef<((key: string) => boolean) | null>(null);
  const draftBump = useRuri((s) => s.draftBumps[channelId] ?? 0);
  const bumpSeen = useRef(draftBump);
  /** The queued prompt this box is rewriting, if any: sending puts it back
   *  in line rather than queueing a new one. */
  const editing = useRuri((s) => (s.queued[channelId] ?? NO_QUEUED).find((item) => item.editing));
  /** The stop was pressed and the turn has not stopped yet. */
  const stopping = useRuri((s) => s.stopping[channelId] === true);
  // the words in an empty box, as caveira's: what Enter will do here
  const spoken = useRuri((s) => (s.transcripts[channelId]?.length ?? 0) > 0);
  const barRef = useRef<HTMLDivElement>(null);
  /** Too narrow for three pickers and four buttons in a row: the pickers
   *  fold into one and the buttons behind a ⋯, leaving send (and stop). */
  const [compact, setCompact] = useState(false);
  /** What the unfolded bar needs, as last measured while unfolded — the
   *  folded bar is judged against that, since it cannot measure itself. */
  const need = useRef(0);
  const look = useCallback(() => {
    const bar = barRef.current;
    if (!bar) return;
    if (!bar.querySelector(".dropdown.combo, .more-actions")) {
      const controls = bar.querySelector<HTMLElement>(".composer-controls");
      const actions = bar.querySelector<HTMLElement>(".composer-actions");
      need.current = (controls?.offsetWidth ?? 0) + (actions?.offsetWidth ?? 0) + BAR_GAP;
    }
    setCompact(bar.clientWidth < need.current);
  }, []);
  // Whenever the bar, or what is in it, is laid out again: a label
  // changes, stop comes and goes, the window is resized. The parts are
  // other elements once the bar folds, so they are found again then.
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const observer = new ResizeObserver(look);
    observer.observe(bar);
    for (const part of bar.querySelectorAll(".composer-controls, .composer-actions")) {
      observer.observe(part);
    }
    look();
    return () => observer.disconnect();
  }, [look, compact]);

  // Every keystroke and attachment change lands in the per-channel draft —
  // and on disk, so a half-written prompt is still there after a ⌘Q.
  useEffect(() => {
    setComposerDraft(channelId, { text, atts, counter: counter.current });
  }, [channelId, text, atts]);

  /** Attach files; `at` places the [markers] at that text index (a drop's
   *  caret position or the paste caret) instead of the end. */
  const { confirm: ask, card } = useConfirm();
  const addFiles = (given: FileList | File[], at?: number) => {
    // copied now: a file input's list empties when the input is cleared
    const picked = [...given];
    const tooBig = picked.filter((file) => file.size > 25 * 1024 * 1024);
    if (tooBig.length) void ask(tooBigNotice(tooBig));
    const files = picked.filter((file) => !tooBig.includes(file));
    // A HEIC (an iPhone photo) is a picture this window cannot draw and the
    // model will not take: it is attached as the JPEG of it, which takes a
    // moment to come back. Anything else is attached at once, as ever.
    if (!files.some(isHeicFile)) return attach(files, at);
    void Promise.all(
      files.map(async (file) => (isHeicFile(file) ? ((await heicAsJpeg(file)) ?? file) : file)),
    ).then((ready) => attach(ready, at));
  };
  const attach = (files: File[], at?: number) => {
    const added: ComposerAttachment[] = [];
    for (const file of files) {
      const kind = fileKind(file);
      const n = ++counter.current[kind];
      added.push({
        id: crypto.randomUUID(),
        file,
        kind,
        mediaType: file.type || "application/octet-stream",
        name: file.name,
        n,
        objectUrl: URL.createObjectURL(file),
        regions: [],
      });
    }
    if (added.length === 0) return;
    setAtts((prev) => [...prev, ...added]);
    insertMarkers(added.map((a) => markerText(a.kind, a.n)).join(" "), at);
    // the caret goes on past the tags and their space, not to the end
    requestAnimationFrame(() => placeCaret(caretRef.current));
  };

  /** Drop marker text into the prompt at `at` (the end when unset), leaving
   *  the prompt's own text — trailing newlines included — untouched: only
   *  the spaces around the marker, so typing never sticks to a "]" or "[". */
  const insertMarkers = (markers: string, at?: number) => {
    setText((prev) => {
      const idx = at === undefined ? prev.length : Math.min(at, prev.length);
      const before = prev.slice(0, idx);
      const after = prev.slice(idx);
      const lead = before && !/\s$/.test(before) ? " " : "";
      const tail = /^\s/.test(after) ? "" : " ";
      // the caret follows the marker, so the next one lands after it — and
      // the markers may have landed against another chip, which is what the
      // spacing rules are for
      const held = holdMarkersAt(
        `${before}${lead}${markers}${tail}${after}`,
        before.length + lead.length + markers.length + tail.length,
      );
      caretRef.current = held.caret;
      return held.text;
    });
  };

  /** A box drawn in the viewer: it takes the next region number in this
   *  prompt and its marker lands where the caret was, so what you have to
   *  say about it is written in the prompt like anything else. */
  const addRegion = (attId: string, rect: { x: number; y: number; w: number; h: number }) => {
    const n = ++counter.current.region;
    setAtts((prev) =>
      prev.map((a) => (a.id === attId ? { ...a, regions: [...a.regions, { ...rect, n }] } : a)),
    );
    insertMarkers(markerText("region", n), caretRef.current);
  };

  // The drop point as a text index — computed ONCE, at drop time. (Never
  // call this from dragover: hit-testing on every drag frame can wedge
  // Chromium's drag session so the drop never fires at all.)
  const caretFromPoint = (x: number, y: number): number | null => {
    try {
      const area = areaRef.current;
      const doc = document as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      };
      if (!area || !doc.caretPositionFromPoint) return null;
      const pos = doc.caretPositionFromPoint(x, y);
      if (!pos) return null;
      // Chromium reports a caret inside a text control as (the control, offset)
      if (pos.offsetNode === area || area.contains(pos.offsetNode)) {
        return Math.min(pos.offset, area.value.length);
      }
      return null;
    } catch {
      // best-effort — a failed lookup just appends at the end
      return null;
    }
  };

  /** An attachment goes, and every marker that stood for it goes with it —
   *  its own, and those of the regions drawn on it. Words that pointed at
   *  a picture that is no longer there would only mislead. */
  const removeAtt = (id: string) => {
    const target = atts.find((a) => a.id === id);
    if (!target) return;
    URL.revokeObjectURL(target.objectUrl);
    const regions = new Set(target.regions.map((r) => r.n));
    setAtts((prev) => prev.filter((a) => a.id !== id));
    setText((prev) =>
      stripMarkers(
        prev,
        (m) => (m.kind === target.kind && m.n === target.n) || (m.kind === "region" && regions.has(m.n)),
      ),
    );
    if (hot === id) setHot(null);
  };

  /** The viewer took a region off a picture: its marker leaves the prompt. */
  const setRegions = (id: string, regions: Region[]) => {
    const kept = new Set(regions.map((r) => r.n));
    const gone = new Set(
      (atts.find((a) => a.id === id)?.regions ?? []).map((r) => r.n).filter((n) => !kept.has(n)),
    );
    setAtts((prev) => prev.map((a) => (a.id === id ? { ...a, regions } : a)));
    if (gone.size) setText((prev) => stripMarkers(prev, (m) => m.kind === "region" && gone.has(m.n)));
  };

  /** The attachment a marker stands for: its own, or the one a region was
   *  drawn on. */
  const attachmentFor = (marker: Marker): ComposerAttachment | undefined =>
    marker.kind === "region"
      ? atts.find((a) => a.regions.some((r) => r.n === marker.n))
      : atts.find((a) => a.kind === marker.kind && a.n === marker.n);

  /** A chip was clicked: a command leaves the prompt, an attachment's chip
   *  opens the attachment — the same viewer its thumbnail opens. */
  const openMarker = (marker: Marker) => {
    if (marker.kind === "command") {
      const next = removeMarker(text, marker);
      setText(next.text);
      placeCaret(next.caret);
      return;
    }
    const att = attachmentFor(marker);
    if (!att) return;
    caretRef.current = marker.end;
    setViewing(att.id);
  };

  /** Backspace right after a chip (or inside one), Delete right before:
   *  the whole marker goes, never half of it — and for an attachment's tag
   *  that is its two spaces too, so the front one is the whole thing. */
  const deleteMarkerAt = (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const area = e.currentTarget;
    if (area.selectionStart !== area.selectionEnd) return false;
    const at = area.selectionStart;
    const hit = findMarkers(text)
      .filter(markerPresent)
      .find((m) => {
        if (e.key === "Backspace") return backspaceHits(text, m, at);
        const span = m.kind === "command" ? m : markerSpan(text, m);
        return at >= span.start && at < span.end;
      });
    if (!hit) return false;
    // what the chip stood between may now be two words, or two chips
    const cut = removeMarker(text, hit);
    const next = holdMarkersAt(cut.text, cut.caret);
    setText(next.text);
    placeCaret(next.caret);
    return true;
  };

  // The markers in the prompt draw as chips over the textarea (see
  // Markers.tsx) — only while they stand for something in the strip: a
  // marker whose file was removed is words again.
  const markerPresent = useCallback(
    (marker: Marker) =>
      marker.kind === "command"
        ? true
        : marker.kind === "region"
          ? atts.some((a) => a.regions.some((r) => r.n === marker.n))
          : atts.some((a) => a.kind === marker.kind && a.n === marker.n),
    [atts],
  );
  /** Whether the caret is inside a slash word, and which. Every place the
   *  caret moves says so, since a menu that only opened on typing would
   *  hang around after an arrow key took the caret elsewhere. */
  const trackSlash = (text: string, caret: number) => {
    const found = commandPrefix(text, caret);
    if (!found) {
      dismissed.current = null;
      setSlash(null);
      return;
    }
    if (dismissed.current !== null && dismissed.current !== found.word) dismissed.current = null;
    setSlash(dismissed.current === found.word ? null : found);
  };

  const placeCaret = (index: number) => {
    caretRef.current = index;
    requestAnimationFrame(() => {
      const area = areaRef.current;
      if (!area) return;
      area.focus();
      area.setSelectionRange(index, index);
    });
  };

  // The draft changed from outside (a review's fix-it prompt, a rewound
  // prompt, a saved draft's files arriving after a launch): the map is the
  // source of truth — re-read it, attachments and marker numbering included.
  // Heard from the store as the bump lands (the map is always written
  // first), rather than noticed by an effect after a render.
  useEffect(
    () =>
      useRuri.subscribe((s) => {
        const bump = s.draftBumps[channelId] ?? 0;
        if (bump === bumpSeen.current) return;
        bumpSeen.current = bump;
        const fresh = composerDrafts.get(channelId);
        if (!fresh) return;
        setText(holdMarkers(fresh.text));
        setAtts((prev) => (prev === fresh.atts ? prev : fresh.atts));
        counter.current = fresh.counter;
        // words from another device arrive without taking the focus
        if (!quietBump(channelId)) requestAnimationFrame(() => areaRef.current?.focus());
      }),
    [channelId],
  );

  /** Enter held down while a turn runs: sent the ordinary way (queued) if
   *  it is let go in time, cut in if it is held past CUT_IN_HOLD_MS. */
  const hold = useRef<{ timer: number; cut: boolean } | null>(null);
  const [holding, setHolding] = useState(false);
  useEffect(() => () => clearTimeout(hold.current?.timer), []);
  /** Let go of a held Enter: whatever the hold did not already send goes
   *  out the ordinary way. */
  const release = () => {
    const held = hold.current;
    if (!held) return;
    hold.current = null;
    clearTimeout(held.timer);
    setHolding(false);
    if (!held.cut) void submit();
  };
  // a prompt being rewritten goes back in line; only a new one cuts in
  const cutting = busy && !editing;

  const submit = async (now = false) => {
    const trimmed = releaseMarkers(text).trim();
    if (!trimmed && atts.length === 0) return;
    const files = atts;
    if (editing) {
      // the rewrite goes back in line where the prompt was
      const uploads = await encodeUploads(files);
      const sent = send({
        type: "queue_update",
        projectId,
        itemId: editing.id,
        text: trimmed,
        ...(uploads.length ? { attachments: uploads } : {}),
      });
      // nothing took it: the prompt stays here, files and all, to send again
      if (!sent) {
        showError("Not connected — the prompt stays in the composer; send again once ruri is back.");
        return;
      }
      for (const att of files) URL.revokeObjectURL(att.objectUrl);
    } else {
      // On screen now, wherever the server will put it, and on its way —
      // or on its way the moment there is a socket (the outbox): a prompt
      // sent is never one the composer has to hold on to. The files go to
      // the transcript as the composer's own copies, so the bubble shows
      // them without fetching back what it just sent, and before their
      // bytes are even packed for the wire.
      sendPrompt(
        {
          type: "send",
          projectId,
          text: trimmed,
          ...(now ? { now: true as const } : {}),
        },
        files.map((att) => {
          keepLocal(att.id, att.objectUrl);
          return {
            id: att.id,
            kind: att.kind,
            mediaType: att.mediaType,
            name: att.name,
            n: att.n,
            ...(att.regions.length ? { regions: att.regions } : {}),
          };
        }),
        files.length ? encodeUploads(files) : undefined,
      );
    }
    clearComposerDraft(channelId);
    setAtts([]);
    setText("");
    onSent?.();
  };

  const toggleShell = () => setShellOpen(channelId, !shell);
  // The pane gone — put away, or its last shell quit — and the keyboard
  // comes back to the prompt, where it was before the shell took it.
  const shellWas = useRef(shell);
  useEffect(() => {
    if (shellWas.current && !shell) areaRef.current?.focus();
    shellWas.current = shell;
  }, [shell]);
  // Ctrl+` opens the shell and puts it away, as it does in an editor. In
  // the capture phase: a focused shell has the keyboard, and would take it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Backquote" || !e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      setShellOpen(channelId, useRuri.getState().shellOpen[channelId] !== true);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [channelId, setShellOpen]);

  const viewingAtt = atts.find((a) => a.id === viewing);

  return (
    <div className="composer">
      {card}
      <div className="composer-row">
        <DragonGauges channelId={channelId} model={project.model} side="left" />
        <div
          className={`composer-box ${dragOver ? "drag-over" : ""} ${compact ? "compact" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!dragOver) setDragOver(true);
          }}
          // a file carried over the box's own words, chips or buttons has
          // not left it: only going outside the box ends the wash, or it
          // blinks off and on at every child the pointer crosses
          onDragLeave={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            addFiles(e.dataTransfer.files, caretFromPoint(e.clientX, e.clientY) ?? undefined);
          }}
        >
          {editing && (
            <div className="composer-editing">
              <span>rewriting a queued prompt — Enter puts it back in line</span>
              <button
                className="ghost"
                title="Never mind — the prompt goes back in line as it was"
                onClick={() => {
                  send({ type: "queue_edit_cancel", projectId, itemId: editing.id });
                  for (const att of atts) URL.revokeObjectURL(att.objectUrl);
                  clearComposerDraft(channelId);
                  setAtts([]);
                  setText("");
                }}
              >
                put it back
              </button>
            </div>
          )}
          <AttachmentStrip
            attachments={atts}
            highlight={hot}
            onRemove={removeAtt}
            onView={(a) => {
              // the caret as the prompt last had it — the viewer is about
              // to take focus, and a region drawn in there lands right here
              caretRef.current = areaRef.current?.selectionStart ?? text.length;
              setViewing(a.id);
            }}
          />
          <div className="composer-field">
            <textarea
              ref={areaRef}
              rows={1}
              placeholder={
                busy
                  ? "Queue a follow-up…"
                  : spoken
                    ? "Reply to ruri…"
                    : "Ask a question, or describe a task…"
              }
              value={text}
              onChange={(e) => {
                const held = holdMarkersAt(e.target.value, e.target.selectionStart);
                caretRef.current = held.caret;
                setText(held.text);
                trackSlash(held.text, held.caret);
                // a tag's space put in or taken back out: the box is given
                // new text, and the caret goes where it belongs in it
                if (held.caret !== e.target.selectionStart || held.text !== e.target.value) {
                  placeCaret(held.caret);
                }
              }}
              // wherever the caret was when the viewer took focus is where a
              // region's marker goes
              // and the caret never stands inside a tag or its spaces
              onSelect={(e) => {
                const area = e.currentTarget;
                const snap = snapSelection(
                  area.value,
                  findMarkers(area.value).filter(markerPresent),
                  area.selectionStart,
                  area.selectionEnd,
                  navRef.current === "key" ? lastCaret.current : null,
                );
                if (snap) area.setSelectionRange(snap.start, snap.end, area.selectionDirection);
                lastCaret.current = area.selectionStart === area.selectionEnd ? area.selectionStart : null;
                caretRef.current = area.selectionStart;
                trackSlash(area.value, area.selectionStart);
              }}
              onMouseDown={() => {
                navRef.current = "mouse";
              }}
              onKeyDown={(e) => {
                navRef.current = "key";
                // while the command menu stands, the arrows, Enter, Tab and
                // Escape are its keys — Enter takes a command rather than
                // sending a prompt that is half a command's name
                if (slash && menuKey.current?.(e.key)) {
                  e.preventDefault();
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (!cutting) {
                    void submit();
                    return;
                  }
                  // a turn is running: ⌘Enter cuts in at once; plain Enter
                  // queues on release, or cuts in if held long enough
                  if (e.metaKey || e.ctrlKey) {
                    void submit(true);
                    return;
                  }
                  if (e.repeat || hold.current) return;
                  const held = { timer: 0, cut: false };
                  held.timer = window.setTimeout(() => {
                    held.cut = true;
                    setHolding(false);
                    void submit(true);
                  }, CUT_IN_HOLD_MS);
                  hold.current = held;
                  setHolding(true);
                  return;
                }
                if ((e.key === "Backspace" || e.key === "Delete") && deleteMarkerAt(e)) e.preventDefault();
              }}
              onKeyUp={(e) => {
                if (e.key === "Enter") release();
              }}
              // the key can come up anywhere once the box has lost focus
              onBlur={release}
              onPaste={(e) => {
                const files = [...e.clipboardData.files];
                if (files.length > 0) {
                  e.preventDefault();
                  addFiles(files, areaRef.current?.selectionStart ?? undefined);
                }
              }}
            />
            <MarkerMirror
              areaRef={areaRef}
              text={text}
              present={markerPresent}
              onMove={(next) => {
                setText(next.text);
                placeCaret(next.caret);
              }}
              onOpen={openMarker}
              onHover={(marker) => setHot(marker ? (attachmentFor(marker)?.id ?? null) : null)}
            />
          </div>
          {/* a child of the box, not of the field: what the menu has to
              stand clear of is the whole box, and the field's top slides
              down whenever attachments sit above it */}
          {slash && (
            <CommandMenu
              projectId={channelId === HOME_ID ? undefined : projectId}
              word={slash.word}
              pickRef={menuKey}
              onClose={() => {
                dismissed.current = slash.word;
                setSlash(null);
              }}
              onPick={(command) => {
                // the whole slash word becomes the command, with the space
                // that finishes it — which is also what makes it a chip
                const before = text.slice(0, slash.at);
                const after = text.slice(slash.at + 1 + slash.word.length);
                const lead = `/${command.name}`;
                const tail = after.startsWith(" ") ? "" : " ";
                const next = holdMarkersAt(
                  `${before}${lead}${tail}${after}`,
                  before.length + lead.length + tail.length,
                );
                setText(next.text);
                placeCaret(next.caret);
                dismissed.current = null;
                setSlash(null);
              }}
            />
          )}
          <div className="composer-bar" ref={barRef}>
            <SessionControls project={project} channelId={channelId} compact={compact} />
            <div className="composer-actions">
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                aria-label="Choose attachments"
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files, caretRef.current);
                  e.target.value = "";
                }}
              />
              <button
                className="attach-button"
                title="Attach files"
                aria-label="Attach files"
                onClick={() => fileRef.current?.click()}
              >
                <Icon d="M8 12l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9M6 14l8-8" />
              </button>
              {compact && (
                <MoreActions
                  shell={shell}
                  onShell={toggleShell}
                  onSketch={onSketch ? () => onSketch() : undefined}
                />
              )}
              {!compact && (
                <button
                  className={`shell-toggle ${shell ? "active" : ""}`}
                  title={
                    shell
                      ? "Put the shell away — it keeps running (Ctrl+`)"
                      : "A shell in this project's directory, under the chat (Ctrl+`)"
                  }
                  aria-pressed={shell}
                  onClick={toggleShell}
                >
                  <Icon d="M4 17l6-6-6-6M12 19h8" />
                </button>
              )}
              {!compact && onSketch && (
                <button
                  className="sketch-toggle"
                  title="Draw — a sketch to show the model, or open a picture to draw on"
                  onClick={() => onSketch()}
                >
                  <Icon d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                </button>
              )}
              {busy && (
                <button
                  className="stop"
                  title="Interrupt the running turn"
                  onClick={() => stopTurn(projectId)}
                  disabled={stopping}
                >
                  <svg className="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <rect x="6" y="6" width="12" height="12" rx="2" />
                  </svg>
                </button>
              )}
              <button
                className={`send ${holding ? "holding" : ""}`}
                title={
                  cutting
                    ? `Queue it behind the running turn (Enter) — ${MOD}click, ${MOD}Enter or hold Enter to stop the turn and send this instead`
                    : "Send (Enter)"
                }
                onClick={(e) => void submit(cutting && (e.metaKey || e.ctrlKey))}
                disabled={!text.trim() && atts.length === 0}
              >
                <Icon d="M12 19V5M5 12l7-7 7 7" />
                {holding && (
                  <svg className="hold-ring" viewBox="0 0 36 36" aria-hidden>
                    <circle cx="18" cy="18" r="16.5" pathLength="1" />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </div>
        <DragonGauges channelId={channelId} model={project.model} side="right" />
      </div>
      {viewingAtt && (
        <Viewer
          target={{
            kind: viewingAtt.kind,
            src: viewingAtt.objectUrl,
            label: `${viewingAtt.kind} #${viewingAtt.n} — ${viewingAtt.name}`,
            name: viewingAtt.name,
            mediaType: viewingAtt.mediaType,
            attachment: viewingAtt,
          }}
          onClose={() => setViewing(null)}
          onRegions={setRegions}
          onRegionAdd={addRegion}
          {...(onSketch && viewingAtt.kind === "image"
            ? {
                onDraw: () => {
                  setViewing(null);
                  onSketch({ id: viewingAtt.id, url: viewingAtt.objectUrl, name: viewingAtt.name });
                },
              }
            : {})}
        />
      )}
    </div>
  );
}
