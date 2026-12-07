import {useCallback, useSyncExternalStore} from 'react';

// A setting remembered per browser in localStorage, for preferences about how
// you like to work rather than facts about the data. Values are primitives
// stored as `String(value)`; `parse` turns the stored string back into a
// value, or undefined if it's missing or invalid, and then `fallback` applies.
//
// An external store rather than state + effect, so a client-side render shows
// the remembered value straight away instead of starting on the fallback and
// swapping it. Only a server-rendered load starts on the fallback, so
// hydration matches. Every component using the same key stays in sync, also
// across tabs.
type Primitive = string | number | boolean;

const listeners = new Map<string, Set<() => void>>();

function read<T extends Primitive>(
  key: string,
  parse: (raw: string) => T | undefined,
  fallback: T,
): T {
  try {
    const raw = window.localStorage.getItem(key);
    return (raw != null ? parse(raw) : undefined) ?? fallback;
  } catch {
    // Storage disabled (e.g. private-mode Safari): fall back to the default.
    return fallback;
  }
}

function write(key: string, value: Primitive) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Full or disabled storage costs the memory, not the setting.
  }
  listeners.get(key)?.forEach((l) => l());
}

function subscribe(key: string, listener: () => void) {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  // Changes made in other tabs, too.
  const onStorage = (e: StorageEvent) => {
    if (e.key === key) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    set.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useStoredValue<T extends Primitive>(
  key: string,
  parse: (raw: string) => T | undefined,
  fallback: T,
): [T, (value: T) => void] {
  const value = useSyncExternalStore(
    useCallback((listener) => subscribe(key, listener), [key]),
    () => read(key, parse, fallback),
    () => fallback,
  );
  const set = useCallback((next: T) => write(key, next), [key]);
  return [value, set];
}

export const parseBoolean = (raw: string) =>
  raw === 'true' ? true : raw === 'false' ? false : undefined;

export const parseNumber = (raw: string) => {
  const n = Number(raw);
  return raw !== '' && Number.isFinite(n) ? n : undefined;
};
