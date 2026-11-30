/**
 * The sidebar's own arrangement of the projects: the order they stand in,
 * and the folders some of them are kept in.
 *
 * One value, kept by the server (ProjectStore, in projects.json) and sent
 * whole. Everything that changes it is a pure function here, so the window
 * that made a change shows exactly what the server will keep — the same
 * function, run on both sides — and a change is known to have landed when
 * running it again on the server's copy changes nothing (sameLayout).
 *
 * Folders hold projects and other folders, to any depth. Everything — a
 * project or a folder — stands in exactly one place: the top level, or one
 * folder; no folder is inside itself. A project the layout has never heard
 * of joins the end of the top level (tidyLayout), so a layout can never
 * lose a project. A layout from before folders nested is one whose folders
 * hold only projects, and it reads the same as it always did.
 */

export interface ProjectFolder {
  id: string;
  /** What the user called it. */
  name: string;
  /** Folded shut: what is in it is out of sight until it is opened. */
  collapsed?: boolean;
  /** What is in it, in the order it stands there: projects' ids, and the
   *  ids of the folders inside it. */
  projects: string[];
}

export interface SidebarLayout {
  /** The top level, in order: folders' ids, and the ids of the projects
   *  that are in no folder. */
  order: string[];
  /** Every folder, at any depth, in the order they stand top to bottom. */
  folders: ProjectFolder[];
}

/** Where something is put: in a folder (else the top level), before
 *  another (else at the end). */
export interface SidebarPlace {
  folderId?: string;
  beforeId?: string;
}

/** A folder's name never runs past this. */
export const FOLDER_NAME_MAX = 60;

export const NEW_FOLDER_NAME = "New folder";

function cleanName(name: unknown): string {
  const text = typeof name === "string" ? name.trim().replace(/\s+/g, " ").slice(0, FOLDER_NAME_MAX) : "";
  return text || NEW_FOLDER_NAME;
}

/** One spelling of a folder, keys in one order, so two layouts that say
 *  the same thing are the same text (sameLayout). */
function folder(id: string, name: string, collapsed: boolean, projects: string[]): ProjectFolder {
  return { id, name, ...(collapsed ? { collapsed: true } : {}), projects };
}

/** The folders in the order they stand, top to bottom: a folder, then
 *  what is inside it, then what follows it. */
function arranged(order: string[], folders: ProjectFolder[]): SidebarLayout {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const at = new Map<string, number>();
  const walk = (ids: readonly string[]) => {
    for (const id of ids) {
      const f = byId.get(id);
      if (!f || at.has(id)) continue;
      at.set(id, at.size);
      walk(f.projects);
    }
  };
  walk(order);
  const last = Number.MAX_SAFE_INTEGER;
  return {
    order,
    folders: [...folders].sort((a, b) => (at.get(a.id) ?? last) - (at.get(b.id) ?? last)),
  };
}

function insert(list: string[], id: string, beforeId: string | undefined): string[] {
  const at = beforeId === undefined ? -1 : list.indexOf(beforeId);
  return at === -1 ? [...list, id] : [...list.slice(0, at), id, ...list.slice(at)];
}

/**
 * A layout that holds for these projects: ids it names that are no longer
 * projects go, nothing stands in two places, a ring of folders each inside
 * the next is cut open, and a project it doesn't name joins the end of the
 * top level. Whatever is read from disk or sent by a window goes through
 * here before it is believed.
 */
