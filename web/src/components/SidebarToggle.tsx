import { create } from "zustand";

const STORAGE_KEY = "ruri.sidebar-collapsed";

function readInitial(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Whether the left sidebar is smoothly folded away. */
export const useSidebar = create<{
  collapsed: boolean;
  toggle(): void;
  setCollapsed(next: boolean): void;
}>((set) => ({
  collapsed: readInitial(),
  toggle: () =>
    set((s) => {
      const next = !s.collapsed;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return { collapsed: next };
    }),
  setCollapsed: (next) => {
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    set({ collapsed: next });
  },
}));

/**
 * Floating Liquid Glass button that folds the left sidebar smoothly away
 * and brings it back. Always stands outside the sidebar in one fixed spot
 * at the pane's top-left (shortcut: ⌘\ / Ctrl+\).
 */
export function SidebarToggle({ floating = false }: { floating?: boolean }) {
  const collapsed = useSidebar((s) => s.collapsed);
  const toggle = useSidebar((s) => s.toggle);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const key = mac ? "⌘\\" : "Ctrl+\\";
  return (
    <button
      type="button"
      className={`sidebar-toggle${floating ? " floating-sidebar-toggle" : ""}`}
      aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}
      aria-pressed={!collapsed}
      title={`${collapsed ? "Show" : "Hide"} sidebar (${key})`}
      onClick={toggle}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M9 4v16" />
      </svg>
    </button>
  );
}
