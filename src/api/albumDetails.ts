import { toYear } from "../albums/albumYears";
import { AlbumFormat } from "../types";
import { toAlbumFormat } from "./barcodeLookup";
import {
  CoverQuery,
  matchCovers,
  searchCovers,
  withoutEdition,
} from "./coverArt";
import { getFromMusicBrainz } from "./musicBrainz";

/** A track, numbered as on its disc or side, like "3" or "B2". */
export interface Track {
  number: string;
  title: string;
  lengthMs?: number;
}

/** A disc, or a record with its sides, and its tracks. */
export interface Disc {
  format?: string;
  title?: string;
  tracks: Track[];
}

/** An album's tracks, from the release that stands for it on MusicBrainz. */
export interface AlbumDetails {
  releaseGroupUrl: string;
  release: {
    url: string;
    year?: number;
    country?: string;
    /** What it came on, like "CD" or "2×12\" Vinyl". */
    format?: string;
    /** Each label, with its catalogue number, like "Parlophone 7243 5 27753". */
    labels: string[];
  };
  discs: Disc[];
}

/** What an album's details are looked up by. */
export interface DetailsQuery extends CoverQuery {
  format?: AlbumFormat;
  coverUrl?: string;
}

interface ReleaseSummary {
  id: string;
  status?: string;
  date?: string;
  media?: { format?: string | null }[];
}

interface ReleaseBrowseResponse {
  releases: ReleaseSummary[];
}

interface ReleaseResponse {
  id: string;
  date?: string;
  country?: string;
  "label-info"?: {
    "catalog-number"?: string | null;
    label?: { name: string } | null;
  }[];
  media?: {
    format?: string | null;
    title?: string;
    tracks?: { number: string; title: string; length?: number | null }[];
  }[];
}

const RELEASE_GROUP_COVER =
  /^https:\/\/coverartarchive\.org\/release-group\/([0-9a-f-]{36})\//;

/** The release group a cover is from, if it's the Cover Art Archive's. */
export const releaseGroupOfCover = (coverUrl?: string) =>
  coverUrl?.match(RELEASE_GROUP_COVER)?.[1];

/**
 * The release whose tracks stand for the album: on the album's format, or
 * else on CD, then digital; official before promos and bootlegs; the
 * earliest; and on the fewest discs, rather than a deluxe edition.
 */
export function pickRelease(
  releases: ReleaseSummary[],
  format?: AlbumFormat,
): ReleaseSummary | undefined {
  const preferred: (AlbumFormat | undefined)[] = format
    ? [format]
    : ["cd", "digital"];
  const formatRank = ({ media = [] }: ReleaseSummary) => {
    const formats = media.map(({ format }) => toAlbumFormat(format));
    const rank = preferred.findIndex((wanted) => formats.includes(wanted));
    return rank === -1 ? preferred.length : rank;
  };
  const isOfficial = (release: ReleaseSummary) =>
    release.status === "Official" ? 0 : 1;
  // A date with only a year, or a month, comes after the exact ones within it.
  const sortableDate = ({ date }: ReleaseSummary) =>
    (date || "9999").padEnd(10, "~");
  const byDate = (a: ReleaseSummary, b: ReleaseSummary) => {
    const [first, second] = [sortableDate(a), sortableDate(b)];
    return first < second ? -1 : first > second ? 1 : 0;
  };
  return [...releases].sort(
    (a, b) =>
      formatRank(a) - formatRank(b) ||
      isOfficial(a) - isOfficial(b) ||
      byDate(a, b) ||
      (a.media?.length ?? 0) - (b.media?.length ?? 0),
  )[0];
}

/** What a release came on, like "CD", "2×CD" or "CD + DVD". */
function describeMedia(media: ReleaseResponse["media"] = []) {
  const counts = new Map<string, number>();
  for (const { format } of media) {
    if (format) {
      counts.set(format, (counts.get(format) ?? 0) + 1);
    }
  }
  return (
    [...counts]
      .map(([format, count]) => (count > 1 ? `${count}×${format}` : format))
      .join(" + ") || undefined
  );
}

const toDetails = (
  groupId: string,
  release: ReleaseResponse,
): AlbumDetails => ({
  releaseGroupUrl: `https://musicbrainz.org/release-group/${groupId}`,
  release: {
    url: `https://musicbrainz.org/release/${release.id}`,
    year: toYear(release.date),
    country: release.country || undefined,
    format: describeMedia(release.media),
    labels: [
      ...new Set(
        (release["label-info"] ?? []).flatMap(({ label, ...info }) =>
          label
            ? [[label.name, info["catalog-number"]].filter(Boolean).join(" ")]
            : [],
        ),
      ),
    ],
  },
  discs: (release.media ?? []).map(({ format, title, tracks = [] }) => ({
    format: format || undefined,
    title: title || undefined,
    tracks: tracks.map(({ number, title, length }) => ({
      number,
      title,
      lengthMs: length ?? undefined,
    })),
  })),
});

/**
 * Looks up an album's tracks on MusicBrainz. Its release group comes from its
 * cover, when that's the Cover Art Archive's, or else from a search, with the
 * same matching as finding covers; then the release that stands for the
 * album is picked, and its tracks and labels fetched. Undefined when
 * MusicBrainz doesn't have the album. Throws a MusicBrainzError when offline,
 * or once MusicBrainz still fails after retries.
 */
export async function getAlbumDetails(
  album: DetailsQuery,
  signal?: AbortSignal,
): Promise<AlbumDetails | undefined> {
  const groupId =
    releaseGroupOfCover(album.coverUrl) ??
    matchCovers(
      album,
      await searchCovers(withoutEdition(album.title), album.artist, signal),
    )[0]?.id;
  if (!groupId) {
    return undefined;
  }
  const { releases } = await getFromMusicBrainz<ReleaseBrowseResponse>(
    "release",
    { "release-group": groupId, inc: "media", limit: "100" },
    signal,
  );
  const picked = pickRelease(releases, album.format);
  if (!picked) {
    return undefined;
  }
  const release = await getFromMusicBrainz<ReleaseResponse>(
    `release/${picked.id}`,
    { inc: "recordings+labels" },
    signal,
  );
  return toDetails(groupId, release);
}
