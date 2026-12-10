import { useEffect, useRef, useState } from "react";
import type {
  HarnessInfo,
  ModelChoice,
  ModelRole,
  PermissionId,
  PermissionState,
} from "../../../shared/protocol";
import { EFFORT_LEVELS, HOME_ID } from "../../../shared/protocol";
import { send, setProjectLive, useRuri } from "../store";
import { Accounts } from "./Accounts";
import { TrustedAgents } from "./TrustedAgents";
import { BandEditor } from "./BandEditor";
import { Capped } from "./Capped";
import { Icon } from "./chat/Icon";
import { Devices } from "./Devices";
import { VaultDevices } from "./VaultDevices";
import { GreetingEditor } from "./GreetingEditor";
import { Integrations } from "./Integrations";
import { Row, Switch } from "./SettingsRows";
import { FoldList, FoldRow } from "./FoldList";
import { InfoTip } from "./InfoTip";
import { ModelIcon } from "./Marks";
import { PeekBand } from "./PeekBand";
import { AccountBar } from "./Sidebar";
import { STAR_PATH } from "../icons";
import { useNow } from "../lib/beat";
import { setSessionsMode, useSessionsMode } from "../lib/sessionsMode";
import { setDesignTaste, useDesignTaste } from "../lib/designTaste";
import { liveChoice, setLiveComponents, useLiveComponents } from "../lib/liveComponents";
import { setSplitLongPrompts, useSplitLongPrompts } from "../lib/splitPrompts";
import { roughName } from "../lib/models";
import { markFor } from "../lib/marks";
import {
  applyTheme,
  currentTheme,
  getSchedule,
  saveSchedule,
  type Theme,
  type ThemeSchedule,
  themeAt,
  THEMES,
} from "../theme";

/** A row for a model no harness lists right now — a CLI that stopped
 *  offering it, or a catalog not probed yet — named from its id: a Claude
 *  "[1m]" id by the plain model the catalog does list ("Opus 5.5 1M"), since
 *  an id alone says "opus" and nothing of which one. */
function unlisted(value: string, models: ModelChoice[]): ModelChoice {
  const colon = value.indexOf(":");
  if (colon === -1) {
    const plain = value.replace(/\[1m\]$/, "");
    const name = models.find((m) => m.value === plain)?.displayName ?? roughName(plain);
    return { value, displayName: `${name}${plain === value ? "" : " 1M"}` };
  }
  const provider = value.slice(0, colon);
  return {
    value,
    displayName:
      value
        .slice(colon + 1)
        .split("/")
        .pop() || value,
    provider,
    providerLabel: provider,
  };
}

/**
 * Settings → Models → Default reasoning: the effort new chats and projects
 * start at, chosen here as the default model is chosen by its tag below.
 * The levels are the ones the default model says it takes, when it says.
 */
