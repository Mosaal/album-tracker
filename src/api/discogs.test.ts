import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  connectDiscogs,
  discogsSearchUrl,
  discogsShopUrl,
  findDiscogsOffer,
} from "./discogs";

const fetchMock = vi.fn<typeof fetch>();

const ACCOUNT = { token: "secret", username: "digger", currency: "EUR" };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

/** Answers each request by its path, and searches by the type searched. */
function discogs(answers: Record<string, unknown>) {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input));
    const path = url.pathname.slice(1);
    const key =
      path === "database/search"
        ? `${path}?type=${url.searchParams.get("type")}`
        : path;
    return key in answers ? json(answers[key]) : json({}, 404);
  });
}

const requested = () =>
  fetchMock.mock.calls.map(([input, init]) => ({
    url: new URL(String(input)),
    headers: new Headers(init?.headers),
  }));

const result = (
  id: number,
  title: string,
  year?: string,
  format?: string[],
) => ({ id, title, year, format, type: "master" });

describe("connectDiscogs", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("checks the token, and finds whose it is and the currency they buy in", async () => {
    discogs({
      "oauth/identity": { id: 1, username: "digger" },
      "users/digger": { username: "digger", curr_abbr: "EUR" },
    });

    await expect(connectDiscogs("secret")).resolves.toEqual(ACCOUNT);
    expect(
      requested().map(({ url, headers }) => [
        url.href,
        headers.get("Authorization"),
      ]),
    ).toEqual([
      ["https://api.discogs.com/oauth/identity", "Discogs token=secret"],
      ["https://api.discogs.com/users/digger", "Discogs token=secret"],
    ]);
  });

  it("gives prices in dollars when the account's currency is unknown", async () => {
    discogs({
      "oauth/identity": { id: 1, username: "digger" },
      "users/digger": { username: "digger", curr_abbr: "XYZ" },
    });

    await expect(connectDiscogs("secret")).resolves.toMatchObject({
      currency: "USD",
    });
  });

  it.each([
    [401, "unauthorized"],
    [429, "busy"],
    [502, "unavailable"],
  ])("explains a %i as %s", async (status, reason) => {
    fetchMock.mockResolvedValue(json({ message: "No" }, status));

    await expect(connectDiscogs("secret")).rejects.toMatchObject({ reason });
  });

  it("says when it's offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(connectDiscogs("secret")).rejects.toMatchObject({
      reason: "offline",
    });
  });

  // Discogs turns a token away without the headers that let the app read
  // its answer, so the request fails as if it hadn't got through.
  it("tells a token Discogs turns away from Discogs being down", async () => {
    fetchMock.mockImplementation(async (_, init) => {
      if (new Headers(init?.headers).has("Authorization")) {
        throw new TypeError("Failed to fetch");
      }
      return json({ message: "You must authenticate" }, 401);
    });
    await expect(connectDiscogs("wrong")).rejects.toMatchObject({
      reason: "unauthorized",
    });

    fetchMock.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(connectDiscogs("secret")).rejects.toMatchObject({
      reason: "unavailable",
    });
  });
});

describe("findDiscogsOffer", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("finds the album's master release, and what's for sale, in the account's currency", async () => {
    discogs({
      "database/search?type=master": {
        results: [
          result(1, "Radiohead - Kid A Mnesia", "2021", ["Vinyl", "Album"]),
          result(2, "Radiohead - Kid A", "2000", ["CD", "Album"]),
        ],
      },
      "masters/2": {
        id: 2,
        uri: "https://www.discogs.com/master/2-Radiohead-Kid-A",
        num_for_sale: 412,
        lowest_price: 9.5,
      },
    });

    await expect(
      findDiscogsOffer(
        { title: "Kid A (Remastered)", artist: "Radiohead", year: 2000 },
        ACCOUNT,
      ),
    ).resolves.toEqual({
      kind: "master",
      id: 2,
      url: "https://www.discogs.com/master/2-Radiohead-Kid-A",
      forSale: 412,
      lowestPrice: { value: 9.5, currency: "EUR" },
    });
    const [search, master] = requested().map(({ url }) => url);
    expect(Object.fromEntries(search.searchParams)).toEqual({
      type: "master",
      release_title: "Kid A",
      artist: "Radiohead",
      per_page: "10",
    });
    expect(master.searchParams.get("curr_abbr")).toBe("EUR");
  });

  // Discogs numbers artists who share a name, and stars names credited
  // differently.
  it("matches artists however Discogs marks their names", async () => {
    discogs({
      "database/search?type=master": {
        results: [result(3, "Nirvana (2)* - Nevermind", "1991")],
      },
      "masters/3": { num_for_sale: 1, lowest_price: 20 },
    });

    await expect(
      findDiscogsOffer({ title: "Nevermind", artist: "Nirvana" }, ACCOUNT),
    ).resolves.toMatchObject({
      id: 3,
      url: "https://www.discogs.com/master/3",
    });
  });

  it("takes the album rather than its single", async () => {
    discogs({
      "database/search?type=master": {
        results: [
          result(4, "David Bowie - Heroes", "1977", ["Vinyl", '7"', "Single"]),
          result(5, "David Bowie - Heroes", "1977", ["Vinyl", "LP"]),
        ],
      },
      "masters/5": { num_for_sale: 0 },
    });

    await expect(
      findDiscogsOffer({ title: "Heroes", artist: "David Bowie" }, ACCOUNT),
    ).resolves.toMatchObject({ id: 5 });
  });

  it("finds the release of an album with no master release", async () => {
    discogs({
      "database/search?type=master": { results: [] },
      "database/search?type=release": {
        results: [result(6, "The Garage Band - Demos", "2019", ["Cassette"])],
      },
      "releases/6": {
        uri: "https://www.discogs.com/release/6-The-Garage-Band-Demos",
        num_for_sale: 0,
        lowest_price: null,
      },
    });

    await expect(
      findDiscogsOffer({ title: "Demos", artist: "The Garage Band" }, ACCOUNT),
    ).resolves.toEqual({
      kind: "release",
      id: 6,
      url: "https://www.discogs.com/release/6-The-Garage-Band-Demos",
      forSale: 0,
      lowestPrice: undefined,
    });
  });

  it("finds nothing when Discogs doesn't have the album", async () => {
    discogs({
      "database/search?type=master": {
        results: [result(7, "Radiohead - Amnesiac", "2001")],
      },
      "database/search?type=release": { results: [] },
    });

    await expect(
      findDiscogsOffer({ title: "Kid A", artist: "Radiohead" }, ACCOUNT),
    ).resolves.toBeUndefined();
  });
});

describe("Discogs' marketplace links", () => {
  it("shows the copies on the album's format, if the marketplace sells it", () => {
    expect(discogsShopUrl({ kind: "master", id: 2 }, "vinyl")).toBe(
      "https://www.discogs.com/shop/list?master=2&formatName=Vinyl",
    );
    expect(discogsShopUrl({ kind: "master", id: 2 }, "digital")).toBe(
      "https://www.discogs.com/shop/list?master=2",
    );
    expect(discogsShopUrl({ kind: "release", id: 6 }, "cd")).toBe(
      "https://www.discogs.com/sell/release/6",
    );
  });

  it("searches for the album, without its edition", () => {
    expect(
      discogsSearchUrl({
        title: "Kid A (Remastered)",
        artist: "Radiohead",
        format: "cd",
      }),
    ).toBe("https://www.discogs.com/shop/list?q=Radiohead+Kid+A&formatName=CD");
  });
});
