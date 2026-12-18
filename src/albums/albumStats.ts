import { Album } from "../types";
import { FORMAT_LABELS } from "./albumFormats";
import { decadeOf } from "./albumYears";

/** A number of albums under a label, drawn as a bar. */
export interface StatsRow {
  label: string;
  count: number;
}

/** What's in the collection, by the albums owned unless said otherwise. */
export interface CollectionStats {
  owned: number;
  wishlisted: number;
  byFormat: StatsRow[];
  byDecade: StatsRow[];
  topArtists: StatsRow[];
  /** As far as it's known: albums added before the app kept dates aren't. */
  addedByYear: StatsRow[];
}

const TOP_ARTISTS = 10;

/** The albums counted by what `labelOf` says, with the order it's given. */
function countBy(
  albums: Album[],
  labelOf: (album: Album) => string | undefined,
): StatsRow[] {
  const counts = new Map<string, number>();
  for (const album of albums) {
    const label = labelOf(album);
    if (label !== undefined) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return [...counts].map(([label, count]) => ({ label, count }));
}

const byCount = (a: StatsRow, b: StatsRow) =>
  b.count - a.count || a.label.localeCompare(b.label);

// Rows without a value go last, whatever their count.
const lastly = (rows: StatsRow[], label: string) => [
  ...rows.filter((row) => row.label !== label),
  ...rows.filter((row) => row.label === label),
];

/** What the stats dialog shows about these albums. */
export function collectionStats(albums: Album[]): CollectionStats {
  const owned = albums.filter((album) => album.status === "owned");

  // Spelled as it first appears, but counted however it's capitalised.
  const artistNames = new Map<string, string>();
  for (const { artist } of owned) {
    if (!artistNames.has(artist.toLowerCase())) {
      artistNames.set(artist.toLowerCase(), artist);
    }
  }

  return {
    owned: owned.length,
    wishlisted: albums.length - owned.length,
    byFormat: lastly(
      countBy(owned, ({ format }) =>
        format ? FORMAT_LABELS[format] : "No format",
      ).sort(byCount),
      "No format",
    ),
    byDecade: lastly(
      countBy(owned, ({ year }) =>
        year === undefined ? "No year" : `${decadeOf(year)}s`,
      ).sort((a, b) => a.label.localeCompare(b.label)),
      "No year",
    ),
    topArtists: countBy(owned, ({ artist }) =>
      artistNames.get(artist.toLowerCase()),
    )
      .sort(byCount)
      .slice(0, TOP_ARTISTS),
    addedByYear: countBy(owned, ({ addedAt }) => addedAt?.slice(0, 4)).sort(
      (a, b) => a.label.localeCompare(b.label),
    ),
  };
}
