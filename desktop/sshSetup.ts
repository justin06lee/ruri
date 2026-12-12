/**
 * Setting another computer up over SSH, with no invite: this device signs
 * in there the way the user would (their key, or a password typed once and
 * never kept), and a short script does the rest on the far side — finds
 * ruri, builds and installs it from source if it is not there, starts it
 * in the background for good (a systemd user service, a launchd agent),
 * and asks it on its own local port, with its own token, for a key for
 * this device. The login is the proof, so the answer — the
 * key, and the fingerprint of the certificate to pin — is trusted as it
 * comes back over the signed-in channel (desktop/remote.ts adopt).
 *
 * The script says how it is getting on in lines the user is shown:
 * RURI-STEP <what>, then RURI-RESULT <pairing JSON> or RURI-ERROR <code>
 * <why>.
 */
import { spawn } from "node:child_process";
import type { Pairing } from "../server/sharing.js";
import { lastSaid, quote, refused, sshArgs, sshEnv, sshProgram, type SshLogin } from "../server/ssh.js";

/** Where ruri's source is cloned from to install it on a computer that
 *  has none. */
const SOURCE = "https://github.com/justin06lee/ruri";

export interface SetupTarget extends SshLogin {
  /** What this device is called there. */
  device: string;
}

/** How a setup came out. */
export type SetupOutcome =
  | { ok: true; pairing: Pairing; harnesses: string[] }
  | {
      ok: false;
      /** What the user can do about it: give a password. */
      needs?: "password";
      error: string;
    };

/** The script that runs on the other computer, its values filled in. */
export function hostScript(target: Pick<SetupTarget, "device">): string {
  return `
DEVICE=${quote(target.device)}
SOURCE=${quote(SOURCE)}
PORT="\${RURI_PORT:-7776}"
CONF="\${RURI_CONFIG_DIR:-$HOME/.config/ruri}"
PATH="$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
HOST=$(hostname 2>/dev/null || uname -n)
step() { printf 'RURI-STEP %s\\n' "$*"; }
fail() { printf 'RURI-ERROR %s %s\\n' "$1" "$2"; exit 0; }
alive() { curl -s -m 2 "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -q '"service":"ruri"'; }

command -v curl >/dev/null 2>&1 || fail no-curl "curl isn't installed on $HOST."
OS=$(uname -s)
BIN=""
if [ "$OS" = Darwin ]; then
  for b in /Applications/ruri.app/Contents/MacOS/ruri "$HOME/Applications/ruri.app/Contents/MacOS/ruri"; do
    [ -x "$b" ] && BIN=$b && break
  done
else
  [ -x "$HOME/.local/opt/ruri/ruri" ] && BIN="$HOME/.local/opt/ruri/ruri"
fi

# Setting a computer up is installing ruri there when it has none.
if [ -z "$BIN" ] && ! alive; then
  [ "$OS" = Linux ] || fail no-install "Install ruri on $HOST first — ruri builds itself over SSH only on Linux."
  for t in git bun make; do
    command -v $t >/dev/null 2>&1 || fail no-tools "Building ruri on $HOST needs $t, which isn't installed there."
  done
  SRC="$HOME/.local/share/ruri/src"
  LOG="$HOME/.local/share/ruri/build.log"
  mkdir -p "$HOME/.local/share/ruri"
  step "Getting ruri's source on $HOST"
  if [ -d "$SRC/.git" ]; then
    git -C "$SRC" pull -q --ff-only >"$LOG" 2>&1 || fail build-failed "Updating ruri's source on $HOST failed — see $LOG there."
  else
    git clone -q --depth 1 "$SOURCE" "$SRC" >"$LOG" 2>&1 || fail build-failed "Getting ruri's source on $HOST failed — see $LOG there."
  fi
  step "Building ruri on $HOST — this takes a few minutes"
  (cd "$SRC" && make build install </dev/null >>"$LOG" 2>&1) || fail build-failed "Building ruri on $HOST failed — see $LOG there."
  BIN="$HOME/.local/opt/ruri/ruri"
fi

# The user service that keeps it running. A desktop session (KDE, GNOME)
# hands its DISPLAY and WAYLAND_DISPLAY to the user's systemd, and a
# service started while someone is logged in would inherit them: ruri would
# open on that session's screen rather than serve with none, and go down
# with it at logout. It is told of no screen, always; a ruri opened on the
# screen later takes over from it (desktop/main.ts).
UNIT="$HOME/.config/systemd/user/ruri.service"
write_unit() {
  mkdir -p "$HOME/.config/systemd/user"
  cat >"$UNIT" <<UNIT
[Unit]
Description=ruri, for your other devices
After=network-online.target

[Service]
ExecStart="$BIN" --serve
UnsetEnvironment=DISPLAY WAYLAND_DISPLAY XAUTHORITY
Restart=on-failure
RestartSec=5
# a ruri opened on this screen takes over from this one (desktop/main.ts)
KillMode=process

[Install]
WantedBy=default.target
UNIT
}

# A unit an older ruri wrote is brought up to date in place, for its next
# start; the ruri it runs now is left as it is.
if [ "$OS" = Linux ] && [ -n "$BIN" ] && [ -f "$UNIT" ] && ! grep -q '^UnsetEnvironment=' "$UNIT"; then
  write_unit
  systemctl --user daemon-reload >/dev/null 2>&1 || true
fi

# Not running: started, and kept running for good — at boot, with or
# without anyone logged in at its screen. A ruri already running there is
# left as it was started.
if ! alive; then
  if [ "$OS" = Darwin ]; then
    PLIST="$HOME/Library/LaunchAgents/com.justin06lee.ruri.serve.plist"
    mkdir -p "$HOME/Library/LaunchAgents"
    cat >"$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.justin06lee.ruri.serve</string>
<key>ProgramArguments</key><array><string>$BIN</string><string>--serve</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict></plist>
PLIST
  elif command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
    write_unit
    systemctl --user daemon-reload >/dev/null 2>&1
    systemctl --user enable ruri.service >/dev/null 2>&1
    loginctl enable-linger "$(id -un)" >/dev/null 2>&1 || true
  fi
  step "Starting ruri on $HOST"
  if [ "$OS" = Darwin ]; then
    launchctl load -w "$PLIST" >/dev/null 2>&1 || (nohup "$BIN" --serve >/dev/null 2>&1 &)
  elif [ -f "$HOME/.config/systemd/user/ruri.service" ]; then
    systemctl --user start ruri.service >/dev/null 2>&1 || (setsid -f "$BIN" --serve >/dev/null 2>&1 </dev/null)
  else
    setsid -f "$BIN" --serve >/dev/null 2>&1 </dev/null
  fi
  i=0
  until alive && [ -s "$CONF/token" ]; do
    i=$((i + 1))
    [ $i -gt 90 ] && fail no-start "ruri didn't start on $HOST."
    sleep 1
  done
fi

step "Pairing with $HOST"
TOKEN=$(cat "$CONF/token" 2>/dev/null)
OUT=$(curl -s -m 60 -X POST -H "x-ruri-token: $TOKEN" -H 'content-type: application/json' \\
  --data "{\\"name\\":\\"$DEVICE\\"}" -w '\\n%{http_code}' "http://127.0.0.1:$PORT/sharing/pair-local")
CODE=$(printf '%s\\n' "$OUT" | tail -n 1)
BODY=$(printf '%s\\n' "$OUT" | sed '$d')
[ "$CODE" = 404 ] && fail too-old "The ruri on $HOST is older than this one — update it there."
[ "$CODE" = 200 ] || fail pair-failed "$HOST would not pair ($CODE): $BODY"
HARNESSES=""
for h in claude codex agy opencode gemini; do command -v $h >/dev/null 2>&1 && HARNESSES="$HARNESSES $h"; done
printf 'RURI-HARNESSES%s\\n' "$HARNESSES"
printf 'RURI-RESULT %s\\n' "$BODY"
`;
}

