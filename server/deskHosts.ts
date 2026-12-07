/**
 * Desk hosts: the computers agents' desks run on (server/deskMcp.ts).
 *
 * A host is a hollow, reached by its connect code and kept in ruri's own
 * desk folder by the helper (`ruri-desk hosts | host-add | host-rm`). Any
 * Linux x86_64 computer with KVM on the user's tailnet can be made one from
 * here: signed in to over SSH the way the user would, hollow's host copied
 * on from this app's resources (built by scripts/build-desk.ts), started as
 * that account's own service — no root unless QEMU has to be installed —
 * its desk image built, and its code added.
 *
 * Asking about hosts runs the helper for one answer and lets it go; it never
 * wakes the gateway.
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { AgentDesk, DeskHost } from "../shared/protocol.js";
import { configPath } from "./configDir.js";
import { deskBinary } from "./desks.js";
import { errorMessage } from "./log.js";
import { lastSaid, quote, refused, sshArgs, sshEnv, sshProgram, type SshLogin } from "./ssh.js";

/** hollow's port on a host ruri sets up. */
const HOLLOW_PORT = 7070;

/** hollow's host for Linux, carried beside the helper. */
export function hollowLinuxBinary(): string | undefined {
  const helper = deskBinary();
  if (!helper) return undefined;
  const beside = path.join(path.dirname(helper), "hollow-linux-amd64");
  return fs.existsSync(beside) ? beside : undefined;
}

/** Run the helper for one answer. */
function helper(args: string[], timeoutMs = 20_000): Promise<string> {
  const bin = deskBinary();
  if (!bin) return Promise.reject(new Error("This ruri was built without its desk helper."));
  fs.mkdirSync(configPath("desk"), { recursive: true, mode: 0o700 });
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      env: { ...process.env, BANGBOO_HOME: configPath("desk") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
    child.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(err.trim().replace(/^ruri-desk: /, "") || `the desk helper stopped (${code})`));
    });
  });
}

interface HelperHost {
  name: string;
  urls: string[];
  added: string;
  error?: string;
  status?: {
    version: string;
    os: string;
    arch: string;
    ready: boolean;
    problem?: string;
    cpus: number;
    mem_mb: number;
    free_mb: number;
    desks: number;
    images?: Array<{ os: string; state: string; error?: string }>;
  };
}

/** Every host, each asked how it is just now. */
export async function listDeskHosts(): Promise<DeskHost[]> {
  if (!deskBinary()) return [];
  const list = JSON.parse(await helper(["hosts"])) as HelperHost[];
  return list.map((h) => {
    const st = h.status;
    const image = st?.images?.find((i) => i.os === "linux");
    return {
      name: h.name,
      urls: h.urls,
      online: st !== undefined,
      ...(st
        ? {
            ready: st.ready && image?.state === "ready",
            cpus: st.cpus,
            memMB: st.mem_mb,
            freeMB: st.free_mb,
            desks: st.desks,
            image: image?.state ?? "missing",
          }
        : {}),
      ...(st && !st.ready && st.problem ? { problem: st.problem } : {}),
      ...(st && image?.error ? { problem: image.error } : {}),
      ...(!st && h.error ? { problem: h.error } : {}),
    };
  });
}

/** The desks agents have running, on every host; none when there are no
 *  hosts, without running anything. */
export async function listAgentDesks(): Promise<AgentDesk[]> {
  if (!deskBinary() || !fs.existsSync(configPath("desk", "hosts.json"))) return [];
  try {
    return JSON.parse(await helper(["desks"])) as AgentDesk[];
  } catch {
    return [];
  }
}

export async function removeDeskHost(name: string): Promise<void> {
  await helper(["host-rm", name]);
}

export async function addDeskHost(code: string, name?: string): Promise<void> {
  await helper(["host-add", code, ...(name ? [name] : [])]);
}

/** What making a host came to. `needs: "password"`: SSH, or sudo for QEMU,
 *  wants one — ask and run again with it. */
