import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DesignItem, DesignNote, DesignTokenGroup, DesignVerdict } from "../../../shared/protocol";
import { send, useRuri } from "../store";
import { Viewer } from "./Attachments";

/**
 * The design sheet, drawn by ruri: every component the project's mycelium
 * knows, by level (tokens, atoms, molecules, organisms, templates, pages,
 * unsorted), each rendered live from its code with a verdict — Looks
 * right, Change it, Discuss — and a box to write a note in, pictures
 * pasted or dropped. One that changed since it was approved shows the
 * approved version and the one now side by side, both live, to keep
 * either. The sheet is the playground's (server/designSheet.ts); what is
 * said here goes into the review file gusteau keeps, where the agent
 * reads it.
 */

const VERDICTS: Array<[DesignVerdict, string]> = [
  ["approve", "Looks right"],
  ["change", "Change it"],
  ["discuss", "Discuss"],
];
const SECTIONS: Array<[string, string]> = [
  ["tokens", "Tokens"],
  ["atom", "Atoms"],
  ["molecule", "Molecules"],
  ["organism", "Organisms"],
  ["template", "Templates"],
  ["page", "Pages"],
  ["unsorted", "Unsorted"],
];
/** The sheet is read again this often while it is open: an agent's
 *  answer, or the code changing, shows without a reload. */
const LOOK_MS = 5_000;
/** How long a card takes to leave before it is gone. */
const LEAVE_MS = 200;
/** A frame grows to what it draws, up to this. */
const FRAME_MAX = 640;

