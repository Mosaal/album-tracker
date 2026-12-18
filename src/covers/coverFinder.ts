import { albumCount } from "../albums/albumFiles";
import { CollectionStore } from "../albums/albumStore";
import { nextTimestamp } from "../albums/timestamps";
import {
  ALBUMS_PER_SEARCH,
  CoverBatch,
  CoverQuery,
  findCover as findCoverOnline,
  findCovers as findCoversOnline,
} from "../api/coverArt";
import { MusicBrainzError } from "../api/musicBrainz";
import { Album } from "../types";
import { wait } from "../utils/wait";

// MusicBrainz asks for one request a second at most.
export const LOOKUP_EVERY_MS = 1100;
// About as many as are looked up again by themselves, as the search for
// several couldn't vouch for them: 4 in 100 when measured, so a few spare.
const LOOKED_UP_AGAIN = 0.1;
// When MusicBrainz is busy for longer than its own retries cover, it waits
// this long before trying the album again, then longer, and then gives up.
const BUSY_WAITS_MS = [30_000, 60_000, 120_000];
// Covers found are saved together, so the screen and sync don't redo their
// work for each one: once this many are waiting, or this long after the last.
const SAVE_AT = 20;
const SAVE_AFTER_MS = 30_000;

export interface CoverFinderState {
  isFinding: boolean;
  /** Whether it's waiting for MusicBrainz, which is busy. */
  isWaiting: boolean;
  /** Albums looked up so far, in this run or the last, of `total`. */
  done: number;
  total: number;
  /** Covers found so far, in this run or the last. */
  found: number;
}

/** How a run ended: by itself, stopped, or because the network failed. */
export type CoverFinderEnd = "done" | "stopped" | MusicBrainzError["reason"];

export interface CoverFinder {
  getState: () => CoverFinderState;
  subscribe: (listener: () => void) => () => void;
  /**
   * Looks up covers for these albums, after any already waiting. Albums that
   * have a cover by the time their turn comes are skipped.
   */
  find: (ids: string[]) => void;
  /** Stops looking, keeping the covers found. */
  stop: () => void;
  /** Calls the listener each time a run ends. */
  onEnd: (
    listener: (end: CoverFinderEnd, state: CoverFinderState) => void,
  ) => () => void;
}

interface CoverFinderOptions {
  store: CollectionStore;
  /** Looks up several albums with one search. */
  findCovers?: (
    albums: CoverQuery[],
    signal: AbortSignal,
  ) => Promise<CoverBatch>;
  /** Looks up an album by itself, when looking it up with others was unsure. */
  findCover?: (
    album: CoverQuery,
    signal: AbortSignal,
  ) => Promise<string | undefined>;
}

/**
 * Looks up covers for albums without one, in the background, several albums
 * at a time, and saves them as it goes.
 */