/**
 * Set a computer up and pair with it, over SSH (server/ssh.ts signs in).
 * `onStep` hears each line the far side says it is on.
 */
export function setUpOverSsh(target: SetupTarget, onStep: (step: string) => void): Promise<SetupOutcome> {
  return new Promise((resolve) => {
    const child = spawn(sshProgram(), sshArgs(target), {
      env: sshEnv(target),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let pending = "";
    let outcome: SetupOutcome | undefined;
    let harnesses: string[] = [];
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      pending += chunk.toString();
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("RURI-STEP ")) onStep(line.slice(10));
        else if (line.startsWith("RURI-HARNESSES"))
          harnesses = line.slice(14).trim().split(/\s+/).filter(Boolean);
        else if (line.startsWith("RURI-ERROR ")) {
          outcome = { ok: false, error: line.slice(11).split(" ").slice(1).join(" ") };
        } else if (line.startsWith("RURI-RESULT ")) {
          try {
            const pairing = JSON.parse(line.slice(12)) as Pairing;
            outcome = pairing.ok
              ? { ok: true, pairing, harnesses }
              : { ok: false, error: "It answered, but not with a pairing." };
          } catch {
            outcome = { ok: false, error: "It answered with something that wasn't a pairing." };
          }
        }
      }
    });
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (err) =>
      resolve({ ok: false, error: `Couldn't run ssh here: ${err.message}. Is OpenSSH installed?` }),
    );
    child.on("close", (code) => {
      if (outcome) {
        resolve(outcome);
        return;
      }
      if (refused(stderr)) {
        resolve({
          ok: false,
          needs: "password",
          error: target.password
            ? `${target.user}@${target.address} didn't take that password.`
            : `${target.address} wants a password for ${target.user}.`,
        });
        return;
      }
      const said = lastSaid(stderr);
      resolve({
        ok: false,
        error: said
          ? `ssh: ${said}`
          : `The setup on ${target.address} stopped (exit ${code ?? "?"})${stdout ? "" : " before it said anything"}.`,
      });
    });
    child.stdin.end(hostScript(target));
  });
}
