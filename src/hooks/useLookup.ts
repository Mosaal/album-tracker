import { useEffect, useEffectEvent, useState } from "react";

/** How looking something up is going. */
export type Lookup<T> =
  | { status: "loading" }
  | { status: "done"; value: T }
  | { status: "error"; error: unknown };

interface CacheEntry<T> {
  promise: Promise<T>;
  /** When it started, as `Date.now()` gives it. */
  startedAt: number;
}

/**
 * Lookups kept while the app is open, by a key for what's looked up, so
 * looking the same thing up again finds it at once. Failures aren't kept,
 * and nor is anything older than `maxAgeMs`.
 */
export interface LookupCache<T> {
  get: (key: string, lookUp: () => Promise<T>) => CacheEntry<T>;
  /** Whether a lookup started then is too old to keep. */
  isStale: (startedAt: number) => boolean;
}

export function createLookupCache<T>(maxAgeMs = Infinity): LookupCache<T> {
  const entries = new Map<string, CacheEntry<T>>();
  const isStale = (startedAt: number) => Date.now() - startedAt > maxAgeMs;
  return {
    isStale,
    get: (key, lookUp) => {
      const kept = entries.get(key);
      if (kept && !isStale(kept.startedAt)) {
        return kept;
      }
      const entry = { promise: lookUp(), startedAt: Date.now() };
      entries.set(key, entry);
      entry.promise.catch(() => {
        if (entries.get(key) === entry) {
          entries.delete(key);
        }
      });
      return entry;
    },
  };
}

/**
 * Looks something up through a cache while the component is mounted, and
 * gives how it's going, and a function that tries again after a failure.
 * The key names what's looked up, so a new key looks up anew. What's shown
 * can go stale while the app is in the background, as on a phone, so it's
 * looked up again when the app is back, if the cache wouldn't keep it.
 */
export function useLookup<T>(
  cache: LookupCache<T>,
  key: string,
  lookUp: () => Promise<T>,
): [lookup: Lookup<T>, retry: () => void] {
  const [result, setResult] = useState<{
    key: string;
    tries: number;
    startedAt: number;
    lookup: Lookup<T>;
  }>();
  const [tries, setTries] = useState(0);
  const start = useEffectEvent((key: string) => cache.get(key, lookUp));

  useEffect(() => {
    let isCurrent = true;
    const { promise, startedAt } = start(key);
    promise.then(
      (value) => {
        if (isCurrent) {
          setResult({
            key,
            tries,
            startedAt,
            lookup: { status: "done", value },
          });
        }
      },
      (error: unknown) => {
        if (isCurrent) {
          setResult({
            key,
            tries,
            startedAt,
            lookup: { status: "error", error },
          });
        }
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [key, tries]);

  const startedAt = result?.startedAt;
  useEffect(() => {
    if (startedAt === undefined) {
      return;
    }
    const refresh = () => {
      if (document.visibilityState === "visible" && cache.isStale(startedAt)) {
        setTries((tries) => tries + 1);
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [cache, startedAt]);

  const retry = () => setTries((tries) => tries + 1);
  const isCurrent = result?.key === key && result.tries === tries;
  return [isCurrent ? result.lookup : { status: "loading" }, retry];
}