export function DesignSheet({ projectId }: { projectId: string }) {
  const held = useRuri((s) => s.designSheets[projectId]);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") send({ type: "design_sheet_get", projectId });
    };
    look();
    const again = setInterval(look, LOOK_MS);
    return () => clearInterval(again);
  }, [projectId]);

  const sheet = held?.sheet;
  const url = held?.url;
  const scroller = useRef<HTMLElement>(null);
  const jump = (id: string) =>
    scroller.current?.querySelector(`#sheet-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const sections = SECTIONS.map(([id, title]) => ({
    id,
    title,
    tokens: id === "tokens" ? (sheet?.tokens ?? []) : [],
    items: id === "tokens" ? [] : (sheet?.items ?? []).filter((item) => (item.level ?? "unsorted") === id),
  })).filter((section) => section.tokens.length + section.items.length > 0);
  const inbox = sheet?.inbox ?? [];

  return (
    <section className="board-page sheet-page" ref={scroller}>
      <div className="board-inner sheet-inner">
        <div className="board-head">
          <span className="board-title">Design sheet</span>
          {sheet && (
            <nav className="sheet-nav">
              {sections.map((section) => (
                <button key={section.id} type="button" onClick={() => jump(section.id)}>
                  {section.title}
                </button>
              ))}
              {inbox.length > 0 && (
                <button type="button" onClick={() => jump("inbox")}>
                  Not on the sheet
                </button>
              )}
            </nav>
          )}
        </div>
        {held?.said && <p className="sheet-said">{held.said}</p>}
        {!sheet ? (
          <p className="board-empty">{held?.error ?? "Reading the sheet…"}</p>
        ) : sections.length === 0 && inbox.length === 0 ? (
          <p className="board-empty">Nothing is on the sheet yet.</p>
        ) : (
          <>
            {sections.map((section) => (
              <section key={section.id} id={`sheet-${section.id}`} className="sheet-section">
                <h2>{section.title}</h2>
                <Cards
                  entries={[
                    ...section.tokens.map((group) => ({ key: group.id, group })),
                    ...section.items.map((item) => ({ key: item.slug, item })),
                  ]}
                  render={(entry) =>
                    "group" in entry ? (
                      <TokenCard projectId={projectId} group={entry.group} />
                    ) : (
                      <ItemCard projectId={projectId} item={entry.item} url={url} />
                    )
                  }
                />
              </section>
            ))}
            {inbox.length > 0 && (
              <section id="sheet-inbox" className="sheet-section">
                <h2>In the code, not on the sheet</h2>
                <ul className="sheet-inbox">
                  {inbox.map((c) => (
                    <li key={`${c.file}#${c.symbol}`}>
                      <code>
                        {c.file}#{c.symbol}
                      </code>
                      <span>
                        {c.kind} → {c.suggested}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** A section's cards, each fading in when it comes and out when it goes:
 *  one gone from the sheet stays a moment, leaving, before it is taken
 *  out. */
function Cards<T extends { key: string }>({
  entries,
  render,
}: {
  entries: T[];
  render(entry: T): React.ReactNode;
}) {
  const [leaving, setLeaving] = useState<T[]>([]);
  const last = useRef<T[]>(entries);
  useLayoutEffect(() => {
    const now = new Set(entries.map((e) => e.key));
    const gone = last.current.filter((e) => !now.has(e.key));
    last.current = entries;
    if (gone.length === 0) return;
    setLeaving((was) => [...was.filter((e) => !now.has(e.key)), ...gone]);
    // not cleared by the next render: the sheet is read again every few
    // seconds, and a card on its way out still has to go
    setTimeout(() => setLeaving((was) => was.filter((e) => !gone.some((g) => g.key === e.key))), LEAVE_MS);
  }, [entries]);
  const wide = (entry: T) =>
    ("item" in entry && Boolean((entry as unknown as { item: DesignItem }).item.changed?.before)) ||
    ("group" in entry && (entry as unknown as { group: DesignTokenGroup }).group.id === "tokens-color");
  return (
    <div className="sheet-cards">
      {entries.map((entry) => (
        <article key={entry.key} className={`sheet-card${wide(entry) ? " wide" : ""}`}>
          {render(entry)}
        </article>
      ))}
      {leaving.map((entry) => (
        <article
          key={`leaving-${entry.key}`}
          className={`sheet-card leaving${wide(entry) ? " wide" : ""}`}
          aria-hidden
        >
          {render(entry)}
        </article>
      ))}
    </div>
  );
}

function ItemCard({
  projectId,
  item,
  url,
}: {
  projectId: string;
  item: DesignItem;
  url: string | undefined;
}) {
  const before = item.changed?.before;
  return (
    <>
      <header className="sheet-card-head">
        <h3>{item.name}</h3>
        <code>{item.slug}</code>
      </header>
      {item.note && <p className="sheet-note">{item.note}</p>}
      <div className="sheet-body">
        {!item.render ? (
          <pre className="sheet-why">{item.why ?? ""}</pre>
        ) : before ? (
          <div className="sheet-stages two">
            <Frame
              url={url}
              path={before}
              slug={item.slug}
              at={before.split("at=")[1] ?? ""}
              caption="Approved"
            />
            <Frame url={url} path={item.render} slug={item.slug} at="" caption="Now" />
          </div>
        ) : (
          <div className="sheet-stages">
            <Frame url={url} path={item.render} slug={item.slug} at="" />
          </div>
        )}
      </div>
      {item.changed && (
        <div className="sheet-keep">
          <button
            type="button"
            onClick={() => send({ type: "design_keep", projectId, id: item.slug, keep: "new" })}
          >
            Keep new
          </button>
          <button
            type="button"
            onClick={() => send({ type: "design_keep", projectId, id: item.slug, keep: "old" })}
          >
            Keep old
          </button>
        </div>
      )}
      <Review projectId={projectId} id={item.slug} verdict={item.verdict} thread={item.thread} url={url} />
    </>
  );
}

function TokenCard({ projectId, group }: { projectId: string; group: DesignTokenGroup }) {
  const sample = (value: string) => {
    if (group.id === "tokens-color") return <i className="sheet-swatch" style={{ background: value }} />;
    if (group.id === "tokens-space") return <i className="sheet-bar" style={{ width: value }} />;
    if (group.id === "tokens-type") return <span style={{ fontSize: value }}>The quick brown fox</span>;
    if (group.id === "tokens-shape") return <i className="sheet-shape" style={{ borderRadius: value }} />;
    return null;
  };
  return (
    <>
      <header className="sheet-card-head">
        <h3>{group.title}</h3>
        <code>{group.id}</code>
      </header>
      <div className="sheet-body">
        <div className="sheet-tokens">
          {group.tokens.map((token) => (
            <div key={token.name} className="sheet-token">
              {sample(token.value)}
              <code>{token.name}</code>
              <span>{token.value}</span>
            </div>
          ))}
        </div>
      </div>
      <Review
        projectId={projectId}
        id={group.id}
        verdict={group.verdict}
        thread={group.thread}
        url={undefined}
      />
    </>
  );
}

/**
 * One version of a component, live from the playground: it pulses while it
 * builds, fades in once it draws, and grows to what it drew. The page
 * says its height — `{ myc: { slug, at, height, empty } }` — as it fills.
 */
function Frame({
  url,
  path,
  slug,
  at,
  caption,
}: {
  url: string | undefined;
  path: string;
  slug: string;
  at: string;
  caption?: string;
}) {
  const [drawn, setDrawn] = useState<{ height: number } | "empty">();
  useEffect(() => {
    if (!url) return;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const onMessage = (e: MessageEvent) => {
      const myc = (
        e.data as { myc?: { slug?: unknown; at?: unknown; height?: unknown; empty?: unknown } } | null
      )?.myc;
      if (!myc || myc.slug !== slug || (myc.at || "") !== at || !url.startsWith(e.origin)) return;
      clearTimeout(settle);
      // it says empty while it is still filling in: empty is what it still is a moment later
      if (myc.empty) settle = setTimeout(() => setDrawn("empty"), 400);
      else if (typeof myc.height === "number") setDrawn({ height: Math.min(myc.height, FRAME_MAX) });
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(settle);
    };
  }, [url, slug, at]);
  const state = drawn === undefined ? "" : drawn === "empty" ? " ready empty" : " ready";
  return (
    <figure className="sheet-figure">
      {caption && <figcaption>{caption}</figcaption>}
      <div
        className={`sheet-frame${state}`}
        style={typeof drawn === "object" ? { height: drawn.height } : undefined}
      >
        {url && (
          <iframe
            src={url + path.replace(/^\//, "")}
            title={caption ? `${slug}, ${caption.toLowerCase()}` : slug}
            loading="lazy"
            sandbox="allow-scripts allow-same-origin allow-forms"
          />
        )}
        <span className="sheet-none">Renders nothing</span>
      </div>
    </figure>
  );
}

/** A picture in a thread: one pasted here is a data URL; one kept by the
 *  review file is served by the playground. */
function shot(src: string, url: string | undefined): string {
  return src.startsWith("data:") || !url ? src : `${url}api/design/shot?name=${encodeURIComponent(src)}`;
}

/** Under every item: its verdict, its thread, and the box to write in. */
function Review({
  projectId,
  id,
  verdict,
  thread,
  url,
}: {
  projectId: string;
  id: string;
  verdict: DesignVerdict | null;
  thread: DesignNote[];
  url: string | undefined;
}) {
  const key = `ruri-sheet-draft:${projectId}:${id}`;
  const [text, setText] = useState(() => localStorage.getItem(key) ?? "");
  const [pics, setPics] = useState<string[]>([]);
  const [dropping, setDropping] = useState(false);
  const [open, setOpen] = useState<string>();
  const box = useRef<HTMLTextAreaElement>(null);
  // as tall as what is written in it
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  // what was there when the page opened shows; what comes after arrives
  const [seen] = useState(thread.length);

  const write = (next: string) => {
    setText(next);
    if (next) localStorage.setItem(key, next);
    else localStorage.removeItem(key);
  };
  const add = (files: FileList) => {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) continue;
      const reader = new FileReader();
      reader.onload = () => setPics((had) => [...had, String(reader.result)]);
      reader.readAsDataURL(file);
    }
  };
  const say = () => {
    if (!text.trim() && pics.length === 0) return;
    send({ type: "design_review", projectId, id, text, ...(pics.length ? { images: pics } : {}) });
    write("");
    setPics([]);
  };

  return (
    <div className="sheet-review">
      <div className="seg sheet-verdicts" role="group" aria-label="Verdict">
        {VERDICTS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            className={`seg-option${verdict === v ? " active" : ""}`}
            aria-pressed={verdict === v}
            onClick={() => send({ type: "design_review", projectId, id, verdict: verdict === v ? null : v })}
          >
            {label}
          </button>
        ))}
      </div>
      {thread.length > 0 && (
        <div className="sheet-thread">
          {thread.map((note, i) => (
            <div
              key={`${note.at}-${i}`}
              className={`sheet-said${note.author === "you" ? " you" : " agent"}${i < seen ? " seen" : ""}`}
            >
              <b>{note.author === "you" ? "You" : note.author === "claude" ? "Claude" : note.author}</b>{" "}
              {note.text}
              {note.images && note.images.length > 0 && (
                <div className="sheet-pics">
                  {note.images.map((src) => (
                    <button key={src.slice(-40)} type="button" onClick={() => setOpen(shot(src, url))}>
                      <img src={shot(src, url)} alt="" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {pics.length > 0 && (
        <div className="sheet-pics pending">
          {pics.map((src, i) => (
            <button
              key={src.slice(-40)}
              type="button"
              title="Take this picture off"
              onClick={() => setPics((had) => had.filter((_, at) => at !== i))}
            >
              <img src={src} alt="" />
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={box}
        className={`sheet-box${dropping ? " dropping" : ""}`}
        rows={1}
        placeholder="A note on this… (paste or drop a picture)"
        value={text}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            say();
          }
        }}
        onPaste={(e) => {
          if (e.clipboardData.files.length === 0) return;
          e.preventDefault();
          add(e.clipboardData.files);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropping(false);
          add(e.dataTransfer.files);
        }}
      />
      {open && (
        <Viewer
          target={{ kind: "image", src: open, label: "", name: "picture" }}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}
