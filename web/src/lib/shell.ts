/**
 * The desktop shell the window is in, as against the server it talks to
 * (desktop/preload.ts). Only the desktop app has one — and when its window
 * is onto another computer, the server is over there while this is still
 * here: which computer the window is onto, and pairing with another, are
 * asked of it.
 */
import type { WindowDragPhase } from "../../../shared/protocol";

/** A computer this device is paired with (desktop/remote.ts), keys left out. */
export interface PairedHost {
  id: string;
  name: string;
  addresses: string[];
  pairedAt: number;
}

/** One of the user's other computers, as this device found it
 *  (desktop/peers.ts). */
export interface Peer {
  name: string;
  addresses: string[];
  via: Array<"tailscale" | "lan" | "paired">;
  online: boolean;
  os?: string;
  /** ruri with sharing on answered here — and `hostId` if this device is
   *  paired with it. */
  ruri?: { address: string; port: number; hostId?: string };
}

/** What a setup over SSH or a pairing by words came to. */
export interface PairOutcome {
  ok: boolean;
  name?: string;
  error?: string;
  /** What the user can do about a failure: give a password. */
  needs?: "password";
  /** The coding CLIs found on the computer set up. */
  harnesses?: string[];
}

export interface ShellState {
  /** This device's own name. */
  computer: string;
  /** The account this device's user is signed in as — the likely one over
   *  SSH too. */
  user: string;
  /** The computer the window is onto, and where it answered ("" while it
   *  can't be reached) — null when it is this one. */
  using: { id: string; name: string; address: string } | null;
  hosts: PairedHost[];
}

export interface RuriShell {
  version: number;
  state(): Promise<ShellState | null>;
  /** The user's other computers, looked for afresh. */
  peers(): Promise<Peer[]>;
  /** Set a computer up over SSH, installing ruri there if it has none, and
   *  pair with it — then the window moves there. */
  setUp(target: {
    user: string;
    address: string;
    /** For a shell older than the page, which installs only when told to. */
    install?: boolean;
    password?: string;
  }): Promise<PairOutcome>;
  onSetupStep(listener: (step: string) => void): () => void;
  /** Pair by an invite's six words — then the window moves there. */
  pairWords(ask: { words: string; address?: string; port?: number }): Promise<PairOutcome>;
  /** Switch the window onto a paired computer — null for this one. */
  use(hostId: string | null): Promise<void>;
  forget(hostId: string): Promise<ShellState | null>;
  retry(): Promise<void>;
  /** Open a port a project serves in the user's browser — carried to
   *  this device's localhost first when the window is onto another
   *  computer (desktop/forwards.ts). Missing from a shell older than the page. */
  openPort?(port: number): Promise<{ ok: boolean; url?: string; port?: number; error?: string }>;
  /** Where a paired computer's screen (or a desk of its) is shown from, for
   *  a frame in this window; the shell adds this device's key to it.
   *  Missing from a shell older than the page. */
  screenOf?(ask: { host: string; desk?: string }): Promise<{ ok: boolean; src?: string; error?: string }>;
  /** A screen's page that didn't load in its frame, and why (a refused
   *  key, an unreachable address). Missing from a shell older than the page. */
  onScreenFailed?(listener: (failed: { src: string; error: string }) => void): () => void;
  /** Move a project from the computer the window is onto to another
   *  (`to` a paired host's id, null for this device), its chats and code
   *  with it; the window follows. Missing from a shell older than the page. */
  moveProject?(ask: {
    project: string;
    to: string | null;
  }): Promise<{ ok: boolean; name?: string; path?: string; to?: string; error?: string }>;
  onMoveStep?(listener: (step: string) => void): () => void;
  windowDrag(phase: WindowDragPhase): void;
  /** Missing from a shell older than the page. */
  setTheme?(theme: "light" | "dark" | "ember"): void;
}

export const ruriShell: RuriShell | undefined =
  typeof window === "undefined" ? undefined : (window as unknown as { ruriShell?: RuriShell }).ruriShell;
