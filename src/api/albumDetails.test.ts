import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAlbumDetails, pickRelease } from "./albumDetails";

const fetchMock = vi.fn<typeof fetch>();
const json = (body: object) => new Response(JSON.stringify(body));
const requested = () =>
  fetchMock.mock.calls.map(([url]) =>
    String(url).replace("https://musicbrainz.org/ws/2/", ""),
  );

const GROUP = "e75c0549-ad55-39e3-8025-c72c5d4a3c5d";
const COVER = `https://coverartarchive.org/release-group/${GROUP}/front-500`;

const RELEASE = {
  id: "kid-a-cd",
  date: "2000-10-02",
  country: "GB",
  "label-info": [
    { "catalog-number": "CDKIDA 1", label: { name: "Parlophone" } },
    { "catalog-number": "CDKIDA 1", label: { name: "Parlophone" } },
    { "catalog-number": null, label: { name: "EMI" } },
    { "catalog-number": "X", label: null },
  ],
  media: [
    {
      format: "CD",
      title: "",
      tracks: [
        { number: "1", title: "Everything in Its Right Place", length: 251426 },
        { number: "2", title: "Kid A", length: null },
      ],
    },
    { format: "CD", title: "Bonus", tracks: [] },
  ],
};

describe("pickRelease", () => {
  const releases = [
    {
      id: "vinyl",
      status: "Official",
      date: "1973-03-01",
      media: [{ format: '12" Vinyl' }],
    },
    {
      id: "promo",
      status: "Promotion",
      date: "1983",
      media: [{ format: "CD" }],
    },
    {
      id: "year-only",
      status: "Official",
      date: "1984",
      media: [{ format: "CD" }],
    },
    {
      id: "deluxe",
      status: "Official",
      date: "1984-08-01",
      media: [{ format: "CD" }, { format: "CD" }],
    },
    {
      id: "cd",
      status: "Official",
      date: "1984-08-01",
      media: [{ format: "Enhanced CD" }],
    },
  ];

  it("picks one on the album's format, official, the earliest, on the fewest discs", () => {
    expect(pickRelease(releases, "vinyl")?.id).toBe("vinyl");
    expect(pickRelease(releases, "cd")?.id).toBe("cd");
  });

  it("picks a CD, then a digital release, for an album without a format", () => {
    expect(pickRelease(releases)?.id).toBe("cd");
    expect(
      pickRelease([
        releases[0],
        {
          id: "digital",
          status: "Official",
          media: [{ format: "Digital Media" }],
        },
      ])?.id,
    ).toBe("digital");
  });
});

describe("getAlbumDetails", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("gets the tracks of the release that stands for the album, from its cover's release group", async () => {
    fetchMock.mockImplementation(async (url) =>
      String(url).includes("release-group=")
        ? json({
            releases: [
              {
                id: "kid-a-vinyl",
                status: "Official",
                media: [{ format: '10" Vinyl' }],
              },
              { id: "kid-a-cd", status: "Official", media: [{ format: "CD" }] },
            ],
          })
        : json(RELEASE),
    );

    await expect(
      getAlbumDetails({ title: "Kid A", artist: "Radiohead", coverUrl: COVER }),
    ).resolves.toEqual({
      releaseGroupUrl: `https://musicbrainz.org/release-group/${GROUP}`,
      release: {
        url: "https://musicbrainz.org/release/kid-a-cd",
        year: 2000,
        country: "GB",
        format: "2×CD",
        labels: ["Parlophone CDKIDA 1", "EMI"],
      },
      discs: [
        {
          format: "CD",
          title: undefined,
          tracks: [
            {
              number: "1",
              title: "Everything in Its Right Place",
              lengthMs: 251426,
            },
            { number: "2", title: "Kid A", lengthMs: undefined },
          ],
        },
        { format: "CD", title: "Bonus", tracks: [] },
      ],
    });
    expect(requested()).toEqual([
      `release?release-group=${GROUP}&inc=media&limit=100&fmt=json`,
      "release/kid-a-cd?inc=recordings%2Blabels&fmt=json",
    ]);
  });

  it("searches for the album's release group when its cover isn't the archive's", async () => {
    fetchMock.mockImplementation(async (url) => {
      const address = String(url);
      if (address.includes("query=")) {
        return json({
          "release-groups": [
            {
              id: "other",
              title: "Kid A Mnesia",
              "artist-credit": [{ name: "Radiohead" }],
            },
            {
              id: GROUP,
              title: "Kid A",
              "artist-credit": [{ name: "Radiohead" }],
            },
          ],
        });
      }
      return address.includes("release-group=")
        ? json({ releases: [{ id: "kid-a-cd", media: [{ format: "CD" }] }] })
        : json(RELEASE);
    });

    const details = await getAlbumDetails({
      title: "Kid A",
      artist: "Radiohead",
      coverUrl: "https://example.com/kid-a.jpg",
    });

    expect(details?.releaseGroupUrl).toBe(
      `https://musicbrainz.org/release-group/${GROUP}`,
    );
    expect(requested()[1]).toContain(`release-group=${GROUP}`);
  });

  it("finds nothing when MusicBrainz doesn't have the album", async () => {
    fetchMock.mockResolvedValue(json({ "release-groups": [] }));

    await expect(
      getAlbumDetails({ title: "Garage Demos", artist: "Nobody" }),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
