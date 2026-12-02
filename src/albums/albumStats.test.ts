import { describe, expect, it } from "vitest";

import { Album } from "../types";
import { collectionStats } from "./albumStats";

const album = (details: Partial<Album>): Album => ({
  id: crypto.randomUUID(),
  title: "Album",
  artist: "Radiohead",
  status: "owned",
  ...details,
});

describe("collectionStats", () => {
  it("counts the albums owned by format, decade, artist and the year they were added", () => {
    const stats = collectionStats([
      album({ format: "vinyl", year: 1997, addedAt: "2025-03-01T10:00:00Z" }),
      album({ format: "vinyl", year: 2000, addedAt: "2026-01-01T10:00:00Z" }),
      album({ format: "cd", year: 2001, artist: "radiohead" }),
      album({ artist: "Björk", year: 1993, addedAt: "2025-05-01T10:00:00Z" }),
      album({ artist: "Björk", status: "wishlisted", format: "cd" }),
    ]);

    expect(stats).toEqual({
      owned: 4,
      wishlisted: 1,
      // The format-less last, whatever their count.
      byFormat: [
        { label: "Vinyl", count: 2 },
        { label: "CD", count: 1 },
        { label: "No format", count: 1 },
      ],
      byDecade: [
        { label: "1990s", count: 2 },
        { label: "2000s", count: 2 },
      ],
      topArtists: [
        { label: "Radiohead", count: 3 },
        { label: "Björk", count: 1 },
      ],
      addedByYear: [
        { label: "2025", count: 2 },
        { label: "2026", count: 1 },
      ],
    });
  });
});
