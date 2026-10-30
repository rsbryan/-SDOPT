"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";

const STORAGE_KEY = "sdopt:beach";

/** Where a selection came from, so the map only flies when the sidebar asked it to. */
export type SelectionSource = "initial" | "map" | "sidebar";

interface SelectionValue {
  selectedId: string | null;
  source: SelectionSource;
  select: (id: string, source: SelectionSource) => void;
}

const SelectionContext = createContext<SelectionValue | null>(null);

function readStored(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStored(id: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private mode or blocked storage: the choice simply is not remembered.
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function SelectionProvider({
  ids,
  defaultId,
  children,
}: {
  ids: readonly string[];
  defaultId: string | null;
  children: React.ReactNode;
}) {
  // The server has no storage, so the first client render matches it and the
  // remembered beach takes over right after hydration.
  const stored = useSyncExternalStore(subscribe, readStored, () => null);
  const [choice, setChoice] = useState<{ id: string; source: SelectionSource } | null>(null);

  const select = useCallback((id: string, source: SelectionSource) => {
    setChoice({ id, source });
    writeStored(id);
  }, []);

  const value = useMemo(() => {
    if (choice) return { selectedId: choice.id, source: choice.source, select };
    const restored = stored && ids.includes(stored) ? stored : defaultId;
    return { selectedId: restored, source: "initial" as const, select };
  }, [choice, stored, ids, defaultId, select]);
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection(): SelectionValue {
  const value = useContext(SelectionContext);
  if (!value) throw new Error("useSelection must be used inside SelectionProvider");
  return value;
}
