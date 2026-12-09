/**
 * What the window's page may ask of the shell it is in — as against the
 * server it talks to. When the window is onto another computer
 * (desktop/remote.ts), the server is over there and only this shell is
 * here: which computer the window is onto, pairing with another, and
 * carrying the window are this device's business, so they come here.
 *
 * Bundled to CommonJS on its own (scripts/build-main.ts): a sandboxed
 * preload gets `require("electron")` and nothing else.
 */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("ruriShell", {
  /** Which this is, for a page served by a ruri of another version. */
  version: 2,
  state: () => ipcRenderer.invoke("ruri:state"),
  peers: () => ipcRenderer.invoke("ruri:peers"),
  setUp: (target: unknown) => ipcRenderer.invoke("ruri:setup", target),
  /** Each step of a setup over SSH as the far side reports it; returns the
   *  way to stop listening. */
  onSetupStep: (listener: (step: string) => void) => {
    const heard = (_event: unknown, step: string) => listener(step);
    ipcRenderer.on("ruri:setup-step", heard);
    return () => ipcRenderer.off("ruri:setup-step", heard);
  },
  pairWords: (ask: unknown) => ipcRenderer.invoke("ruri:pair-words", ask),
  use: (hostId: string | null) => ipcRenderer.invoke("ruri:use", hostId),
  forget: (hostId: string) => ipcRenderer.invoke("ruri:forget", hostId),
  retry: () => ipcRenderer.invoke("ruri:retry"),
  openPort: (port: number) => ipcRenderer.invoke("ruri:open-port", port),
  /** Where another paired computer's screen is shown from, for a frame. */
  screenOf: (ask: unknown) => ipcRenderer.invoke("ruri:screen-of", ask),
  /** A screen's page that didn't load, and why; returns the way to stop
   *  listening. */
  onScreenFailed: (listener: (failed: { src: string; error: string }) => void) => {
    const heard = (_event: unknown, failed: { src: string; error: string }) => listener(failed);
    ipcRenderer.on("ruri:screen-failed", heard);
    return () => ipcRenderer.off("ruri:screen-failed", heard);
  },
  /** Move a project from the computer the window is onto to another —
   *  null for this one — and the window with it. */
  moveProject: (ask: unknown) => ipcRenderer.invoke("ruri:move-project", ask),
  /** Each step of a move as it starts; returns the way to stop listening. */
  onMoveStep: (listener: (step: string) => void) => {
    const heard = (_event: unknown, step: string) => listener(step);
    ipcRenderer.on("ruri:move-step", heard);
    return () => ipcRenderer.off("ruri:move-step", heard);
  },
  windowDrag: (phase: string) => ipcRenderer.send("ruri:drag", phase),
  /** The page's theme changed: the Dock's icon follows it. */
  setTheme: (theme: string) => ipcRenderer.send("ruri:theme", theme),
});
