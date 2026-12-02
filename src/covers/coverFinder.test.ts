import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCollectionStore } from "../albums/albumStore";
import { CoverBatch, CoverQuery } from "../api/coverArt";
import { MusicBrainzError } from "../api/musicBrainz";
import { Album } from "../types";
import {
  CoverFinderState,
  createCoverFinder,
  describeCoverSearch,
  LOOKUP_EVERY_MS,
} from "./coverFinder";

const NOW = "2026-03-01T10:00:00.000Z";

const album = (id: string, details: Partial<Album> = {}): Album => ({
  id,
  title: `Album ${id}`,
  artist: "Artist",
  status: "owned",
  ...details,
});

const albums = (count: number) =>
  Array.from({ length: count }, (_, index) => album(String(index + 1)));

const coverOf = (title: string) => `https://example.com/${title}.jpg`;

type FindCovers = (albums: CoverQuery[]) => Promise<CoverBatch>;

function setUp(
  albums: Album[],
  findCovers: FindCovers = vi.fn(findAllBut()),
  findCover = vi.fn(),
  findAppleMusicCover: (
    album: CoverQuery,
  ) => Promise<string | undefined> = vi.fn(async () => undefined),
) {
  localStorage.setItem("album-tracker:albums", JSON.stringify(albums));
  const store = createCollectionStore();
  const finder = createCoverFinder({
    store,
    findCovers,
    findCover,
    findAppleMusicCover,
  });
  const ended = vi.fn();
  finder.onEnd(ended);
  const covers = () =>
    Object.fromEntries(
      store.get().albums.map(({ id, coverUrl }) => [id, coverUrl]),
    );
  return { store, finder, ended, covers };
}

/** Finds a cover for every album, but for those named here. */
const findAllBut =
  (...missing: string[]) =>
  async (albums: CoverQuery[]): Promise<CoverBatch> => ({
    covers: albums.map(({ title }) =>
      missing.includes(title) ? undefined : coverOf(title),
    ),
    unsure: [],
  });

const titles = (findCovers: ReturnType<typeof vi.fn>) =>
  findCovers.mock.calls.map(([queries]) =>
    (queries as CoverQuery[]).map(({ title }) => title),
  );

