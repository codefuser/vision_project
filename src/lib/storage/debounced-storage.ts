import type { StateStorage } from "zustand/middleware";

/**
 * Reusable debounced localStorage adapter for Zustand persist stores.
 * Prevents synchronous JSON.stringify + I/O from blocking the UI thread
 * during rapid scrolling, typing, dragging, or slider updates.
 */
export function createDebouncedStorage(delayMs = 300): StateStorage {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const pending = new Map<string, string>();

  return {
    getItem: (name) => {
      if (typeof localStorage === "undefined") return null;
      return localStorage.getItem(name);
    },
    setItem: (name, value) => {
      if (typeof localStorage === "undefined") return;
      pending.set(name, value);
      const prev = timers.get(name);
      if (prev) clearTimeout(prev);
      timers.set(
        name,
        setTimeout(() => {
          timers.delete(name);
          const v = pending.get(name);
          pending.delete(name);
          if (v !== undefined) {
            try {
              localStorage.setItem(name, v);
            } catch {
              /* quota / private mode */
            }
          }
        }, delayMs),
      );
    },
    removeItem: (name) => {
      if (typeof localStorage === "undefined") return;
      const prev = timers.get(name);
      if (prev) clearTimeout(prev);
      timers.delete(name);
      pending.delete(name);
      localStorage.removeItem(name);
    },
  };
}