function DefaultEffort() {
  const effort = useRuri((s) => s.defaultEffort);
  const reported = useRuri((s) => s.models.find((m) => m.value === s.defaultModel)?.reasoningEfforts);
  const levels: string[] = reported?.length ? reported.map((level) => level.value) : [...EFFORT_LEVELS];
  // one chosen while another model was the default stays choosable
  const shown = levels.includes(effort) ? levels : [...levels, effort];
  return (
    <div className="settings-row">
      <span className="settings-label long">
        Default reasoning
        <InfoTip>
          The reasoning effort a new chat or project starts at. Chats already open keep the one they have;
          each chat&apos;s own is picked in its composer.
        </InfoTip>
      </span>
      <div className="settings-value">
        <div className="seg">
          {shown.map((level) => (
            <button
              key={level}
              className={`seg-option ${effort === level ? "active" : ""}`}
              onClick={() => send({ type: "set_default_effort", effort: level })}
            >
              {level === "xhigh" ? "XHigh" : `${level[0]!.toUpperCase()}${level.slice(1)}`}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The device-wide model catalog: every model every installed harness can
 * serve, searchable; starring pins a model into the composer's picker.
 */
function ModelCatalog() {
  const models = useRuri((s) => s.models);
  const starredIds = useRuri((s) => s.starredModels);
  const smallModel = useRuri((s) => s.smallModel);
  const defaultModel = useRuri((s) => s.defaultModel);
  const memoryModel = useRuri((s) => s.memoryModel);
  const [query, setQuery] = useState("");
  // A role tag in flight: dragged off its row, on its way to another. The
  // row under it lights up; dropping hands the role over in one move
  // instead of three clicks round the cycle.
  const [dragging, setDragging] = useState<ModelRole | null>(null);
  const [over, setOver] = useState<string | null>(null);

  // Ask the harnesses for their current catalogs whenever the catalog is
  // looked at (the server throttles, so this is free on quick re-opens).
  useEffect(() => {
    send({ type: "refresh_models" });
  }, []);

  // A starred model or a role's holder keeps its row when the harnesses stop
  // listing it, so its star and tag stay within reach. (A Claude "[1m]" one
  // the CLI stopped listing moves to its plain id on the server instead.)
  const listed = new Set(models.map((m) => m.value));
  const kept = [...new Set([...starredIds, smallModel, defaultModel, memoryModel])]
    .filter((value) => value && !listed.has(value))
    .map((value) => unlisted(value, models));
  const q = query.trim().toLowerCase();
  const matches = [...models, ...kept].filter((m) =>
    `${m.displayName} ${m.value} ${m.providerLabel ?? "claude code"} ${m.local ? `local ${m.local}` : ""}`
      .toLowerCase()
      .includes(q),
  );
  // starred float to the top, catalog order within each half
  const rows = [
    ...matches.filter((m) => starredIds.includes(m.value)),
    ...matches.filter((m) => !starredIds.includes(m.value)),
  ];

  return (
    <div className="settings-models">
      <input
        className="model-search"
        placeholder="Search models…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Capped max={8} className={`model-list ${dragging ? "carrying" : ""}`}>
        {rows.length === 0 && <div className="model-empty">Nothing matches.</div>}
        {rows.map((m) => {
          const starred = starredIds.includes(m.value);
          const small = smallModel === m.value;
          const isDefault = defaultModel === m.value;
          const keeper = memoryModel === m.value;
          const tag = (role: ModelRole, label: string, hint: string) => (
            <span
              className={`model-role-tag ${role} ${dragging === role ? "lifted" : ""}`}
              title={`${hint} — drag onto another model to hand it over`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/ruri-model-role", role);
                e.dataTransfer.effectAllowed = "move";
                setDragging(role);
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
            >
              {label}
            </span>
          );
          return (
            <div
              key={m.value}
              className={`model-row ${dragging && over === m.value ? "drop" : ""}`}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (over !== m.value) setOver(m.value);
              }}
              onDragLeave={(e) => {
                // into a child of the row is not out of the row
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                if (over === m.value) setOver(null);
              }}
              onDrop={(e) => {
                const role = (e.dataTransfer.getData("text/ruri-model-role") || dragging) as ModelRole | "";
                e.preventDefault();
                setDragging(null);
                setOver(null);
                if (!role) return;
                const holder = role === "small" ? smallModel : role === "memory" ? memoryModel : defaultModel;
                if (holder !== m.value) send({ type: "set_model_role", model: m.value, role });
              }}
            >
              <span
                className="model-mark"
                title={m.local ? `${m.local}, through ${m.providerLabel}` : (m.providerLabel ?? "Claude Code")}
              >
                <ModelIcon pick={markFor(m.value, m)} />
              </span>
              <span
                className="model-name"
                title={listed.has(m.value) ? m.value : `${m.value} — not in its harness's list right now`}
              >
                {m.displayName}
              </span>
              {m.local && (
                <span
                  className="model-tag"
                  title={`Runs on this machine, served by ${m.local}: no account, no limits, no cost — and as fast as this machine is`}
                >
                  local
                </span>
              )}
              {small && tag("small", "small tasks", "Runs small background tasks such as notes and titles")}
              {isDefault && tag("default", "default", "What new chats and projects start on")}
              {keeper &&
                tag(
                  "memory",
                  "memory",
                  "Writes and checks each project's memory: folds finished turns in, and checks lines whose code moved",
                )}
              <button
                className={`model-star ${starred ? "on" : ""}`}
                title={
                  starred && (small || isDefault || keeper)
                    ? `The ${small ? "small-tasks model" : keeper ? "memory's model" : "default"} stays starred — drag its tag to another model first`
                    : starred
                      ? "Starred — click to unstar"
                      : "Star — pin into the picker"
                }
                disabled={starred && (small || isDefault || keeper)}
                onClick={() => send({ type: "toggle_model_star", model: m.value })}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill={starred ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d={STAR_PATH} />
                </svg>
              </button>
            </div>
          );
        })}
      </Capped>
      <p className="settings-note">
        Starred models are the ones the composer offers.
        <InfoTip>
          Drag a role label to another model to change the default for new conversations, the model for small
          tasks, or the model that keeps project memory. Existing conversations keep their model.
        </InfoTip>
      </p>
    </div>
  );
}

/**
 * The vault: credentials ruri holds so the model can use them without ever
 * reading them.
 *
 * Values are one-way. They go in here and never come back out — not to this
 * page, not to the transcript, not to a model's context. What comes back is
 * the handle, which is all anything else needs to say.
 *
 * Where a value is kept is the line at the top. On a machine with a
 * ghostly vault that answers, a new one goes there — and what the vault's
 * owner shares with this machine's agent shows up here by itself. With no
 * vault, it is ruri's own file on this machine, as it always was.
 */
function Vault({ shown }: { shown: boolean }) {
  const secrets = useRuri((s) => s.secrets);
  const vault = useRuri((s) => s.vault);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [secret, setSecret] = useState("");
  const [note, setNote] = useState("");
  const [generate, setGenerate] = useState(false);
  const [collection, setCollection] = useState("");
  // "read 3m ago" keeps counting while the page is up
  useNow(30_000, shown);

  // The vault's owner shares and takes back from somewhere else entirely,
  // so the list is looked at again each time this page comes up (the
  // server answers that at most once a minute).
  useEffect(() => {
    if (shown) send({ type: "vault_refresh" });
  }, [shown]);

  const usable = vault.installed && vault.enrolled && vault.ok;
  const edited = editing ? secrets.find((entry) => entry.id === editing) : undefined;
  /** Whether what is in the form is, or will be, kept in the vault. */
  const toVault = edited ? edited.store === "ghostly" : usable;
  /** Worth saying where each one is kept: only when there are two places. */
  const twoPlaces = vault.enrolled || secrets.some((entry) => entry.store === "ghostly");
  const pick = !editing && toVault && vault.collections.length > 1;

  const clear = () => {
    setEditing(null);
    setName("");
    setUsername("");
    setSecret("");
    setNote("");
    setGenerate(false);
  };

  const makes = toVault && generate;
  // the vault stores nothing without a value; ruri's own file may hold a
  // name whose value comes later, as it always could
  const ready = name.trim() !== "" && (editing !== null || !toVault || makes || secret !== "");

  const save = () => {
    if (!ready) return;
    send({
      type: "secret_save",
      ...(editing ? { id: editing } : {}),
      name: name.trim(),
      username: username.trim(),
      note: note.trim(),
      // blank means "leave the stored value alone"
      ...(makes ? { generate: true } : secret ? { secret } : {}),
      ...(pick ? { collection: collection || vault.collections[0]! } : {}),
    });
    clear();
  };

  return (
    <div className="vault">
      <div className="vault-where">
        {!vault.installed ? (
          <span className="vault-where-words">
            Kept in ruri's own file on this machine.
            <InfoTip>
              With ghostly, a password vault you run yourself, they are kept in your vault instead: you share
              each one with ruri from any Bitwarden app, and take it back the same way. Install ghostly here,
              then pick the vault it should use from your tailnet below, or set one up on a device there.
            </InfoTip>
          </span>
        ) : !vault.enrolled ? (
          <span className="vault-where-words">
            ghostly is on this machine, not yet enrolled with a vault, so these are kept in ruri's own file.
            Pick a vault on your tailnet below, or set one up there.
          </span>
        ) : (
          <>
            <span className={`vault-tag ghostly ${vault.ok ? "" : "off"}`}>ghostly</span>
            <span className="vault-where-words">
              {vault.ok
                ? [vault.server?.replace(/^https?:\/\//, ""), vault.account].filter(Boolean).join(" · ")
                : vault.job?.kind === "enroll" && vault.job.stage !== "done"
                  ? "Enrolling ruri with a vault, below. Until it's done, new ones are kept on this machine."
                  : `${vault.problem ?? "The vault is not answering."} New ones are kept on this machine until it does.`}
            </span>
            <span className="vault-read">
              {vault.syncing ? "reading…" : vault.syncedAt ? `read ${ago(vault.syncedAt)}` : ""}
            </span>
          </>
        )}
        {!vault.installed && (
          <button
            className="ghost"
            disabled={vault.job?.running}
            title="Run ghostly's installer on this machine (it needs bun)"
            onClick={() => send({ type: "vault_install" })}
          >
            Install ghostly
          </button>
        )}
        <button
          className="ghost"
          disabled={vault.syncing}
          title={
            vault.enrolled
              ? "Ask the vault what is shared now, and read every value again"
              : "Look for ghostly on this machine again"
          }
          onClick={() => send({ type: "vault_refresh", full: true })}
        >
          Refresh
        </button>
      </div>

      <VaultDevices vault={vault} />

      {secrets.length > 0 && (
        <Capped className="vault-rows">
          {secrets.map((entry) => {
            const inVault = entry.store === "ghostly";
            return (
              <div key={entry.id} className={`vault-row ${entry.shadowed ? "shadowed" : ""}`}>
                <span className="vault-handle">{`{{${entry.name}}}`}</span>
                {entry.username && <span className="vault-who">{entry.username}</span>}
                {entry.humanOnly ? (
                  <span
                    className="vault-who"
                    title="Marked for master password re-prompt in the vault: ghostly hands it to no agent, so ruri holds no value for it"
                  >
                    people only
                  </span>
                ) : (
                  !entry.hasValue && <span className="vault-who">no value yet</span>
                )}
                {entry.shadowed && (
                  <span className="vault-who" title="Another of this name answers to the handle: the vault's">
                    not used
                  </span>
                )}
                {twoPlaces && (
                  <span
                    className={`vault-tag ${inVault ? "ghostly" : ""}`}
                    title={
                      inVault
                        ? entry.collection
                          ? `In the ghostly vault, in the collection "${entry.collection}"`
                          : "In the ghostly vault, where only ruri's own account sees it"
                        : "In ruri's own file on this machine"
                    }
                  >
                    {inVault ? "ghostly" : "this machine"}
                  </span>
                )}
                {!inVault && usable && entry.hasValue && (
                  <button
                    className="ghost"
                    title="Store it in the ghostly vault, then take it out of ruri's file"
                    onClick={() => send({ type: "secret_move", id: entry.id })}
                  >
                    Move to ghostly
                  </button>
                )}
                <button
                  className="ghost"
                  title="Edit — the stored value stays unless you type a new one"
                  onClick={() => {
                    setEditing(entry.id);
                    setName(entry.name);
                    setUsername(entry.username ?? "");
                    setNote(entry.note ?? "");
                    setSecret("");
                    setGenerate(false);
                  }}
                >
                  Edit
                </button>
                <button
                  className="ghost"
                  title={inVault ? "Move it to the vault's trash, where it can be brought back for 30 days" : undefined}
                  onClick={() => {
                    send({ type: "secret_remove", id: entry.id });
                    if (editing === entry.id) clear();
                  }}
                >
                  Forget
                </button>
              </div>
            );
          })}
        </Capped>
      )}

      <div className="vault-form">
        <input
          placeholder="name (deploy-box)"
          value={name}
          disabled={edited?.store === "ghostly"}
          title={edited?.store === "ghostly" ? "One in the vault keeps its name" : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          placeholder="username (optional)"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <input
          type="password"
          placeholder={
            makes ? "ghostly makes one" : editing ? "new value (blank = keep)" : "password or token"
          }
          value={makes ? "" : secret}
          disabled={makes}
          onChange={(e) => setSecret(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
          }}
        />
        <input
          placeholder="what it's for (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {pick && (
          <select
            value={collection || vault.collections[0]}
            aria-label="Collection"
            title="The shared collection it goes in"
            onChange={(e) => setCollection(e.target.value)}
          >
            {vault.collections.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        {toVault && (
          <button
            className={`seg-option toggle ${generate ? "active" : ""}`}
            aria-pressed={generate}
            title="Have the vault make the password, so it is never typed anywhere"
            onClick={() => setGenerate(!generate)}
          >
            Generate
          </button>
        )}
        <button className="ghost" disabled={!ready} onClick={save}>
          {editing ? "Save" : "Add"}
        </button>
        {editing && (
          <button className="ghost" onClick={clear}>
            Cancel
          </button>
        )}
      </div>

      {vault.failed && (
        <div className="vault-failed" role="alert">
          {vault.failed}
        </div>
      )}

      <div className="vault-hint">
        Agents see the names, never the values.
        {usable && " A new one is kept in your ghostly vault, where you can see it and take it back."}
      </div>
    </div>
  );
}

/**
 * A time of day, as its own little control — no native picker, no OS
 * chrome. Each part takes the arrows or the wheel; the hour rolls at 12,
 * the minutes step by five, and am/pm is a flip.
 */
function TimeField({ minutes, onChange }: { minutes: number; onChange(next: number): void }) {
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const pm = hour24 >= 12;
  const wrap = (value: number) => ((value % 1440) + 1440) % 1440;
  const step = (by: number) => onChange(wrap(minutes + by));

  const seg = (label: string, by: number, title: string) => (
    <span
      className="time-seg"
      tabIndex={0}
      role="spinbutton"
      title={title}
      onWheel={(e) => step(e.deltaY < 0 ? by : -by)}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp") step(by);
        else if (e.key === "ArrowDown") step(-by);
        else return;
        e.preventDefault();
      }}
    >
      {label}
    </span>
  );

  return (
    <span className="time-field">
      {seg(String(hour12), 60, "Hour — arrows or scroll")}
      <span className="time-colon">:</span>
      {seg(String(minute).padStart(2, "0"), 5, "Minutes — arrows or scroll")}
      <span
        className="time-seg time-meridiem"
        tabIndex={0}
        role="button"
        title="Flip am/pm"
        onClick={() => step(pm ? -720 : 720)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          step(pm ? -720 : 720);
        }}
      >
        {pm ? "pm" : "am"}
      </span>
    </span>
  );
}

/* ── the schedule, as a clock ─────────────────────────────────────── */

/** The dial's geometry, in its own 200×200 space. */
const DIAL = { c: 100, ring: 69, band: 21, tick: 54, label: 35, hand: 28 };

/** Where a minute of the day sits on the dial. Midnight at the top, noon at
 *  the bottom, clockwise — a whole day to one turn. */
function atMinute(radius: number, minutes: number): [number, number] {
  const angle = (minutes / 1440) * 2 * Math.PI - Math.PI / 2;
  return [DIAL.c + radius * Math.cos(angle), DIAL.c + radius * Math.sin(angle)];
}

/** The arc a theme owns, from when it takes over until the next one does. */
function arcPath(radius: number, from: number, to: number): string {
  const span = (((to - from) % 1440) + 1440) % 1440;
  const [x1, y1] = atMinute(radius, from);
  const [x2, y2] = atMinute(radius, to);
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${span > 720 ? 1 : 0} 1 ${x2} ${y2}`;
}

/** Minutes past midnight, from a point on the dial. */
function minuteAt(box: DOMRect, clientX: number, clientY: number): number {
  const x = ((clientX - box.left) / box.width) * 200 - DIAL.c;
  const y = ((clientY - box.top) / box.height) * 200 - DIAL.c;
  const turn = (Math.atan2(y, x) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI);
  // to the nearest five minutes, the same step the fields nudge by
  return (Math.round((turn / (2 * Math.PI)) * 288) * 5) % 1440;
}

/**
 * The schedule as a clock: one turn of the dial is one day, and the ring
 * around it is painted in the three themes — each stretch in that theme's own
 * paper, edged in its own ink, so a run of the evening looks like the evening
 * even while you are reading it in daylight.
 *
 * Twenty-four hours to the turn, not twelve. The thing being set is a whole
 * day, and on a twelve-hour face half of it is always hidden behind an am/pm
 * switch — two dials would show it all but ask you to read the day across a
 * seam. One turn, one day: the three stretches are on screen together and
 * obviously add up to everything.
 *
 * Drag a boundary to move it. The fields underneath still take arrows and the
 * wheel, which is how it gets exact.
 */
function ScheduleClock({
  schedule,
  onChange,
}: {
  schedule: ThemeSchedule;
  onChange(next: ThemeSchedule): void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const held = useRef<Theme | null>(null);
  // the hand keeps up with the clock it is drawing — while ruri is awake to
  // show it; asleep it holds, and catches up on waking (lib/beat.ts)
  const at = new Date(useNow(30_000));
  const now = at.getHours() * 60 + at.getMinutes();

  // in the order the day runs, so each one ends where the next begins
  const order = [...THEMES].sort((a, b) => schedule[a] - schedule[b]);
  const onlyOne = new Set(THEMES.map((t) => schedule[t])).size === 1;

  const drag = (e: React.PointerEvent) => {
    const theme = held.current;
    const svg = svgRef.current;
    if (!theme || !svg) return;
    onChange({ ...schedule, [theme]: minuteAt(svg.getBoundingClientRect(), e.clientX, e.clientY) });
  };

  return (
    <svg
      className="dial"
      ref={svgRef}
      viewBox="0 0 200 200"
      onPointerMove={drag}
      onPointerUp={() => {
        held.current = null;
      }}
    >
      {/* The day, in three stretches of theme. Every edge is laid down first
          and the papers over them, so what is left showing is a hairline of
          each theme's ink around its own stretch — which is the only thing
          telling dark from ember, both of them being very nearly black. */}
      {onlyOne ? (
        <>
          <circle
            className={`dial-edge ${order[0]}`}
            cx={DIAL.c}
            cy={DIAL.c}
            r={DIAL.ring}
            fill="none"
            strokeWidth={DIAL.band + 4}
          />
          <circle
            className={`dial-band ${order[0]}`}
            cx={DIAL.c}
            cy={DIAL.c}
            r={DIAL.ring}
            fill="none"
            strokeWidth={DIAL.band}
          />
        </>
      ) : (
        (["dial-edge", "dial-band"] as const).map((layer) =>
          order.map((theme, i) => (
            <path
              key={`${layer}-${theme}`}
              className={`${layer} ${theme}`}
              d={arcPath(DIAL.ring, schedule[theme], schedule[order[(i + 1) % order.length]!]!)}
              fill="none"
              strokeWidth={layer === "dial-edge" ? DIAL.band + 4 : DIAL.band}
            />
          )),
        )
      )}

      {/* an hour each, longer on the quarters */}
      {Array.from({ length: 24 }, (_, hour) => {
        const quarter = hour % 6 === 0;
        const [x1, y1] = atMinute(DIAL.tick, hour * 60);
        const [x2, y2] = atMinute(DIAL.tick - (quarter ? 7 : 3.5), hour * 60);
        return (
          <line
            key={hour}
            className={`dial-tick ${quarter ? "quarter" : ""}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
          />
        );
      })}

      {[
        [0, "12am"],
        [360, "6am"],
        [720, "12pm"],
        [1080, "6pm"],
      ].map(([minutes, label]) => {
        const [x, y] = atMinute(DIAL.label, minutes as number);
        return (
          <text key={label} className="dial-hour" x={x} y={y} dominantBaseline="middle">
            {label}
          </text>
        );
      })}

      {/* where the day is right now */}
      <line
        className="dial-now"
        x1={DIAL.c}
        y1={DIAL.c}
        x2={atMinute(DIAL.hand, now)[0]}
        y2={atMinute(DIAL.hand, now)[1]}
      />
      <circle className="dial-pin" cx={DIAL.c} cy={DIAL.c} r={3.4} />

      {/* one handle per boundary — drag it round to move that theme's start */}
      {THEMES.map((theme) => {
        const [x, y] = atMinute(DIAL.ring, schedule[theme]);
        return (
          <circle
            key={theme}
            className={`dial-grip ${theme}`}
            cx={x}
            cy={y}
            r={9}
            onPointerDown={(e) => {
              held.current = theme;
              e.currentTarget.releasePointerCapture?.(e.pointerId);
              svgRef.current?.setPointerCapture(e.pointerId);
            }}
          >
            <title>{`when ${theme} takes over — drag to move it`}</title>
          </circle>
        );
      })}
    </svg>
  );
}

/**
 * Settings: theme, workspace root, the vault, model catalog.
 *
 * It is a page, not a dialog. It was a dialog, and it kept growing — a card
 * centred in the window has a ceiling, and past it the thing you came for is
 * simply off screen. A page has the whole pane and scrolls, which is what a
 * list of settings has always wanted.
 */
const SETTINGS_SECTIONS = [
  {
    id: "general",
    name: "General",
    icon: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3z",
  },
  { id: "appearance", name: "Appearance", icon: "M12 3a9 9 0 1 0 0 18V3zM12 3a9 9 0 0 1 0 18" },
  { id: "peek-band", name: "Peek band", icon: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M16 8h.01" },
  { id: "greeting", name: "Greeting", icon: "M21 11a8 8 0 0 1-8 8H7l-4 3V11a9 9 0 0 1 18 0zM8 10h8M8 14h5" },
  { id: "folders", name: "Folders", icon: "M3 5h6l2 2h10v12H3z" },
  { id: "devices", name: "Devices", icon: "M3 4h15v11H3zM7 19h7M10 15v4M18 9h4v12h-6v-6" },
  { id: "vault", name: "Passwords", icon: "M14 8a5 5 0 1 0 0 .1M14 8h8M18 8v4M21 8v3" },
  { id: "accounts", name: "Accounts", icon: "M12 4.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2zM4.5 20a7.5 7.5 0 0 1 15 0" },
  {
    id: "trusted",
    name: "Trusted agents",
    icon: "M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3zM12 8.2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8.6 16a3.5 3.5 0 0 1 6.8 0",
  },
  { id: "models", name: "Models", icon: "M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6" },
  { id: "harnesses", name: "Harnesses", icon: "M4 5h16v14H4zM7 9l3 3-3 3M13 15h4" },
  {
    id: "integrations",
    name: "Integrations",
    icon: "M8 3v5M16 3v5M5 8h14v4a7 7 0 0 1-7 7v3M12 19a7 7 0 0 1-7-7",
  },
  {
    id: "permissions",
    name: "Privacy & Security",
    icon: "M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3zM9 12l2 2 4-4",
  },
] as const;

/** Settings → General: long prompts cut into tasks (server/promptSplit.ts). */
function SplitLongPrompts() {
  const on = useSplitLongPrompts();
  return (
    <Row
      label="Split prompts"
      info="A long prompt with several tasks goes out one task at a time, in your own words, so nothing is lost to a compaction."
    >
      <Switch on={on} label="Split long prompts into tasks" onChange={setSplitLongPrompts} />
    </Row>
  );
}

/** Settings → General → Design taste (server/gusteau.ts): the switch,
 *  whether gusteau is on this machine, and "Learn from project" for the
 *  project that's open. */
function DesignTaste() {
  const designTaste = useDesignTaste();
  const taste = useRuri((s) => s.taste);
  const connected = useRuri((s) => s.connected);
  const activeId = useRuri((s) => s.activeId);
  useEffect(() => {
    if (connected) send({ type: "taste_get" });
  }, [connected]);
  // a learn answered comes back as `taste`, newer than the ask
  const [sentAt, setSentAt] = useState(0);
  const learning = sentAt > 0 && (taste?.at ?? 0) < sentAt;
  const learned = sentAt > 0 && !learning ? taste?.learned : undefined;
  const project = activeId && activeId !== HOME_ID ? activeId : null;
  return (
    <div className="settings-row">
      <span className="settings-label">
        Design taste
        <InfoTip>Agents follow your gusteau taste on interface work.</InfoTip>
      </span>
      <div className="settings-value">
        <div className="seg">
          {([false, true] as const).map((on) => (
            <button
              key={String(on)}
              className={`seg-option ${designTaste === on ? "active" : ""}`}
              onClick={() => setDesignTaste(on)}
            >
              {on ? "On" : "Off"}
            </button>
          ))}
        </div>
        {designTaste && taste?.found && project && (
          <button
            className="ghost"
            disabled={learning}
            title="Learn the design choices recorded in this project's review notes and decisions"
            onClick={() => {
              setSentAt(Date.now());
              send({ type: "taste_learn", projectId: project });
            }}
          >
            {learning ? "Learning…" : "Learn from project"}
          </button>
        )}
      </div>
      {taste && !taste.found && <p className="settings-note">gusteau isn't installed.</p>}
      {learned && <p className="settings-note">{learned.output}</p>}
    </div>
  );
}

/** Settings → General → Live components, for the open project: its own
 *  word over the setting above — on, off, or following it. Only with a
 *  project open; it holds for every chat in that project. */
function ProjectLiveComponents() {
  const project = useRuri((s) => s.projects.find((p) => p.sessions.some((x) => x.id === s.activeId)));
  const setting = useLiveComponents();
  const found = useRuri((s) => s.mycelium?.found);
  if (!project) return null;
  const choice = liveChoice(project);
  return (
    <div className="settings-row">
      <span className="settings-label">
        Live components here
        <InfoTip>
          For {project.name} alone, whatever the setting above says: every chat in it is told of mycelium, or
          not, from its next start. A row&apos;s right-click in the sidebar sets it too.
        </InfoTip>
      </span>
      <div className="settings-value">
        <div className="seg">
          {(["default", "on", "off"] as const).map((option) => (
            <button
              key={option}
              className={`seg-option ${choice === option ? "active" : ""}`}
              onClick={() => setProjectLive(project.id, option)}
            >
              {option === "default" ? `Default (${setting ? "on" : "off"})` : option === "on" ? "On" : "Off"}
            </button>
          ))}
        </div>
      </div>
      {/* said above already when the setting itself is on */}
      {choice === "on" && !setting && found === null && <p className="settings-note">myc isn't installed.</p>}
    </div>
  );
}

/** Settings → General → Live components (server/mycelium.ts): the switch
 *  every project follows unless it says for itself, and whether myc is on
 *  this machine. */
function LiveComponents() {
  const live = useLiveComponents();
  const mycelium = useRuri((s) => s.mycelium);
  const connected = useRuri((s) => s.connected);
  // asked again on a flip: turning it off stops the renders on the Mac
  useEffect(() => {
    if (connected) send({ type: "mycelium_get" });
  }, [connected, live]);
  return (
    <div className="settings-row">
      <span className="settings-label">
        Live components
        <InfoTip>
          Ties each component in the library to its code with mycelium: its files follow it through renames,
          and the Components page renders it from the code. This is what every project follows; one can be
          set on its own, here below or from its row in the sidebar.
        </InfoTip>
      </span>
      <div className="settings-value">
        <div className="seg">
          {([false, true] as const).map((on) => (
            <button
              key={String(on)}
              className={`seg-option ${live === on ? "active" : ""}`}
              onClick={() => setLiveComponents(on)}
            >
              {on ? "On" : "Off"}
            </button>
          ))}
        </div>
      </div>
      {live && mycelium && !mycelium.found && <p className="settings-note">myc isn't installed.</p>}
    </div>
  );
}

export function Settings({ onClose }: { onClose(): void }) {
  // where something that opened Settings sent you, else General
  const [section, setSection] = useState<string>(() => useRuri.getState().settingsAt ?? "general");
  const sessionsMode = useSessionsMode();
  const workspaceDir = useRuri((s) => s.workspaceDir);
  const canPickFolder = useRuri((s) => s.canPickFolder);
  const remoteDevice = useRuri((s) => s.remoteDevice);
  const computer = useRuri((s) => s.sharing?.name);
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const [schedule, setSchedule] = useState<ThemeSchedule>(getSchedule);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Picking one by hand is you overruling the clock, so the clock stands down.
  const pickTheme = (next: Theme) => {
    applyTheme(next);
    setTheme(next);
    if (schedule.on) keepSchedule({ ...schedule, on: false });
  };

  const keepSchedule = (next: ThemeSchedule) => {
    setSchedule(next);
    saveSchedule(next);
    if (next.on) {
      const now = new Date();
      const due = themeAt(now.getHours() * 60 + now.getMinutes(), next);
      applyTheme(due, false);
      setTheme(due);
      return;
    }
    // the clock stands down, and whatever it left on screen becomes the pick
    const shown = (document.documentElement.dataset["theme"] as Theme | undefined) ?? theme;
    applyTheme(shown);
    setTheme(shown);
  };

  return (
    <main className="chat settings-page">
      <div className="settings-layout">
        <nav className="settings-navigation" aria-label="Settings categories">
          {/* the sidebar's own top: the same width, the same band over it */}
          <div className="sidebar-header">
            <PeekBand />
          </div>
          <div className="settings-categories">
          {SETTINGS_SECTIONS.map((item) => (
            <button
              key={item.id}
              className={`settings-category ${section === item.id ? "selected" : ""}`}
              aria-current={section === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}
            >
              <Icon d={item.icon} />
              {item.name}
            </button>
          ))}
          </div>
          <AccountBar />
        </nav>
        <div className="settings-main">
        <header className="chat-header settings-toolbar">
          <span className="chat-title">{SETTINGS_SECTIONS.find((item) => item.id === section)?.name ?? "Settings"}</span>
          <span className="settings-location">{remoteDevice !== null && computer ? `on ${computer}` : ""}</span>
          <button className="icon-button" onClick={onClose} aria-label="Close Settings" title="Close Settings">
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </header>
        <div className="settings-scroll">
          <div className="board-inner settings-inner">
            {/* Grouped, the way a settings page is: a heading, then the handful
            of rows it covers, then air. The two that are more than a row —
            the vault and the catalog — take the whole width under their
            heading instead of being squeezed into the value column. */}
            <section className="settings-group" hidden={section !== "general"}>
              <h2 className="settings-group-name">General</h2>
              <div className="settings-tray">

                <div className="settings-row">
                  <span className="settings-label">Projects run as</span>
                  <div className="settings-value">
                    <div className="seg">
                      {([true, false] as const).map((on) => (
                        <button
                          key={String(on)}
                          className={`seg-option ${sessionsMode === on ? "active" : ""}`}
                          title={
                            on
                              ? "Each project is one chat that does its own work; nothing spawns unless you ask"
                              : "Each project is its lead with a team behind it, handing jobs to teammates"
                          }
                          onClick={() => setSessionsMode(on)}
                        >
                          {on ? "One chat" : "Team"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <SplitLongPrompts />
                <DesignTaste />
                <LiveComponents />
                <ProjectLiveComponents />
              </div>
            </section>

            <section className="settings-group" hidden={section !== "appearance"}>
              <h2 className="settings-group-name">Appearance</h2>
              <div className="settings-tray">

                <div className="settings-row">
                  <span className="settings-label">Theme</span>
                  <div className="settings-value">
                    <div className="seg">
                      {THEMES.map((option) => (
                        <button
                          key={option}
                          className={`seg-option ${theme === option ? "active" : ""}`}
                          title={option === "ember" ? "Warm brown-black surfaces for late sessions" : undefined}
                          onClick={() => pickTheme(option)}
                        >
                          {option[0]!.toUpperCase() + option.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="settings-row schedule-row">
                  <span className="settings-label">By the clock</span>
                  <div className="settings-value schedule">
                    <button
                      className={`skill-switch ${schedule.on ? "on" : ""}`}
                      role="switch"
                      aria-checked={schedule.on}
                      aria-label="Change appearance on a schedule"
                      title="Turn the theme over at set times — picking one by hand turns this off"
                      onClick={() => keepSchedule({ ...schedule, on: !schedule.on })}
                    >
                      <span className="skill-knob" />
                    </button>
                    {schedule.on && (
                      <div className="schedule-face">
                        <ScheduleClock schedule={schedule} onChange={keepSchedule} />
                        <div className="schedule-times">
                          {THEMES.map((option) => (
                            <div className="schedule-slot" key={option}>
                              <span className={`schedule-swatch ${option}`} aria-hidden />
                              <span className="schedule-name">{option}</span>
                              <span className="schedule-from">from</span>
                              <TimeField
                                minutes={schedule[option]}
                                onChange={(next) => keepSchedule({ ...schedule, [option]: next })}
                              />
                            </div>
                          ))}
                          <p className="schedule-hint">
                            One turn is one day. Drag a mark round the dial, or nudge a time here.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <section className="settings-group" hidden={section !== "peek-band"}>
              <h2 className="settings-group-name">Peek band</h2>
              <BandEditor />
            </section>

            <section className="settings-group" hidden={section !== "greeting"}>
              <h2 className="settings-group-name">Greeting</h2>
              <GreetingEditor />
            </section>

            <section className="settings-group" hidden={section !== "folders"}>
              <h2 className="settings-group-name">Folders</h2>

              <div className="settings-row">
                <span className="settings-label">Workspace</span>
                <div className="settings-value">
                  {/* LRM anchors keep the leading slash in place inside the rtl-ellipsis trick */}
                  <span className="settings-path" title={workspaceDir}>
                    {workspaceDir ? `‎${workspaceDir}‎` : "—"}
                  </span>
                  <button
                    className="ghost"
                    disabled={!canPickFolder}
                    title={
                      canPickFolder
                        ? "Pick the folder your projects live in"
                        : remoteDevice !== null
                          ? `Change it on ${computer ?? "that computer"} itself`
                          : "Available in the desktop app"
                    }
                    onClick={() => send({ type: "pick_folder", target: "workspace" })}
                  >
                    Change
                  </button>
                </div>
              </div>
            </section>

            <section className="settings-group" hidden={section !== "devices"}>
              <h2 className="settings-group-name">Devices</h2>
              <Devices />
            </section>

            <section className="settings-group" hidden={section !== "vault"}>
              <h2 className="settings-group-name">Passwords</h2>
              <Vault shown={section === "vault"} />
            </section>

            <section className="settings-group" hidden={section !== "accounts"}>
              <h2 className="settings-group-name">Accounts</h2>
              <Accounts shown={section === "accounts"} />
            </section>

            <section className="settings-group" hidden={section !== "trusted"}>
              <h2 className="settings-group-name">Trusted agents</h2>
              <TrustedAgents shown={section === "trusted"} />
            </section>

            <section className="settings-group" hidden={section !== "models"}>
              <h2 className="settings-group-name">Models</h2>
              <DefaultEffort />
              <ModelCatalog />
            </section>

            <section className="settings-group" hidden={section !== "harnesses"}>
              <h2 className="settings-group-name">Harnesses</h2>
              <Harnesses />
            </section>

            <section className="settings-group" hidden={section !== "integrations"}>
              <h2 className="settings-group-name">Integrations</h2>
              <Integrations />
            </section>

            <section className="settings-group" hidden={section !== "permissions"}>
              <h2 className="settings-group-name">Privacy & Security</h2>
              <Grants shown={section === "permissions"} />
            </section>
          </div>
        </div>
        </div>
      </div>
    </main>
  );
}

/* ── the harnesses ────────────────────────────────────────────────── */

/** "3m ago", "just now", "2h ago" — when the updater last looked. */
function ago(ts: number | undefined): string {
  if (!ts) return "not yet";
  const mins = Math.round((Date.now() - ts) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

const CHANNEL_WORD: Record<HarnessInfo["channel"], string> = {
  self: "its own updater",
  npm: "npm",
  bun: "bun",
  brew: "brew",
  other: "installed some other way",
};

/** Whether `a` is an older version than `b` (server/updater.ts `older`). */
function behind(h: HarnessInfo): boolean {
  if (!h.version || !h.latest) return false;
  const nums = (v: string) =>
    v
      .split("-")[0]!
      .split(".")
      .map((n) => Number(n) || 0);
  const [a, b] = [nums(h.version), nums(h.latest)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return h.version.includes("-") && !h.latest.includes("-");
}

/**
 * Every coding CLI on this machine: what version it is, what the newest
 * is, and whether it keeps itself current — which it does, on the hour,
 * the way it was installed, never under a running turn, unless you switch
 * it to updating by hand. Update runs one now either way.
 */
function Harnesses() {
  const harnesses = useRuri((s) => s.harnesses);
  const looking = useRuri((s) => s.harnessesChecking);
  const checked = harnesses.reduce((latest, h) => Math.max(latest, h.checkedAt ?? 0), 0);
  // one switch for all of them: on while every one that can keeps itself
  // current does, and flipping it sets each
  const ours = harnesses.filter((h) => h.channel !== "other");
  const auto = ours.length > 0 && ours.every((h) => h.auto !== false);
  return (
    <div className="harnesses">
      <div className="settings-tray">
        <Row
          label="Update automatically"
          info="Each coding CLI keeps itself current on the hour, the way it was installed, never under a running turn."
        >
          <Switch
            on={auto}
            label="Update the coding CLIs automatically"
            onChange={(on) => ours.forEach((h) => send({ type: "set_harness_auto", id: h.id, auto: on }))}
          />
        </Row>
      </div>
      <FoldList
        id="settings-harnesses"
        title="Coding CLIs"
        count={harnesses.length}
        actions={
          <>
            <span className="fold-tag">looked {ago(checked || undefined)}</span>
            <button className="ghost" disabled={looking} onClick={() => send({ type: "check_harnesses" })}>
              {looking ? "Looking…" : "Check now"}
            </button>
          </>
        }
      >
        {harnesses.length === 0 && (
          <p className="fold-empty">The first look is a minute and a half after launch, or Check now.</p>
        )}
        {harnesses.map((h) => {
          const late = behind(h);
          const status = h.updating
            ? "updating…"
            : h.channel === "other"
              ? "updates itself elsewhere"
              : late
                ? `v${h.latest} out`
                : "";
          return (
            <FoldRow
              key={h.id}
              name={
                <span className="harness-name">
                  <ModelIcon pick={markFor(h.id, { provider: h.id, displayName: h.label })} />
                  {h.label}
                  <span className="harness-version">{h.version ? `v${h.version}` : "?"}</span>
                </span>
              }
              tag={status}
              title={[
                h.updatedAt ? `updated from v${h.from} ${ago(h.updatedAt)}` : undefined,
                late || h.channel === "other" ? h.note : undefined,
                `${CHANNEL_WORD[h.channel]}${h.pkg && h.channel !== "self" ? ` · ${h.pkg}` : ""}`,
                h.path,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              {late && h.channel !== "other" && (
                <button
                  className="ghost"
                  disabled={h.updating}
                  title={`Update to v${h.latest} now`}
                  onClick={() => send({ type: "check_harnesses", id: h.id })}
                >
                  Update
                </button>
              )}
            </FoldRow>
          );
        })}
      </FoldList>
    </div>
  );
}

/* ── macOS grants ─────────────────────────────────────────────────── */

const STATUS_WORD: Record<PermissionState["status"], string> = {
  granted: "granted",
  denied: "not granted",
  unasked: "never asked",
  unknown: "can't tell",
};

/**
 * What macOS has let ruri do, as macOS holds it — not as the switches in
 * System Settings look, which go stale with every rebuild of an ad-hoc
 * signed app. Each grant can be asked for by hand, so a thing that broke can
 * be told apart from a grant that lapsed; and under them, the privacy
 * database's own rows for ruri and the CLIs its sessions run, since each of
 * those is a client of its own to macOS.
 */
function Grants({ shown }: { shown: boolean }) {
  const can = useRuri((s) => s.canPermissions);
  const platform = useRuri((s) => s.platform);
  const grants = useRuri((s) => s.grants);
  const [asking, setAsking] = useState<PermissionId | "all" | null>(null);
  // A switch is flipped in System Settings, not here, so what this shows
  // goes stale the moment someone goes there. While the page is up it reads
  // macOS again on the way back to the window and every few seconds — not
  // while an ask is waiting on its dialog, which answers for itself.
  useEffect(() => {
    if (!can || !shown || asking) return;
    const look = () => {
      if (!document.hidden) send({ type: "permissions_check" });
    };
    look();
    const every = window.setInterval(look, 4_000);
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(every);
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [can, shown, asking]);
  // fresh grants from macOS are the answer to whatever was being asked
  const [grantsSeen, setGrantsSeen] = useState(grants);
  if (grants !== grantsSeen) {
    setGrantsSeen(grants);
    if (grants) setAsking(null);
  }
  const ask = (id?: PermissionId) => {
    setAsking(id ?? "all");
    send({ type: "permissions_request", ...(id ? { id } : {}) });
  };
  if (platform === "linux")
    return (
      <p className="settings-note">
        Linux has no per-app privacy grants: nothing to ask for here.
        <InfoTip>
          ruri and its sessions can reach whatever your account can. The bridge reads native apps' controls
          over the desktop's accessibility bus (AT-SPI) and photographs their windows off the X server. On a
          Wayland session it can drive web pages and Electron apps, not native windows.
        </InfoTip>
      </p>
    );
  if (!can) return <p className="settings-note">Available in the desktop app.</p>;
  return (
    <div className="grants">
      <p className="settings-note grants-note">
        What ruri may control and read on this Mac.
        <InfoTip>
          macOS ties access to the app's signature. After a rebuild a permission can need approving again even
          if its switch is still on in System Settings: Ask requests it again. Manage access in System
          Settings.
        </InfoTip>
      </p>
      <div className="grants-head">
        <button className="ghost" disabled={asking !== null} onClick={() => ask()}>
          {asking === "all" ? "asking…" : "Ask for everything"}
        </button>
        <button
          className="ghost"
          disabled={asking !== null}
          onClick={() => send({ type: "permissions_check" })}
        >
          Re-read
        </button>
      </div>
      {!grants && <p className="settings-note">reading…</p>}
      {grants?.items.map((item) => (
        <div key={item.id} className="grant-row">
          <span className={`grant-status ${item.status}`}>{STATUS_WORD[item.status]}</span>
          <span className="grant-body">
            <span className="grant-name">{item.name}</span>
            <span className="grant-why">
              {item.why}
              {item.detail ? ` — ${item.detail}` : ""}
            </span>
          </span>
          <button
            className="ghost grant-ask"
            disabled={asking !== null}
            title={
              item.status === "granted"
                ? "Granted — ask again anyway"
                : "Put up the dialog, or open the pane where the switch is"
            }
            onClick={() => ask(item.id)}
          >
            {asking === item.id ? "asking…" : "Ask"}
          </button>
        </div>
      ))}
      {grants && grants.rows.length > 0 && (
        <details className="grants-rows">
          <summary>What macOS remembers — ruri, the CLIs, the shell ({grants.rows.length} rows)</summary>
          <div className="grants-scroll">
            <table>
              <tbody>
                {grants.rows.map((row) => (
                  <tr key={`${row.service}|${row.client}|${row.at}`} className={row.allowed ? "" : "refused"}>
                    <td className="grants-service">{row.service}</td>
                    <td className="grants-client" title={row.client}>
                      {row.client.replace(/^\/Users\/[^/]+/, "~")}
                    </td>
                    <td className="grants-verdict">{row.allowed ? "allowed" : "refused"}</td>
                    <td className="grants-when">{new Date(row.at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {grants && grants.rows.length === 0 && (
        <p className="settings-note">
          The privacy database itself can't be read — that is what Full Disk Access is for.
        </p>
      )}
    </div>
  );
}