export function tidyLayout(layout: SidebarLayout | undefined, projectIds: readonly string[]): SidebarLayout {
  const known = new Set(projectIds);
  const given: ProjectFolder[] = [];
  const folderIds = new Set<string>();
  for (const f of Array.isArray(layout?.folders) ? layout.folders : []) {
    if (!f || typeof f.id !== "string" || !f.id || folderIds.has(f.id) || known.has(f.id)) continue;
    folderIds.add(f.id);
    given.push(f);
  }
  // the first folder to name something has it
  const holder = new Map<string, string>();
  const members = new Map<string, string[]>();
  for (const f of given) {
    const list: string[] = [];
    for (const id of Array.isArray(f.projects) ? f.projects : []) {
      if (typeof id !== "string" || id === f.id || holder.has(id)) continue;
      if (!known.has(id) && !folderIds.has(id)) continue;
      holder.set(id, f.id);
      list.push(id);
    }
    members.set(f.id, list);
  }
  // no folder inside itself: a ring is cut where it comes back round
  for (const f of given) {
    const seen = new Set([f.id]);
    for (let up = holder.get(f.id); up !== undefined; up = holder.get(up)) {
      if (up === f.id || seen.has(up)) {
        if (up === f.id) {
          const parent = holder.get(f.id)!;
          members.set(
            parent,
            members.get(parent)!.filter((id) => id !== f.id),
          );
          holder.delete(f.id);
        }
        break;
      }
      seen.add(up);
    }
  }
  const order: string[] = [];
  const stood = new Set<string>();
  const stand = (id: string) => {
    if (stood.has(id) || holder.has(id)) return;
    stood.add(id);
    order.push(id);
  };
  for (const id of Array.isArray(layout?.order) ? layout.order : []) {
    if (folderIds.has(id) || known.has(id)) stand(id);
  }
  for (const f of given) stand(f.id);
  for (const id of projectIds) stand(id);
  return arranged(
    order,
    given.map((f) => folder(f.id, cleanName(f.name), f.collapsed === true, members.get(f.id)!)),
  );
}

/** Whether two layouts say the same thing. */
export function sameLayout(a: SidebarLayout, b: SidebarLayout): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Everything in a list, a folder's insides where the folder stands:
 *  projects only, or folders too. */
function unfold(layout: SidebarLayout, ids: readonly string[], withFolders: boolean): string[] {
  const byId = new Map(layout.folders.map((f) => [f.id, f.projects]));
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (list: readonly string[]) => {
    for (const id of list) {
      if (seen.has(id)) continue;
      seen.add(id);
      const inside = byId.get(id);
      if (!inside) {
        out.push(id);
        continue;
      }
      if (withFolders) out.push(id);
      walk(inside);
    }
  };
  walk(ids);
  return out;
}

/** Every project's id, in the order the sidebar stands them: a folder's
 *  projects where the folder is, at any depth. */
export function flatOrder(layout: SidebarLayout): string[] {
  return unfold(layout, layout.order, false);
}

/** The folder something — a project or a folder — is directly in, if it
 *  is in one. */
export function folderOf(layout: SidebarLayout, id: string): ProjectFolder | undefined {
  return layout.folders.find((f) => f.projects.includes(id));
}

/** The folders something is in, outermost first: empty at the top level. */
export function pathTo(layout: SidebarLayout, id: string): ProjectFolder[] {
  const path: ProjectFolder[] = [];
  const seen = new Set<string>([id]);
  for (let up = folderOf(layout, id); up && !seen.has(up.id); up = folderOf(layout, up.id)) {
    seen.add(up.id);
    path.unshift(up);
  }
  return path;
}

/** Every project in a folder, at any depth, in the order they stand. */
export function projectsIn(layout: SidebarLayout, folderId: string): string[] {
  const f = layout.folders.find((x) => x.id === folderId);
  return f ? unfold(layout, f.projects, false) : [];
}

/** Whether `id` is the folder `folderId` or anywhere inside it. */
export function isWithin(layout: SidebarLayout, folderId: string, id: string): boolean {
  return id === folderId || pathTo(layout, id).some((f) => f.id === folderId);
}

/**
 * Carry a project or a folder somewhere else: into `folderId` (or the top
 * level, without one), before `beforeId` there or at the end. A folder
 * goes with everything in it, and never into itself or anything inside
 * it. Something that isn't in the layout, a folder that is gone, or a
 * place before itself changes nothing.
 */
export function moveInLayout(layout: SidebarLayout, id: string, to: SidebarPlace = {}): SidebarLayout {
  const isFolder = layout.folders.some((f) => f.id === id);
  if (!isFolder && !layout.order.includes(id) && !folderOf(layout, id)) return layout;
  if (to.beforeId === id) return layout;
  const into = to.folderId;
  if (into !== undefined && !layout.folders.some((f) => f.id === into)) return layout;
  if (into !== undefined && isFolder && isWithin(layout, id, into)) return layout;
  const order = layout.order.filter((x) => x !== id);
  const folders = layout.folders.map((f) =>
    f.projects.includes(id)
      ? folder(
          f.id,
          f.name,
          f.collapsed === true,
          f.projects.filter((x) => x !== id),
        )
      : f,
  );
  if (into === undefined) return arranged(insert(order, id, to.beforeId), folders);
  return arranged(
    order,
    folders.map((f) =>
      f.id === into ? folder(f.id, f.name, f.collapsed === true, insert(f.projects, id, to.beforeId)) : f,
    ),
  );
}

