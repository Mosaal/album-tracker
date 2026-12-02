import { albumCount } from "../albums/albumFiles";
import { FORMAT_LABELS } from "../albums/albumFormats";
import { Album } from "../types";

const byArtistThenTitle = (a: Album, b: Album) =>
  a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }) ||
  a.title.localeCompare(b.title, undefined, { sensitivity: "base" });

/**
 * The wishlist as plain text, to share or paste anywhere: one album a line,
 * by artist, like "Radiohead – Kid A (2000, Vinyl)".
 */
export function createWishlistText(albums: Album[]) {
  const wanted = albums
    .filter((album) => album.status === "wishlisted")
    .sort(byArtistThenTitle);
  const lines = wanted.map(({ artist, title, year, format }) => {
    const details = [year, format && FORMAT_LABELS[format]]
      .filter(Boolean)
      .join(", ");
    return `${artist} – ${title}${details ? ` (${details})` : ""}`;
  });
  return [`My wishlist: ${albumCount(wanted.length)}`, "", ...lines].join("\n");
}