export function createCoverFinder({
  store,
  findCovers = findCoversOnline,
  findCover = findCoverOnline,
}: CoverFinderOptions): CoverFinder {
  let state: CoverFinderState = {
    isFinding: false,
    isWaiting: false,
    done: 0,
    total: 0,
    found: 0,
  };
  const listeners = new Set<() => void>();
  const endListeners = new Set<
    (end: CoverFinderEnd, state: CoverFinderState) => void
  >();
  // The albums waiting to be looked up with others, those waiting to be
  // looked up by themselves, and every album this run has taken on.
  let queue: string[] = [];
  let alone: string[] = [];
  let seen = new Set<string>();
  // Covers found and not saved yet, by album.
  let unsaved = new Map<string, string>();
  let savedAt = 0;
  let lookedUpAt = -Infinity;
  let controller: AbortController | undefined;

  const setState = (change: Partial<CoverFinderState>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };

  /** Gives the albums found their covers, unless they got one meanwhile. */
  const save = () => {
    savedAt = Date.now();
    if (unsaved.size === 0) {
      return;
    }
    const covers = unsaved;
    unsaved = new Map();
    const changes = (album: Album) => covers.has(album.id) && !album.coverUrl;
    try {
      store.update((current) => {
        if (!current.albums.some(changes)) {
          return current;
        }
        const now = nextTimestamp(current);
        return {
          ...current,
          albums: current.albums.map((album) =>
            changes(album)
              ? { ...album, coverUrl: covers.get(album.id), updatedAt: now }
              : album,
          ),
        };
      });
    } catch {
      // The browser's storage is full, so these covers can't be kept.
    }
  };

  const end = (how: CoverFinderEnd) => {
    controller = undefined;
    queue = [];
    alone = [];
    seen = new Set();
    save();
    setState({ isFinding: false, isWaiting: false });
    endListeners.forEach((listener) => listener(how, state));
  };

  /**
   * The next albums to look up, and whether by themselves: those an unsure
   * search left come first. Albums deleted, or given a cover, meanwhile are
   * done without one.
   */
  const takeNext = () => {
    const isAlone = alone.length > 0;
    const waiting = isAlone ? alone : queue;
    const byId = new Map(store.get().albums.map((album) => [album.id, album]));
    const albums: Album[] = [];
    let skipped = 0;
    while (
      waiting.length > 0 &&
      albums.length < (isAlone ? 1 : ALBUMS_PER_SEARCH)
    ) {
      const album = byId.get(waiting.shift()!);
      if (album && !album.coverUrl) {
        albums.push(album);
      } else {
        skipped++;
      }
    }
    if (skipped > 0) {
      setState({ done: state.done + skipped });
    }
    return { albums, isAlone };
  };

  const run = async (signal: AbortSignal) => {
    // Busy answers in a row, which only a lookup that works resets.
    let busy = 0;
    // Stopping ends the run itself, so this one leaves everything alone once
    // it's stopped: a new run may have started by then.
    while (!signal.aborted && (queue.length > 0 || alone.length > 0)) {
      const { albums, isAlone } = takeNext();
      if (albums.length === 0) {
        continue;
      }
      let batch: CoverBatch;
      try {
        const delay = lookedUpAt + LOOKUP_EVERY_MS - Date.now();
        if (delay > 0) {
          await wait(delay, signal);
        }
        lookedUpAt = Date.now();
        const queries = albums.map(({ title, artist, year }) => ({
          title,
          artist,
          year,
        }));
        batch = isAlone
          ? { covers: [await findCover(queries[0], signal)], unsure: [] }
          : await findCovers(queries, signal);
        busy = 0;
      } catch (error) {
        if (signal.aborted) {
          return;
        }
        const reason =
          error instanceof MusicBrainzError ? error.reason : "unavailable";
        if (reason === "unavailable" && busy < BUSY_WAITS_MS.length) {
          setState({ isWaiting: true });
          try {
            await wait(BUSY_WAITS_MS[busy++], signal);
          } catch {
            return;
          }
          setState({ isWaiting: false });
          (isAlone ? alone : queue).unshift(...albums.map(({ id }) => id));
          continue;
        }
        end(reason);
        return;
      }
      if (signal.aborted) {
        return;
      }
      let found = 0;
      batch.covers.forEach((coverUrl, index) => {
        if (coverUrl) {
          unsaved.set(albums[index].id, coverUrl);
          found++;
        }
      });
      alone.push(...batch.unsure.map((index) => albums[index].id));
      setState({
        found: state.found + found,
        done: state.done + albums.length - batch.unsure.length,
      });
      if (
        unsaved.size >= SAVE_AT ||
        (unsaved.size > 0 && Date.now() - savedAt >= SAVE_AFTER_MS)
      ) {
        save();
      }
    }
    if (!signal.aborted) {
      end("done");
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onEnd(listener) {
      endListeners.add(listener);
      return () => endListeners.delete(listener);
    },
    find(ids) {
      const added = [...new Set(ids)].filter((id) => !seen.has(id));
      if (added.length === 0) {
        return;
      }
      added.forEach((id) => seen.add(id));
      queue.push(...added);
      if (controller) {
        setState({ total: state.total + added.length });
        return;
      }
      controller = new AbortController();
      savedAt = Date.now();
      setState({
        isFinding: true,
        isWaiting: false,
        done: 0,
        total: added.length,
        found: 0,
      });
      void run(controller.signal);
    },
    stop() {
      controller?.abort();
      if (controller) {
        end("stopped");
      }
    },
  };
}

/** About how long finding covers for this many albums takes, in milliseconds. */
export const estimateCoverSearch = (count: number) =>
  (Math.ceil(count / ALBUMS_PER_SEARCH) + Math.ceil(count * LOOKED_UP_AGAIN)) *
  LOOKUP_EVERY_MS;

/** Says how a run of the cover finder ended. */
export function describeCoverSearch(
  end: CoverFinderEnd,
  { found, total }: CoverFinderState,
) {
  const carryOn = "Find missing covers, in the ⋯ menu, carries on later.";
  if (end === "offline") {
    return `Stopped finding covers, as the browser is offline. ${carryOn}`;
  }
  if (end === "unavailable") {
    return `Stopped finding covers, as MusicBrainz isn't answering. ${carryOn}`;
  }
  if (end === "stopped") {
    return found === 0
      ? "Stopped finding covers."
      : `Stopped finding covers, after finding ${found}.`;
  }
  if (found === 0) {
    return total === 1
      ? "Couldn't find a cover for the album."
      : `Couldn't find covers for the ${albumCount(total)}.`;
  }
  if (found === total) {
    return total === 1
      ? "Found the album's cover."
      : `Found covers for all ${albumCount(total)}.`;
  }
  return `Found covers for ${found.toLocaleString()} of ${albumCount(total)}.`;
}
