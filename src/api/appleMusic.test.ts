import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  findAppleMusicCover,
  findAppleMusicOffer,
  searchAppleMusic,
} from "./appleMusic";

const fetchMock = vi.fn<typeof fetch>();

const artwork = (id: string) =>
  `https://is1-ssl.mzstatic.com/image/thumb/Music/${id}/source/100x100bb.jpg`;
const album = (
  id: number,
  collectionName: string,
  artistName: string,
  releaseDate?: string,
) => ({
  collectionId: id,
  collectionName,
  artistName,
  releaseDate,
  artworkUrl100: artwork(String(id)),
});
const found = (results: object[]) =>
  new Response(JSON.stringify({ resultCount: results.length, results }));

const searched = () => new URL(String(fetchMock.mock.calls[0][0]));

describe("searchAppleMusic", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(navigator, "language", "get").mockReturnValue("pt-PT");
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("searches the albums in the store for the device's region", async () => {
    fetchMock.mockResolvedValue(found([]));

    await searchAppleMusic("Kid A", "Radiohead");

    expect(searched().origin + searched().pathname).toBe(
      "https://itunes.apple.com/search",
    );
    expect(Object.fromEntries(searched().searchParams)).toEqual({
      term: "Radiohead Kid A",
      entity: "album",
      country: "PT",
      limit: "10",
    });
  });

  it("turns albums into covers, at the picker's and the album's sizes", async () => {
    fetchMock.mockResolvedValue(
      found([
        album(1, "Kid A", "Radiohead", "2000-10-02T07:00:00Z"),
        album(2, "Kid A - Single", "Radiohead"),
        album(3, "Kid A - EP", "Radiohead"),
        { ...album(4, "Kid A Mnesia", "Radiohead"), artworkUrl100: undefined },
      ]),
    );

    await expect(searchAppleMusic("Kid A", "Radiohead")).resolves.toEqual([
      {
        id: "apple-1",
        title: "Kid A",
        artist: "Radiohead",
        year: "2000",
        types: ["Album"],
        source: "appleMusic",
        thumbnailUrl: artwork("1").replace("100x100bb", "250x250bb"),
        imageUrl: artwork("1").replace("100x100bb", "500x500bb"),
      },
      expect.objectContaining({ id: "apple-2", types: ["Single"] }),
      expect.objectContaining({ id: "apple-3", types: ["EP"] }),
    ]);
  });

  // It matches the words anywhere.
  it("keeps only albums with the title in theirs, by the artist", async () => {
    fetchMock.mockResolvedValue(
      found([
        album(1, "Kid A", "Radiohead"),
        album(2, "KID A MNESIA", "Radiohead"),
        album(3, "A Moon Shaped Pool", "Radiohead"),
        album(
          4,
          "Rockabye Baby! Lullaby Renditions of Kid A",
          "Rockabye Baby!",
        ),
      ]),
    );

    await expect(searchAppleMusic("Kid A", "radiohead")).resolves.toEqual([
      expect.objectContaining({ id: "apple-1" }),
      expect.objectContaining({ id: "apple-2" }),
    ]);
  });

  // As it does when asked too often.
  it("fails when Apple turns the search away", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 403 }));

    await expect(searchAppleMusic("Kid A", "Radiohead")).rejects.toThrow(
      "Apple Music's search failed with 403",
    );
  });

  it("says when it's offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(searchAppleMusic("Kid A", "Radiohead")).rejects.toMatchObject({
      reason: "offline",
    });
  });
});

describe("findAppleMusicCover", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("takes the cover of the same album, before its single", async () => {
    fetchMock.mockResolvedValue(
      found([
        album(1, "Heroes - Single", "David Bowie", "1977-09-23"),
        album(2, "KID A MNESIA", "Radiohead"),
        album(3, "\u201cHeroes\u201d (2017 Remaster)", "David Bowie", "1977"),
      ]),
    );

    await expect(
      findAppleMusicCover({
        title: "Heroes (Deluxe Edition)",
        artist: "David Bowie",
        year: 1977,
      }),
    ).resolves.toBe(artwork("3").replace("100x100bb", "500x500bb"));
    // Searched for the album, not the edition.
    expect(searched().searchParams.get("term")).toBe("David Bowie Heroes");
  });

  it("finds nothing when no result is the same album", async () => {
    fetchMock.mockResolvedValue(found([album(1, "Kid A Mnesia", "Radiohead")]));

    await expect(
      findAppleMusicCover({ title: "Kid A", artist: "Radiohead" }),
    ).resolves.toBeUndefined();
  });
});

/** An album in the iTunes Store, for this price in euros, if it's sold. */
const forSale = (
  id: number,
  collectionName: string,
  collectionPrice?: number,
) => ({
  ...album(id, collectionName, "Radiohead", "2000-10-02T07:00:00Z"),
  collectionPrice,
  currency: "EUR",
  collectionViewUrl: `https://music.apple.com/pt/album/kid-a/${id}?uo=4`,
});

describe("findAppleMusicOffer", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("gives the album's price, and opens it in the iTunes Store", async () => {
    fetchMock.mockResolvedValue(found([forSale(1, "Kid A", 10.99)]));

    await expect(
      findAppleMusicOffer({ title: "Kid A", artist: "Radiohead" }),
    ).resolves.toEqual({
      price: { value: 10.99, currency: "EUR" },
      url: "https://music.apple.com/pt/album/kid-a/1?uo=4&app=itunes",
    });
  });

  it("skips its single, and versions that aren't for sale", async () => {
    fetchMock.mockResolvedValue(
      found([
        forSale(1, "Kid A"),
        forSale(2, "Kid A - Single", 1.29),
        forSale(3, "Kid A (Remastered)", 9.99),
      ]),
    );

    await expect(
      findAppleMusicOffer({ title: "Kid A", artist: "Radiohead" }),
    ).resolves.toMatchObject({ price: { value: 9.99 } });
  });

  it("finds nothing when the album isn't for sale", async () => {
    fetchMock.mockResolvedValue(found([forSale(1, "Kid A")]));

    await expect(
      findAppleMusicOffer({ title: "Kid A", artist: "Radiohead" }),
    ).resolves.toBeUndefined();
  });
});
