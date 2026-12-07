import { useEffect, useState } from "react";
import type { DeskHost, DeskHostCandidate } from "../../../shared/protocol";
import { send, useRuri } from "../store";
import { getPref, setPref } from "../prefs";
import { Dropdown } from "./Dropdown";
import { FoldList, FoldRow } from "./FoldList";
import { InfoTip } from "./InfoTip";
import { ruriShell } from "../lib/shell";

/** The pref naming the host agents' desks start on (server/deskMcp.ts). */
const HOST_PREF = "ruri-desk-host";

const IMAGE_WORD: Record<string, string> = {
  pulling: "getting ready",
  provisioning: "getting ready",
  missing: "no desk image",
  failed: "image failed",
};

function tagOf(host: DeskHost): string {
  if (host.asleep) return "asleep";
  if (!host.online) return "away";
  if (host.image && host.image !== "ready") return IMAGE_WORD[host.image] ?? host.image;
  if (!host.ready) return "can't run desks";
  return host.desks ? `${host.desks} running` : "";
}

/**
 * Settings → Devices → Desk hosts: the computers agents test on, each in a
 * desk of its own (a Linux machine hollow boots), instead of on this
 * screen. Which there are and how each is, which one desks start on, and
 * one more made from a Linux computer on the tailnet (server/deskHosts.ts).
 */
export function DeskHosts() {
  const deskHosts = useRuri((s) => s.deskHosts);
  const [preferred, setPreferred] = useState(() => getPref(HOST_PREF) ?? "");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    send({ type: "desk_hosts_get" });
  }, []);

  if (!deskHosts) return null;
  const { hosts, candidates } = deskHosts;

  const choose = (value: string) => {
    setPreferred(value);
    setPref(HOST_PREF, value);
  };

  return (
    <>
      <FoldList
        id="devices-desk-hosts"
        title="Desk hosts"
        count={hosts.length}
        info="Computers agents test on, in desks of their own, instead of on your screen."
      >
        {hosts.length === 0 && <p className="fold-empty">None yet. Make one from a computer below.</p>}
        {hosts.map((host) => (
          <HostRow key={host.name} host={host} />
        ))}
        {deskHosts.error && <p className="devices-error">{deskHosts.error}</p>}
      </FoldList>

      {(deskHosts.local || hosts.length > 1) && (
        <div className="settings-tray">
          {deskHosts.local && <LocalSwitch local={deskHosts.local} heard={deskHosts} />}
          {hosts.length > 1 && (
            <div className="settings-row">
              <span className="settings-label">Desks start on</span>
              <div className="settings-value">
                <Dropdown
                  value={hosts.some((h) => h.name === preferred) ? preferred : ""}
                  options={[
                    { value: "", label: "Most free memory" },
                    ...hosts.map((h) => ({ value: h.name, label: h.name })),
                  ]}
                  onSelect={choose}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {candidates.length > 0 && (
        <FoldList id="devices-desk-candidates" title="Could host desks" count={candidates.length}>
          {candidates.map((c) => (
            <div key={c.address} className="devices-peer">
              <FoldRow name={c.name} tag={c.online ? "" : "offline"} faded={!c.online} title={c.address}>
                {c.online && (
                  <button className="ghost" onClick={() => setOpen(open === c.address ? null : c.address)}>
                    {open === c.address ? "Close" : "Make a desk host"}
                  </button>
                )}
              </FoldRow>
              {open === c.address && <MakeHost candidate={c} />}
            </div>
          ))}
        </FoldList>
      )}
    </>
  );
}

/** Desks on this Mac itself: hollow, woken when an agent needs a desk. */
function LocalSwitch({ local, heard }: { local: { name: string; on: boolean }; heard: object }) {
  // what was asked, until the server's next word on hosts — which says how it went
  const [asked, setAsked] = useState<{ on: boolean; before: object } | null>(null);
  const on = asked && asked.before === heard ? asked.on : local.on;
  return (
    <div className="settings-row">
      <span className="settings-label named">
        Desks on {local.name}
        <InfoTip>
          Agents' desks run on this Mac too, in Linux machines of their own. Nothing runs until an agent needs
          a desk, and it all stops a few minutes after the last one. The first time builds the desk image, a
          few minutes.
        </InfoTip>
      </span>
      <div className="settings-value">
        <button
          className={`skill-switch ${on ? "on" : ""}`}
          role="switch"
          aria-checked={on}
          aria-label={`Desks on ${local.name}`}
          onClick={() => {
            setAsked({ on: !on, before: heard });
            send({ type: "desk_local_set", on: !on });
          }}
        >
          <span className="skill-knob" />
        </button>
      </div>
    </div>
  );
}

function HostRow({ host }: { host: DeskHost }) {
  const [sure, setSure] = useState(false);
  const detail = host.online
    ? [
        host.cpus ? `${host.cpus} cores` : "",
        host.freeMB !== undefined && host.memMB
          ? `${(host.freeMB / 1024).toFixed(1)} of ${(host.memMB / 1024).toFixed(1)} GB free`
          : "",
        host.problem ?? "",
      ]
        .filter(Boolean)
        .join(" · ")
    : (host.problem ?? "didn't answer");
  return (
    <FoldRow name={host.name} tag={tagOf(host)} faded={!host.online} title={detail}>
      <button
        className="ghost"
        title="Agents stop starting desks there; the computer keeps hollow"
        onClick={() => {
          if (!sure) {
            setSure(true);
            setTimeout(() => setSure(false), 3000);
            return;
          }
          send({ type: "desk_host_rm", name: host.name });
        }}
      >
        {sure ? "Forget?" : "Forget"}
      </button>
    </FoldRow>
  );
}

/** Sign in over SSH and set hollow up there; a password only if asked. */
function MakeHost({ candidate }: { candidate: DeskHostCandidate }) {
  const setup = useRuri((s) => s.deskHostSetup[candidate.address]);
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [asked, setAsked] = useState(false);
  const busy = asked && !setup?.done;
  const needs = setup?.done?.needs;

  // this device's account to start with: the same name on every computer is common
  useEffect(() => {
    void ruriShell?.state().then((state) => state && setAccount((a) => a || state.user));
  }, []);

  const run = () => {
    if (busy || !account.trim()) return;
    setAsked(true);
    send({
      type: "desk_host_make",
      name: candidate.name,
      user: account.trim(),
      address: candidate.address,
      ...(password ? { password } : {}),
    });
  };

  return (
    <div className="devices-setup">
      <div className="devices-code-row vault-form">
        <input
          className="devices-account"
          value={account}
          placeholder="account"
          spellCheck={false}
          aria-label="Account"
          onChange={(e) => setAccount(e.target.value)}
        />
        <span className="devices-at">@</span>
        <input value={candidate.address} readOnly aria-label="Address" />
        {needs === "password" && (
          <input
            type="password"
            placeholder={`${account}'s password`}
            value={password}
            autoFocus
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") run();
            }}
          />
        )}
        <button
          className="ghost grant-ask"
          disabled={busy || !account.trim() || (needs === "password" && !password)}
          onClick={run}
        >
          {busy ? "setting up…" : needs === "password" ? "Continue" : "Set up"}
        </button>
      </div>
      {asked && setup && setup.steps.length > 0 && (
        <ol className="devices-steps">
          {setup.steps.map((step, i) => (
            <li key={i} className={busy && i === setup.steps.length - 1 ? "now" : ""}>
              {step}
            </li>
          ))}
        </ol>
      )}
      {asked && setup?.done && !setup.done.ok && <p className="devices-error">{setup.done.error}</p>}
    </div>
  );
}