/**
 * A new folder. Around `aroundId` — a project or a folder — it takes that
 * one's place, wherever it stands, with it inside. Otherwise it is empty,
 * at the top of the folder `insideId` (or of the whole list, without one).
 * A folder of that id already there changes nothing, so making one twice
 * is making it once.
 */
export function addFolder(
  layout: SidebarLayout,
  made: { id: string; name: string },
  aroundId?: string,
  insideId?: string,
): SidebarLayout {
  if (!made.id || layout.order.includes(made.id) || layout.folders.some((f) => f.id === made.id)) {
    return layout;
  }
  if (folderOf(layout, made.id)) return layout;
  const fresh = (projects: string[]) => folder(made.id, cleanName(made.name), false, projects);
  const around =
    aroundId !== undefined && (layout.order.includes(aroundId) || folderOf(layout, aroundId))
      ? aroundId
      : undefined;
  if (around === undefined) {
    const inside = layout.folders.find((f) => f.id === insideId);
    if (!inside) return arranged([made.id, ...layout.order], [fresh([]), ...layout.folders]);
    return arranged(layout.order, [
      ...layout.folders.map((f) =>
        f === inside ? folder(f.id, f.name, f.collapsed === true, [made.id, ...f.projects]) : f,
      ),
      fresh([]),
    ]);
  }
  const swap = (list: string[]) => list.map((id) => (id === around ? made.id : id));
  return arranged(swap(layout.order), [
    ...layout.folders.map((f) =>
      f.projects.includes(around) ? folder(f.id, f.name, f.collapsed === true, swap(f.projects)) : f,
    ),
    fresh([around]),
  ]);
}

/** Rename a folder, or fold it shut or open. */
export function setFolder(
  layout: SidebarLayout,
  folderId: string,
  patch: { name?: string; collapsed?: boolean },
): SidebarLayout {
  if (!layout.folders.some((f) => f.id === folderId)) return layout;
  return {
    order: layout.order,
    folders: layout.folders.map((f) =>
      f.id === folderId
        ? folder(
            f.id,
            patch.name?.trim() ? cleanName(patch.name) : f.name,
            patch.collapsed ?? f.collapsed === true,
            f.projects,
          )
        : f,
    ),
  };
}

/** Take a folder away. What was in it stays, where the folder stood — in
 *  the folder it was in, or the top level. */
export function removeFolder(layout: SidebarLayout, folderId: string): SidebarLayout {
  const gone = layout.folders.find((f) => f.id === folderId);
  if (!gone) return layout;
  const spill = (list: string[]) => list.flatMap((id) => (id === folderId ? gone.projects : [id]));
  return arranged(
    spill(layout.order),
    layout.folders
      .filter((f) => f !== gone)
      .map((f) => (f.projects.includes(folderId) ? folder(f.id, f.name, f.collapsed === true, spill(f.projects)) : f)),
  );
}

/**
 * The layout a list of projects starts with, the first time there is one:
 * the order the sidebar used to show them in — starred first, then the
 * rest as they were opened — and a folder for each group label a project
 * was opened under (the `folder` Home's open_project could pass, which
 * nothing drew until now).
 */
export function firstLayout(
  projects: ReadonlyArray<{ id: string; starred?: boolean; folder?: string }>,
  newId: () => string,
): SidebarLayout {
  const order: string[] = [];
  const folders = new Map<string, ProjectFolder>();
  for (const p of [...projects.filter((x) => x.starred), ...projects.filter((x) => !x.starred)]) {
    const label = typeof p.folder === "string" ? p.folder.trim() : "";
    if (!label) {
      order.push(p.id);
      continue;
    }
    const key = label.toLowerCase();
    let group = folders.get(key);
    if (!group) {
      group = folder(newId(), cleanName(label), false, []);
      folders.set(key, group);
      order.push(group.id);
    }
    group.projects.push(p.id);
  }
  return tidyLayout(
    { order, folders: [...folders.values()] },
    projects.map((p) => p.id),
  );
}
