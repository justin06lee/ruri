import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { makeDeskHost } from "./deskHosts.js";
import { Desks } from "./desks.js";

/** Desk hosts: the registry as bangboo keeps it, and a computer that can't
 *  be one turned away with why, before anything is copied there. */
describe("desk hosts", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-deskhosts-"));
  const saved = { ...process.env };
  const said = path.join(dir, "probe.txt");

  beforeAll(() => {
    // a helper and a hollow to carry, as the app has them side by side
    fs.writeFileSync(path.join(dir, "ruri-desk"), "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(dir, "hollow-linux-amd64"), "binary");
    // an ssh that answers the probe with what the test says the computer is
    const ssh = path.join(dir, "ssh");
    fs.writeFileSync(ssh, `#!/bin/sh\ncat >/dev/null\ncat ${JSON.stringify(said)}\n`, { mode: 0o755 });
    process.env["RURI_DESK"] = path.join(dir, "ruri-desk");
    process.env["RURI_SSH"] = ssh;
    process.env["RURI_CONFIG_DIR"] = path.join(dir, "config");
  });
  afterAll(() => {
    process.env = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("hosts are read from bangboo's registry, { hosts: [...] }", () => {
    const file = path.join(dir, "config", "desk", "hosts.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ hosts: [] }));
    expect(new Desks().hasHosts()).toBe(false);
    fs.writeFileSync(file, JSON.stringify({ hosts: [{ name: "tenet", urls: ["http://100.1.2.3:7070"] }] }));
    expect(new Desks().hasHosts()).toBe(true);
  });

  const make = async (probe: string) => {
    fs.writeFileSync(said, probe);
    const steps: string[] = [];
    const made = await makeDeskHost({ name: "box", user: "me", address: "100.1.2.3" }, (s) => steps.push(s));
    return { made, steps };
  };

  test("a computer that isn't Linux on x86_64 is told so", async () => {
    const { made, steps } = await make("OS=Linux\nARCH=aarch64\nKVM=yes\nSYSTEMD=yes\n");
    expect(made.ok).toBe(false);
    expect(made.error).toContain("aarch64");
    expect(steps).toEqual(["Signing in to me@100.1.2.3"]);
  });

  test("no KVM, or KVM this account can't use, is said plainly", async () => {
    expect((await make("OS=Linux\nARCH=x86_64\nKVM=no\nSYSTEMD=yes\n")).made.error).toContain("no KVM");
    expect((await make("OS=Linux\nARCH=x86_64\nKVM=denied\nSYSTEMD=yes\n")).made.error).toContain(
      "kvm group",
    );
  });

  test("without a systemd user session hollow has nowhere to run", async () => {
    expect((await make("OS=Linux\nARCH=x86_64\nKVM=yes\n")).made.error).toContain("systemd");
  });
});
