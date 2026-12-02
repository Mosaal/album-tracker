import { albumCount } from "../albums/albumFiles";
import { CollectionStore } from "../albums/albumStore";
import { nextTimestamp } from "../albums/timestamps";
import { findAppleMusicCover as findAppleMusicCoverOnline } from "../api/appleMusic";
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
// Apple Music turns away more than about 20 searches a minute.
const APPLE_MUSIC_EVERY_MS = 3000;
// About as many as MusicBrainz has no cover for, and are looked up there.
const LOOKED_UP_ON_APPLE_MUSIC = 0.1;
// When Apple Music turns a search away, it waits this long before trying
// again, and after this many times in a row, goes without it for the run.
const APPLE_MUSIC_WAIT_MS = 60_000;
const APPLE_MUSIC_TRIES = 3;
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
  /** Looks up an album on Apple Music, when MusicBrainz has no cover for it. */
  findAppleMusicCover?: (
    album: CoverQuery,
    signal: AbortSignal,
  ) => Promise<string | undefined>;
}

const toQuery = ({ title, artist, year }: Album): CoverQuery => ({
  title,
  artist,
  year,
});

/**
 * Looks up covers for albums without one, in the background, and saves them
 * as it goes: on MusicBrainz, several albums at a time, then on Apple Music
 * for those MusicBrainz has no cover for.
 */
export function createCoverFinder({
  store,
  findCovers = findCoversOnline,
  findCover = findCoverOnline,
  findAppleMusicCover = findAppleMusicCoverOnline,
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
  // The albums waiting to be looked up on MusicBrainz with others, those
  // waiting to be looked up there by themselves, those waiting for Apple
  // Music, and every album this run has taken on.
  let queue: string[] = [];
  let alone: string[] = [];
  let appleMusic: string[] = [];
  let seen = new Set<string>();
  // Whether this run has given up on Apple Music.
  let isWithoutAppleMusic = false;
  // Covers found and not saved yet, by album.
  let unsaved = new Map<string, string>();
  let savedAt = 0;
  // When MusicBrainz and Apple Music may next be asked.
  let musicBrainzAt = -Infinity;
  let appleMusicAt = -Infinity;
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
    appleMusic = [];
    isWithoutAppleMusic = false;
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
    // Busy answers from MusicBrainz in a row, which only a search that works
    // resets, and searches Apple Music turned away in a row.
    let busy = 0;
    let appleMusicFailures = 0;

    /** Looks up the next albums on MusicBrainz. False once the run is over. */
    const searchMusicBrainz = async () => {
      const { albums, isAlone } = takeNext();
      if (albums.length === 0) {
        return true;
      }
      musicBrainzAt = Date.now() + LOOKUP_EVERY_MS;
      let batch: CoverBatch;
      try {
        const queries = albums.map(toQuery);
        batch = isAlone
          ? { covers: [await findCover(queries[0], signal)], unsure: [] }
          : await findCovers(queries, signal);
      } catch (error) {
        if (signal.aborted) {
          return false;
        }
        const reason =
          error instanceof MusicBrainzError ? error.reason : "unavailable";
        if (reason === "unavailable" && busy < BUSY_WAITS_MS.length) {
          // Tried again later, while Apple Music carries on.
          musicBrainzAt = Date.now() + BUSY_WAITS_MS[busy++];
          (isAlone ? alone : queue).unshift(...albums.map(({ id }) => id));
          setState({ isWaiting: true });
          return true;
        }
        end(reason);
        return false;
      }
      if (signal.aborted) {
        return false;
      }
      busy = 0;
      const unsure = new Set(batch.unsure);
      let found = 0;
      let settled = 0;
      albums.forEach(({ id }, index) => {
        const coverUrl = batch.covers[index];
        if (coverUrl) {
          unsaved.set(id, coverUrl);
          found++;
          settled++;
        } else if (unsure.has(index)) {
          alone.push(id);
        } else if (isWithoutAppleMusic) {
          settled++;
        } else {
          appleMusic.push(id);
        }
      });
      setState({
        isWaiting: false,
        found: state.found + found,
        done: state.done + settled,
      });
      return true;
    };

    /** Looks up the next album on Apple Music. False once the run is over. */
    const searchAppleMusic = async () => {
      const id = appleMusic.shift()!;
      const album = store.get().albums.find((album) => album.id === id);
      if (!album || album.coverUrl) {
        setState({ done: state.done + 1 });
        return true;
      }
      appleMusicAt = Date.now() + APPLE_MUSIC_EVERY_MS;
      let coverUrl: string | undefined;
      try {
        coverUrl = await findAppleMusicCover(toQuery(album), signal);
      } catch {
        if (signal.aborted) {
          return false;
        }
        if (!navigator.onLine) {
          end("offline");
          return false;
        }
        if (++appleMusicFailures < APPLE_MUSIC_TRIES) {
          // Most likely asked too often, so it's asked again later.
          appleMusicAt = Date.now() + APPLE_MUSIC_WAIT_MS;
          appleMusic.unshift(id);
          return true;
        }
        // It keeps turning the searches away, so this run goes without it.
        isWithoutAppleMusic = true;
        setState({ done: state.done + appleMusic.length + 1 });
        appleMusic = [];
        return true;
      }
      if (signal.aborted) {
        return false;
      }
      appleMusicFailures = 0;
      if (coverUrl) {
        unsaved.set(id, coverUrl);
      }
      setState({
        found: state.found + (coverUrl ? 1 : 0),
        done: state.done + 1,
      });
      return true;
    };

    // Stopping ends the run itself, so this one leaves everything alone once
    // it's stopped: a new run may have started by then.
    while (
      !signal.aborted &&
      (queue.length > 0 || alone.length > 0 || appleMusic.length > 0)
    ) {
      // Whichever can be asked soonest, and MusicBrainz when both can.
      const now = Date.now();
      const musicBrainzFrom = Math.max(musicBrainzAt, now);
      const appleMusicFrom = Math.max(appleMusicAt, now);
      const isAppleMusicNext =
        appleMusic.length > 0 &&
        ((queue.length === 0 && alone.length === 0) ||
          appleMusicFrom < musicBrainzFrom);
      const delay = (isAppleMusicNext ? appleMusicFrom : musicBrainzFrom) - now;
      if (delay > 0) {
        try {
          await wait(delay, signal);
        } catch {
          return;
        }
      }
      const carriesOn = isAppleMusicNext
        ? await searchAppleMusic()
        : await searchMusicBrainz();
      if (!carriesOn) {
        return;
      }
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

/**
 * About how long finding covers for this many albums takes, in milliseconds:
 * Apple Music is asked alongside MusicBrainz, so whichever takes longer.
 */
export const estimateCoverSearch = (count: number) =>
  Math.max(
    (Math.ceil(count / ALBUMS_PER_SEARCH) +
      Math.ceil(count * LOOKED_UP_AGAIN)) *
      LOOKUP_EVERY_MS,
    Math.ceil(count * LOOKED_UP_ON_APPLE_MUSIC) * APPLE_MUSIC_EVERY_MS,
  );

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
