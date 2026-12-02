import { describe, expect, it } from "vitest";

import { Album } from "../types";
import { createWishlistText } from "./wishlist";

describe("createWishlistText", () => {
  it("lists the wishlist by artist, with years and formats", () => {
    const albums: Album[] = [
      {
        id: "1",
        title: "Kid A",
        artist: "Radiohead",
        year: 2000,
        format: "vinyl",
        status: "wishlisted",
      },
      { id: "2", title: "Blue", artist: "Joni Mitchell", status: "owned" },
      { id: "3", title: "Homogenic", artist: "björk", status: "wishlisted" },
      {
        id: "4",
        title: "Amnesiac",
        artist: "Radiohead",
        year: 2001,
        status: "wishlisted",
      },
    ];

    expect(createWishlistText(albums)).toBe(
      [
        "My wishlist: 3 albums",
        "",
        "björk – Homogenic",
        "Radiohead – Amnesiac (2001)",
        "Radiohead – Kid A (2000, Vinyl)",
      ].join("\n"),
    );
  });
});
