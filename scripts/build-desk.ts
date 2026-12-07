/**
 * Build the screen helper (desk/, `ruri-desk`): bangboo and hollow, used
 * as libraries, compiled into one binary that ships inside the app
 * (package.json build.extraResources → Resources/bin/ruri-desk), so a
 * computer with ruri needs nothing else installed to show its screen.
 *
 * Its Go sources come from checkouts beside ruri (../bangboo, ../hollow —
 * the way to work on all three at once) when they are there, else from
 * GitHub at the commits pinned below, cloned into desk/.deps once.
 * RURI_DESK_FROM_GITHUB=1 takes the pinned commits even with checkouts
 * beside it. Needs Go (go.dev/dl) at build time only; RURI_SKIP_DESK=1
 * builds the app without the helper, and the screen then says it isn't
 * there.
 */
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

/** The commits a build from GitHub uses: known to build and work together. */
const PINNED = {
  bangboo: "7b5441aa1e4eed3de44deff7bb3cfa02eb86f3dd",
  hollow: "7bc4917a7b63a119d3d24f8339de13e78b3fa878",
} as const;

const root = path.resolve(import.meta.dirname, "..");
const desk = path.join(root, "desk");
const out = path.join(desk, "build", "ruri-desk");
const started = Date.now();
const say = (line: string) => console.log(`[desk ${((Date.now() - started) / 1000).toFixed(1)}s] ${line}`);

if (process.env["RURI_SKIP_DESK"] === "1") {
  say("RURI_SKIP_DESK=1: no screen helper in this build");
  process.exit(0);
}

const go = spawnSync("go", ["version"], { encoding: "utf8" });
if (go.status !== 0) {
  console.error(
    "The screen helper needs Go to build (https://go.dev/dl). Install it, or set RURI_SKIP_DESK=1 to build ruri without it.",
  );
  process.exit(1);
}
say(`building the screen helper with ${go.stdout.trim()}`);

/** Where a dependency's source is: beside ruri, or cloned at its pin. */
function source(name: keyof typeof PINNED): { dir: string; beside: boolean } {
  const beside = path.resolve(root, "..", name);
  if (process.env["RURI_DESK_FROM_GITHUB"] !== "1" && fs.existsSync(path.join(beside, "go.mod"))) {
    say(`${name}: the checkout beside ruri (${beside})`);
    return { dir: beside, beside: true };
  }
  const dir = path.join(desk, ".deps", name);
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { stdio: "inherit" });
  if (!fs.existsSync(path.join(dir, ".git"))) {
    say(`${name}: cloning github.com/justin06lee/${name}`);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    execFileSync("git", ["clone", "--quiet", `https://github.com/justin06lee/${name}.git`, dir], {
      stdio: "inherit",
    });
  }
  const at = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (at !== PINNED[name]) {
    say(`${name}: to ${PINNED[name].slice(0, 7)}`);
    try {
      git("checkout", "--quiet", PINNED[name]);
    } catch {
      git("fetch", "--quiet", "origin");
      git("checkout", "--quiet", PINNED[name]);
    }
  }
  return { dir, beside: false };
}

const bangboo = source("bangboo");
const hollow = source("hollow");

// go.mod points at the checkouts beside ruri; built from desk/.deps, a
// copy of it points there instead (go build -modfile)
const args = ["build", "-trimpath", "-ldflags", "-s -w", "-o", out];
if (!bangboo.beside || !hollow.beside) {
  const mod = fs
    .readFileSync(path.join(desk, "go.mod"), "utf8")
    .replace("=> ../../bangboo", `=> ${bangboo.dir}`)
    .replace("=> ../../hollow", `=> ${hollow.dir}`);
  const modDir = path.join(desk, ".deps");
  fs.writeFileSync(path.join(modDir, "go.mod"), mod);
  fs.copyFileSync(path.join(desk, "go.sum"), path.join(modDir, "go.sum"));
  args.splice(1, 0, `-modfile=${path.join(modDir, "go.mod")}`);
}