export interface MakeOutcome {
  ok: boolean;
  error?: string;
  needs?: "password";
}

/** Run something there over SSH: a script on `sh -s`, or a command with
 *  `stdin` as its input (a binary being copied). */
function ssh(
  login: SshLogin,
  input: string | Buffer,
  command?: string,
): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const args = sshArgs(login);
    if (command) args[args.length - 1] = command;
    const child = spawn(sshProgram(), args, { env: sshEnv(login), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
    child.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
    child.on("error", (e) => resolve({ code: -1, out, err: errorMessage(e) }));
    child.on("close", (code) => resolve({ code: code ?? -1, out, err }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

/** What the computer is, said back as KEY=value lines. */
const PROBE = `
echo "OS=$(uname -s)"
echo "ARCH=$(uname -m)"
if [ -r /dev/kvm ] && [ -w /dev/kvm ]; then echo KVM=yes; elif [ -e /dev/kvm ]; then echo KVM=denied; else echo KVM=no; fi
command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 && echo SYSTEMD=yes
command -v qemu-system-x86_64 >/dev/null 2>&1 && command -v qemu-img >/dev/null 2>&1 && echo QEMU=yes
echo "HOME=$HOME"
`;

/** Started, built and named: everything after the binary is there. */
function setUpScript(address: string, password: string | undefined): string {
  const pw = password ? quote(password) : "''";
  return `
set -u
PW=${pw}
B="$HOME/.local/bin/hollow"
S="$HOME/.local/share/hollow"
asroot() { printf '%s\\n' "$PW" | sudo -S -p '' "$@"; }
mv -f "$B.new" "$B" && chmod 755 "$B" || { echo "STEP-FAIL: couldn't put hollow in ~/.local/bin"; exit 1; }

if ! { command -v qemu-system-x86_64 && command -v qemu-img; } >/dev/null 2>&1; then
  if ! sudo -n true 2>/dev/null && [ -z "$PW" ]; then echo "NEEDS=password"; exit 3; fi
  echo "STEP: Installing QEMU"
  if command -v apt-get >/dev/null; then asroot apt-get install -y -q qemu-system-x86 qemu-utils >/dev/null
  elif command -v dnf >/dev/null; then asroot dnf install -y -q qemu-kvm qemu-img >/dev/null
  elif command -v pacman >/dev/null; then asroot pacman -S --needed --noconfirm qemu-base qemu-img >/dev/null
  elif command -v apk >/dev/null; then asroot apk add -q qemu-system-x86_64 qemu-img >/dev/null
  else echo "STEP-FAIL: QEMU isn't installed and no package manager ruri knows is there"; exit 1; fi
  { command -v qemu-system-x86_64 && command -v qemu-img; } >/dev/null 2>&1 || { echo "STEP-FAIL: QEMU didn't install"; exit 1; }
fi

# a service of this account's own keeps running signed out only with linger
if [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null)" != yes ]; then
  loginctl enable-linger 2>/dev/null || { [ -n "$PW" ] && asroot loginctl enable-linger "$(id -un)"; } 2>/dev/null || true
fi

echo "STEP: Starting hollow"
mkdir -p "$HOME/.config/systemd/user" "$S"
cat > "$HOME/.config/systemd/user/hollow.service" <<'UNIT'
[Unit]
Description=hollow: desks for agents (set up by ruri)
After=network-online.target

[Service]
ExecStart=%h/.local/bin/hollow serve --state %h/.local/share/hollow --idle 15m --quiet
Restart=on-failure
Environment=PATH=/usr/local/bin:/usr/bin:/bin

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable hollow >/dev/null 2>&1
systemctl --user restart hollow
export HOLLOW_HOME="$S"
i=0
until "$B" status >/dev/null 2>&1; do
  i=$((i+1)); [ "$i" -gt 40 ] && { echo "STEP-FAIL: hollow didn't start: $(journalctl --user -u hollow -n 3 --no-pager 2>/dev/null | tail -1)"; exit 1; }
  sleep 0.5
done

if ! "$B" status 2>/dev/null | grep -Eq 'image linux +(ready|pulling|provisioning)'; then
  echo "STEP: Building the desk image there (a few minutes, once)"
  nohup "$B" pull linux >"$S/pull.log" 2>&1 </dev/null &
fi

echo "CODE=$("$B" connect --url http://${address}:${HOLLOW_PORT})"
`;
}

/**
 * Make a computer a desk host: `onStep` hears each step as it starts. The
 * image keeps building there after this returns; the host says how far it
 * got (listDeskHosts → image).
 */
export async function makeDeskHost(
  login: SshLogin & { name: string },
  onStep: (step: string) => void,
): Promise<MakeOutcome> {
  const binary = hollowLinuxBinary();
  if (!binary) return { ok: false, error: "This ruri was built without hollow's host for Linux." };

  onStep(`Signing in to ${login.user}@${login.address}`);
  const probe = await ssh(login, PROBE);
  if (probe.code !== 0) {
    if (refused(probe.err)) return { ok: false, needs: "password", error: lastSaid(probe.err) };
    return { ok: false, error: lastSaid(probe.err) ?? `Couldn't sign in to ${login.name}.` };
  }
  const facts = Object.fromEntries(
    probe.out
      .split("\n")
      .map((l) => l.split("="))
      .filter((p) => p.length >= 2)
      .map(([k, ...v]) => [k, v.join("=")]),
  );
  if (facts["OS"] !== "Linux" || facts["ARCH"] !== "x86_64")
    return {
      ok: false,
      error: `${login.name} is ${facts["OS"] ?? "?"} on ${facts["ARCH"] ?? "?"}: desks run on Linux on x86_64 for now.`,
    };
  if (facts["KVM"] === "no")
    return { ok: false, error: `${login.name} has no KVM (/dev/kvm), so it can't run desks.` };
  if (facts["KVM"] === "denied")
    return {
      ok: false,
      error: `${login.user} can't use /dev/kvm on ${login.name}: add it to the kvm group there (sudo usermod -aG kvm ${login.user}), sign in again, then try again.`,
    };
  if (facts["SYSTEMD"] !== "yes")
    return { ok: false, error: `${login.name} has no systemd user session, which hollow runs under.` };

  onStep("Copying hollow there");
  const copied = await ssh(
    login,
    fs.readFileSync(binary),
    'mkdir -p "$HOME/.local/bin" && cat > "$HOME/.local/bin/hollow.new"',
  );
  if (copied.code !== 0) return { ok: false, error: lastSaid(copied.err) ?? "Couldn't copy hollow there." };

  // the steps come as the script says them, so a long one shows while it runs
  const run = await new Promise<{ code: number; out: string; err: string }>((resolve) => {
    const args = sshArgs(login);
    const child = spawn(sshProgram(), args, { env: sshEnv(login), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let partial = "";
    child.stdout.on("data", (c: Buffer) => {
      const text = c.toString("utf8");
      out += text;
      partial += text;
      const lines = partial.split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) if (line.startsWith("STEP: ")) onStep(line.slice(6));
    });
    child.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
    child.on("error", (e) => resolve({ code: -1, out, err: errorMessage(e) }));
    child.on("close", (code) => resolve({ code: code ?? -1, out, err }));
    child.stdin.end(setUpScript(login.address, login.password));
  });
  const said = (key: string) =>
    run.out
      .split("\n")
      .find((l) => l.startsWith(key))
      ?.slice(key.length)
      .trim();
  if (said("NEEDS=") === "password")
    return {
      ok: false,
      needs: "password",
      error: `Installing QEMU on ${login.name} needs ${login.user}'s password.`,
    };
  const code = said("CODE=");
  if (run.code !== 0 || !code)
    return { ok: false, error: said("STEP-FAIL:") ?? lastSaid(run.err) ?? "Setting up hollow there failed." };

  onStep("Adding it to ruri");
  try {
    await addDeskHost(code, login.name);
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
  return { ok: true };
}