describe("createCoverFinder", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("looks up albums without a cover ten at a time, a second apart, and saves those it finds", async () => {
    const findCovers = vi.fn(findAllBut("Album 4"));
    const collection = albums(13);
    collection[1].coverUrl = "https://example.com/mine.jpg";
    collection[2].year = 1959;
    const { finder, ended, covers, store } = setUp(collection, findCovers);

    finder.find(collection.map(({ id }) => id));
    expect(finder.getState()).toMatchObject({
      isFinding: true,
      isWaiting: false,
      total: 13,
      found: 0,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(findCovers).toHaveBeenCalledTimes(1);
    expect(finder.getState()).toMatchObject({ done: 11, found: 9 });
    await vi.advanceTimersByTimeAsync(LOOKUP_EVERY_MS - 1);
    expect(findCovers).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    // Album 2 already had a cover, so it wasn't looked up.
    expect(titles(findCovers)).toEqual([
      [1, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => `Album ${n}`),
      ["Album 12", "Album 13"],
    ]);
    expect(findCovers.mock.calls[0][0][1]).toEqual({
      title: "Album 3",
      artist: "Artist",
      year: 1959,
    });
    const state = {
      isFinding: false,
      isWaiting: false,
      done: 13,
      total: 13,
      found: 11,
    };
    expect(finder.getState()).toEqual(state);
    expect(ended).toHaveBeenCalledExactlyOnceWith("done", state);
    expect(covers()).toMatchObject({
      1: coverOf("Album 1"),
      2: "https://example.com/mine.jpg",
      3: coverOf("Album 3"),
      4: undefined,
      13: coverOf("Album 13"),
    });
    // Saved, and stamped, at the end of the run.
    const savedAt = new Date(Date.parse(NOW) + LOOKUP_EVERY_MS).toISOString();
    expect(
      store
        .get()
        .albums.slice(0, 4)
        .map(({ updatedAt }) => updatedAt),
    ).toEqual([savedAt, undefined, savedAt, undefined]);
  });

  it("looks up by itself each album the search was unsure of", async () => {
    const findCovers = vi.fn(async () => ({
      covers: [coverOf("Album 1"), undefined, undefined],
      unsure: [1],
    }));
    const findCover = vi.fn(async () => coverOf("Album 2"));
    const { finder, covers } = setUp(albums(3), findCovers, findCover);

    finder.find(["1", "2", "3"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(finder.getState()).toMatchObject({ done: 2, found: 1 });
    expect(findCover).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LOOKUP_EVERY_MS);

    expect(findCover).toHaveBeenCalledExactlyOnceWith(
      { title: "Album 2", artist: "Artist", year: undefined },
      expect.any(AbortSignal),
    );
    expect(finder.getState()).toMatchObject({
      isFinding: false,
      done: 3,
      found: 2,
    });
    expect(covers()).toEqual({
      1: coverOf("Album 1"),
      2: coverOf("Album 2"),
      3: undefined,
    });
  });

  it("looks up on Apple Music those MusicBrainz has no cover for, a search every 3 seconds", async () => {
    const findCovers = vi.fn(findAllBut("Album 3", "Album 4", "Album 5"));
    const findAppleMusicCover = vi.fn(async ({ title }: CoverQuery) =>
      title === "Album 4" ? undefined : `https://apple.example/${title}.jpg`,
    );
    const collection = albums(12);
    const { finder, ended, covers } = setUp(
      collection,
      findCovers,
      vi.fn(),
      findAppleMusicCover,
    );
    const appleMusicCalls = () =>
      findAppleMusicCover.mock.calls.map(([{ title }]) => title);

    finder.find(collection.map(({ id }) => id));
    // Apple Music is asked while MusicBrainz waits its second.
    await vi.advanceTimersByTimeAsync(0);
    expect(appleMusicCalls()).toEqual(["Album 3"]);
    await vi.advanceTimersByTimeAsync(LOOKUP_EVERY_MS);
    expect(findCovers).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3000 - LOOKUP_EVERY_MS - 1);
    expect(appleMusicCalls()).toEqual(["Album 3"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(appleMusicCalls()).toEqual(["Album 3", "Album 4"]);
    await vi.advanceTimersByTimeAsync(3000);

    expect(appleMusicCalls()).toEqual(["Album 3", "Album 4", "Album 5"]);
    expect(ended).toHaveBeenCalledExactlyOnceWith(
      "done",
      expect.objectContaining({ done: 12, total: 12, found: 11 }),
    );
    expect(covers()).toMatchObject({
      2: coverOf("Album 2"),
      3: "https://apple.example/Album 3.jpg",
      4: undefined,
      5: "https://apple.example/Album 5.jpg",
    });
  });

  it("goes without Apple Music when it keeps turning searches away", async () => {
    const findAppleMusicCover = vi
      .fn()
      .mockRejectedValue(new Error("Apple Music's search failed with 403"));
    const { finder, ended } = setUp(
      albums(3),
      vi.fn(findAllBut("Album 1", "Album 2", "Album 3")),
      vi.fn(),
      findAppleMusicCover,
    );

    finder.find(["1", "2", "3"]);
    // Tried again after a minute, twice, then left out.
    await vi.advanceTimersByTimeAsync(120_000 - 1);
    expect(findAppleMusicCover).toHaveBeenCalledTimes(2);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(findAppleMusicCover).toHaveBeenCalledTimes(3);
    expect(ended).toHaveBeenCalledExactlyOnceWith(
      "done",
      expect.objectContaining({ done: 3, total: 3, found: 0 }),
    );
  });

  it("saves covers as it goes: 20 at a time, or after 30 seconds", async () => {
    // Only the first 20, and album 30, have covers.
    const findCovers = vi.fn(async (queries: CoverQuery[]) => ({
      covers: queries.map(({ title }) =>
        Number(title.split(" ")[1]) <= 20 || title === "Album 30"
          ? coverOf(title)
          : undefined,
      ),
      unsure: [],
    }));
    const collection = albums(400);
    const { finder, covers } = setUp(collection, findCovers);
    const saved = () => Object.values(covers()).filter(Boolean).length;

    finder.find(collection.map(({ id }) => id));
    // The 20th cover is found by the second search.
    await vi.advanceTimersByTimeAsync(LOOKUP_EVERY_MS - 1);
    expect(saved()).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved()).toBe(20);
    // Album 30's cover waits until 30 seconds after the last save, which the
    // 30th search reaches.
    await vi.advanceTimersByTimeAsync(28 * LOOKUP_EVERY_MS - 1);
    expect(saved()).toBe(20);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved()).toBe(21);
  });

  it("leaves a cover set while it was looking", async () => {
    let answer!: (batch: CoverBatch) => void;
    const findCovers = vi.fn(
      () => new Promise<CoverBatch>((resolve) => (answer = resolve)),
    );
    const { finder, store, covers } = setUp(albums(2), findCovers);

    finder.find(["1", "2"]);
    await vi.advanceTimersByTimeAsync(0);
    store.update((current) => ({
      ...current,
      albums: current.albums.map((album) =>
        album.id === "1"
          ? { ...album, coverUrl: "https://example.com/mine.jpg" }
          : album,
      ),
    }));
    answer({
      covers: [coverOf("Album 1"), coverOf("Album 2")],
      unsure: [],
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(covers()).toEqual({
      1: "https://example.com/mine.jpg",
      2: coverOf("Album 2"),
    });
  });

  it("stops when asked, keeping the covers found", async () => {
    const findCovers = vi.fn(findAllBut());
    const collection = albums(12);
    const { finder, ended, covers } = setUp(collection, findCovers);

    finder.find(collection.map(({ id }) => id));
    await vi.advanceTimersByTimeAsync(0);
    finder.stop();
    await vi.advanceTimersByTimeAsync(10 * LOOKUP_EVERY_MS);

    expect(findCovers).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledExactlyOnceWith("stopped", {
      isFinding: false,
      isWaiting: false,
      done: 10,
      total: 12,
      found: 10,
    });
    expect(covers()).toMatchObject({
      10: coverOf("Album 10"),
      11: undefined,
      12: undefined,
    });
  });

  it("waits for MusicBrainz while it's busy, then carries on", async () => {
    const busy = new MusicBrainzError("unavailable", "MusicBrainz failed");
    const findCovers = vi
      .fn()
      .mockRejectedValueOnce(busy)
      .mockRejectedValueOnce(busy)
      .mockImplementation(findAllBut());
    const { finder, covers } = setUp(albums(2), findCovers);

    finder.find(["1", "2"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(finder.getState()).toMatchObject({ isWaiting: true, done: 0 });
    // Tries again after 30 seconds, then after a minute.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(findCovers).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(titles(findCovers)).toEqual(Array(3).fill(["Album 1", "Album 2"]));
    expect(finder.getState()).toMatchObject({
      isFinding: false,
      isWaiting: false,
      done: 2,
      found: 2,
    });
    expect(covers()).toEqual({
      1: coverOf("Album 1"),
      2: coverOf("Album 2"),
    });
  });

  it("stops when MusicBrainz stays busy, keeping the covers found", async () => {
    const findCovers = vi
      .fn()
      .mockImplementationOnce(findAllBut())
      .mockRejectedValue(
        new MusicBrainzError("unavailable", "MusicBrainz failed with 503"),
      );
    const collection = albums(12);
    const { finder, ended, covers } = setUp(collection, findCovers);

    finder.find(collection.map(({ id }) => id));
    // The second search, then three tries after waiting 30 seconds, 1 and 2
    // minutes.
    await vi.advanceTimersByTimeAsync(LOOKUP_EVERY_MS + 210_000 - 1);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(findCovers).toHaveBeenCalledTimes(5);
    expect(ended).toHaveBeenCalledExactlyOnceWith(
      "unavailable",
      expect.objectContaining({ isFinding: false, found: 10 }),
    );
    expect(covers()).toMatchObject({
      10: coverOf("Album 10"),
      11: undefined,
      12: undefined,
    });
  });

  it("stops straight away when the browser is offline", async () => {
    const findCovers = vi
      .fn()
      .mockRejectedValue(
        new MusicBrainzError("offline", "The browser is offline"),
      );
    const { finder, ended } = setUp(albums(2), findCovers);

    finder.find(["1", "2"]);
    await vi.advanceTimersByTimeAsync(0);

    expect(findCovers).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith("offline", expect.anything());
  });

  it("adds albums to a run that's going, looking each up once", async () => {
    const findCovers = vi.fn(findAllBut());
    const { finder } = setUp(albums(2), findCovers);

    finder.find(["1"]);
    finder.find(["1", "2", "2"]);
    expect(finder.getState().total).toBe(2);
    await vi.advanceTimersByTimeAsync(10 * LOOKUP_EVERY_MS);

    expect(titles(findCovers)).toEqual([["Album 1"], ["Album 2"]]);
    expect(finder.getState()).toMatchObject({ done: 2, found: 2 });
  });
});

describe("describeCoverSearch", () => {
  const state = (found: number, total: number): CoverFinderState => ({
    isFinding: false,
    isWaiting: false,
    done: total,
    total,
    found,
  });

  it.each([
    ["done", state(9, 12), "Found covers for 9 of 12 albums."],
    ["done", state(12, 12), "Found covers for all 12 albums."],
    ["done", state(1, 1), "Found the album's cover."],
    ["done", state(0, 12), "Couldn't find covers for the 12 albums."],
    ["done", state(0, 1), "Couldn't find a cover for the album."],
    ["stopped", state(3, 12), "Stopped finding covers, after finding 3."],
    ["stopped", state(0, 12), "Stopped finding covers."],
    [
      "offline",
      state(3, 12),
      "Stopped finding covers, as the browser is offline. Find missing covers, in the ⋯ menu, carries on later.",
    ],
  ] as const)("says how a run that ended %s went", (end, result, message) => {
    expect(describeCoverSearch(end, result)).toBe(message);
  });
});
