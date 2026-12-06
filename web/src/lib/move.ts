/**
 * A project moved to another computer from its row's menu: the desktop
 * shell does the moving (desktop/move.ts) and says each step, which the
 * computers menu shows until the window follows the project over — or
 * what stopped it, until it is clicked away.
 */
import { useRuri } from "../store";
import { ruriShell } from "./shell";

export async function moveProjectTo(
  project: { id: string; name: string },
  to: { id: string | null; name: string },
): Promise<void> {
  const shell = ruriShell;
  if (!shell?.moveProject || useRuri.getState().projectMove) return;
  const set = useRuri.getState().setProjectMove;
  const going = { name: project.name, to: to.name };
  set({ ...going, step: `Moving ${project.name} to ${to.name}` });
  const stop = shell.onMoveStep?.((step) => set({ ...going, step }));
  try {
    const done = await shell.moveProject({ project: project.id, to: to.id });
    set(
      done.ok
        ? { ...going, step: `${project.name} is on ${to.name}. Opening it there` }
        : { ...going, step: "", error: done.error ?? "The move stopped." },
    );
  } catch (err) {
    set({ ...going, step: "", error: err instanceof Error ? err.message : String(err) });
  } finally {
    stop?.();
  }
}