// macOS reads the screen through ScreenCaptureKit, which takes cgo; Linux
// reads X11 in pure Go
const mac = process.platform === "darwin";
say(`compiling for ${process.platform}/${process.arch}`);
const heartbeat = setInterval(() => say("still compiling…"), 5000);
const built = spawnSync("go", args, {
  cwd: desk,
  stdio: "inherit",
  env: {
    ...process.env,
    CGO_ENABLED: mac ? "1" : "0",
    ...(mac ? { MACOSX_DEPLOYMENT_TARGET: "13.0" } : {}),
  },
});
clearInterval(heartbeat);
if (built.status !== 0) {
  console.error(`the screen helper did not build (go exited ${built.status ?? built.signal})`);
  process.exit(1);
}
say(`built ${path.relative(root, out)} (${(fs.statSync(out).size / 1024 / 1024).toFixed(1)} MB)`);

// hollow's own host, twice. For Linux: what ruri copies onto a computer it
// makes a desk host (server/deskHosts.ts). For this Mac, on Apple silicon:
// what runs desks here, under Apple's Virtualization framework
// (server/localDesks.ts), signed with the entitlement that allows it. Each
// embeds the agent its desks run, built first for both architectures.
const hollowVersion =
  spawnSync("git", ["-C", hollow.dir, "describe", "--tags", "--match", "v*", "--always"], {
    encoding: "utf8",
  }).stdout?.trim() || "dev";
const goBuild = (what: string, env: NodeJS.ProcessEnv, args: string[]) => {
  say(`compiling ${what}`);
  const beat = setInterval(() => say("still compiling…"), 5000);
  const done = spawnSync("go", ["build", "-trimpath", ...args], {
    cwd: hollow.dir,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  clearInterval(beat);
  if (done.status !== 0) {
    console.error(`${what} did not build (go exited ${done.status ?? done.signal})`);
    process.exit(1);
  }
};
for (const arch of ["amd64", "arm64"]) {
  goBuild(`the desk agent for linux/${arch}`, { CGO_ENABLED: "0", GOOS: "linux", GOARCH: arch }, [
    "-ldflags",
    "-s -w",
    "-o",
    path.join(hollow.dir, "internal", "host", "agents", `hollow-agent-linux-${arch}`),
    "./cmd/hollow-agent",
  ]);
}
const hollowFlags = ["-ldflags", `-s -w -X main.version=${hollowVersion}`];
const hollowLinux = path.join(desk, "build", "hollow-linux-amd64");
goBuild("hollow's host for linux/amd64", { CGO_ENABLED: "0", GOOS: "linux", GOARCH: "amd64" }, [
  ...hollowFlags,
  "-o",
  hollowLinux,
  "./cmd/hollow",
]);
say(
  `built ${path.relative(root, hollowLinux)} (${(fs.statSync(hollowLinux).size / 1024 / 1024).toFixed(1)} MB)`,
);
if (mac && process.arch === "arm64") {
  const hollowMac = path.join(desk, "build", "hollow");
  goBuild("hollow's host for this Mac", { CGO_ENABLED: "1", MACOSX_DEPLOYMENT_TARGET: "13.0" }, [
    ...hollowFlags,
    "-o",
    hollowMac,
    "./cmd/hollow",
  ]);
  // signed here so it runs from desk/build; the app's own signing signs it
  // again with the same entitlement (build/entitlements.mac.plist)
  const signed = spawnSync(
    "codesign",
    ["-f", "-s", "-", "--entitlements", path.join(desk, "hollow.entitlements"), hollowMac],
    { stdio: "inherit" },
  );
  if (signed.status !== 0) {
    console.error("hollow for this Mac could not be signed");
    process.exit(1);
  }
  say(
    `built ${path.relative(root, hollowMac)} (${(fs.statSync(hollowMac).size / 1024 / 1024).toFixed(1)} MB)`,
  );
}
