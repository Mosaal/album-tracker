import {
  ArtistCredit,
  COVER_ART_URL,
  creditedArtist,
  getFromMusicBrainz,
  MusicBrainzError,
} from "./musicBrainz";

export interface CoverResult {
  id: string;
  title: string;
  artist: string;
  year?: string;
  /** What it is, like "Album" or "Single", then anything else, like "Live". */
  types?: string[];
  /** Where the cover comes from. */
  source: "coverArtArchive" | "appleMusic";
  thumbnailUrl: string;
  imageUrl: string;
}

interface ReleaseGroupSearchResponse {
  /** How many release groups match, of which only the first come back. */
  count?: number;
  "release-groups": {
    id: string;
    title: string;
    "primary-type"?: string;
    "secondary-types"?: string[];
    "first-release-date"?: string;
    "artist-credit"?: ArtistCredit;
  }[];
}

// Escapes MusicBrainz's Lucene query syntax. Lowercasing stops a title word
// like "AND" being read as an operator.
function toSearchTerms(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, "\\$&");
}

const toCoverResults = (data: ReleaseGroupSearchResponse): CoverResult[] =>
  data["release-groups"].map((group) => ({
    id: group.id,
    title: group.title,
    artist: creditedArtist(group["artist-credit"]),
    year: group["first-release-date"]?.slice(0, 4) || undefined,
    types: [group["primary-type"] ?? "", ...(group["secondary-types"] ?? [])],
    source: "coverArtArchive",
    thumbnailUrl: `${COVER_ART_URL}/${group.id}/front-250`,
    imageUrl: `${COVER_ART_URL}/${group.id}/front-500`,
  }));

/**
 * Finds albums on MusicBrainz and returns their Cover Art Archive images.
 * Not every album has a cover, so some image URLs will 404. Throws a
 * MusicBrainzError when offline or once MusicBrainz still fails after retries.
 */
export async function searchCovers(
  title: string,
  artist: string,
  signal?: AbortSignal,
): Promise<CoverResult[]> {
  const query = [`releasegroup:(${toSearchTerms(title)})`];
  if (artist.trim()) {
    query.push(`artist:(${toSearchTerms(artist)})`);
  }
  const data = await getFromMusicBrainz<ReleaseGroupSearchResponse>(
    "release-group/",
    { query: query.join(" AND "), limit: "8" },
    signal,
  );
  return toCoverResults(data);
}

/** What an album's cover is looked up by. */
export interface CoverQuery {
  title: string;
  artist: string;
  year?: number;
}

// Words that mark an edition rather than the album, in brackets at the end of
// a title, like "(Remastered 2009)" and "[Deluxe Edition]", or after a dash,
// like " - 2011 Remaster" and the " - EP" that stores add.
const EDITION_WORDS =
  "remaster(?:ed)?|deluxe|edition|expanded|anniversary|bonus|version|reissue|mono|stereo|ep|single";
const EDITION = new RegExp(
  `\\s*(?:[([][^)\\]]*\\b(?:${EDITION_WORDS})\\b[^)\\]]*[)\\]]|\\s[-–]\\s[^-–]*\\b(?:${EDITION_WORDS})\\b[^-–]*)$`,
  "i",
);
// Results to check for a cover, at most, so one album can't take long.
const COVERS_TO_CHECK = 3;

/** An album's title without what marks its edition, like "(Remastered)". */
export function withoutEdition(title: string) {
  let base = title.trim();
  for (let previous = ""; base !== previous;) {
    previous = base;
    base = base.replace(EDITION, "").trim();
  }
  return base || title.trim();
}

/** As compared: without accents, case, punctuation or a leading "The". */
export const comparable = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    // Dropped rather than spaced, so "Pepper's" is "peppers" and "R.E.M." "rem".
    .replace(/['’`´.]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^the /, "");

/** Whether these are the same album, whatever the edition. */
export const isSameAlbum = (
  album: { title: string; artist: string },
  other: { title: string; artist: string },
) =>
  comparable(withoutEdition(album.title)) ===
    comparable(withoutEdition(other.title)) &&
  comparable(album.artist) === comparable(other.artist);

/** What a search result needs, to tell whether it's an album. */
type AlbumResult = Pick<CoverResult, "title" | "artist" | "year" | "types">;

/**
 * How likely a result is to be the album, from what it is: a title the album
 * shares with its single, or with a live recording, is the album's. Plain
 * albums come first, then EPs, then either that's something more, like a
 * compilation, then singles and the rest. Results whose kind is unknown all
 * come last.
 */
function kindRank({ types }: AlbumResult) {
  const [primary, ...secondary] = types ?? [];
  if (primary !== "Album" && primary !== "EP") {
    return 3;
  }
  if (secondary.length > 0) {
    return 2;
  }
  return primary === "Album" ? 0 : 1;
}

/**
 * The search results that are this album: the same title, whatever the
 * edition, and the same artist. Albums come before singles and live
 * recordings of the same name, then those from the year closest to the
 * album's, as searches can rank reissues and other albums higher, and the
 * same albums differently.
 */
export function matchAlbums<T extends AlbumResult>(
  album: CoverQuery,
  results: T[],
): T[] {
  const title = comparable(withoutEdition(album.title));
  const artist = comparable(album.artist);
  const distance = (result: T) =>
    album.year === undefined || result.year === undefined
      ? Number.MAX_SAFE_INTEGER
      : Math.abs(Number(result.year) - album.year);
  return results
    .filter(
      (result) =>
        comparable(withoutEdition(result.title)) === title &&
        comparable(result.artist) === artist,
    )
    .sort((a, b) => kindRank(a) - kindRank(b) || distance(a) - distance(b));
}

/**
 * Whether the Cover Art Archive has this cover. It redirects to the image
 * when it has, which the browser hides when redirects are handled by hand,
 * and answers 404 when it hasn't.
 */
async function hasCover(imageUrl: string, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(imageUrl, {
      method: "HEAD",
      redirect: "manual",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    throw navigator.onLine
      ? new MusicBrainzError("unavailable", "Couldn't connect to the archive")
      : new MusicBrainzError("offline", "The browser is offline");
  }
  if (
    response.type === "opaqueredirect" ||
    (response.status >= 200 && response.status < 400)
  ) {
    return true;
  }
  if (response.status === 404) {
    return false;
  }
  throw new MusicBrainzError(
    "unavailable",
    `The Cover Art Archive failed with ${response.status}`,
  );
}

/**
 * The first of these that the Cover Art Archive has a cover for, checking up
 * to a few of them.
 */
async function firstCover(results: CoverResult[], signal?: AbortSignal) {
  for (const result of results.slice(0, COVERS_TO_CHECK)) {
    if (await hasCover(result.imageUrl, signal)) {
      return result.imageUrl;
    }
  }
  return undefined;
}

/**
 * Looks up an album's cover: searches MusicBrainz by its title and artist, and
 * takes the cover of the first result that's the same album, from the year
 * closest to its own, that the Cover Art Archive has a cover for. Returns
 * undefined when there's none. Throws a MusicBrainzError when offline or when
 * MusicBrainz or the archive fail.
 */
export async function findCover(album: CoverQuery, signal?: AbortSignal) {
  const results = await searchCovers(
    withoutEdition(album.title),
    album.artist,
    signal,
  );
  return firstCover(matchAlbums(album, results), signal);
}

/** The most albums that one search looks up. */
export const ALBUMS_PER_SEARCH = 10;
// The most results MusicBrainz gives for a search.
const MOST_RESULTS = 100;
// Enough of a title's words to tell albums apart, which keeps a search of ten
// long titles well inside what a URL can hold.
const MOST_WORDS = 12;

/**
 * The search for one album among others. It needs every word of the title,
 * so that each album only finds a few results and they all come back.
 * Undefined for a title with no words to search by.
 */
function albumClause({ title, artist }: CoverQuery) {
  const words = withoutEdition(title)
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .slice(0, MOST_WORDS);
  if (words.length === 0) {
    return undefined;
  }
  const clause = `releasegroup:(${words.map((word) => `+${toSearchTerms(word)}`).join(" ")})`;
  return artist.trim()
    ? `(${clause} AND artist:(${toSearchTerms(artist)}))`
    : `(${clause})`;
}

/** What a search for several albums found. */
export interface CoverBatch {
  /** Each album's cover, in the order asked, or undefined where none was found. */
  covers: (string | undefined)[];
  /**
   * The albums the search can't vouch for, by their place in the order asked,
   * to look up by themselves with `findCover`.
   */
  unsure: number[];
}

/**
 * Looks up several albums' covers, up to `ALBUMS_PER_SEARCH`, with one
 * MusicBrainz search, then checks the archive for each one's matches, as
 * `findCover` does. Needing every word of the title, the search misses an
 * album named a little differently, like "&" for "and", which `findCover`'s
 * finds. So albums it didn't find are unsure, and so are those without a
 * cover when there were too many results to all come back. Throws a
 * MusicBrainzError when offline or when MusicBrainz or the archive fail.
 */
export async function findCovers(
  albums: CoverQuery[],
  signal?: AbortSignal,
): Promise<CoverBatch> {
  const clauses = albums.map(albumClause);
  const query = clauses.filter(Boolean).join(" OR ");
  const data = query
    ? await getFromMusicBrainz<ReleaseGroupSearchResponse>(
        "release-group/",
        { query, limit: String(MOST_RESULTS) },
        signal,
      )
    : undefined;
  const results = data ? toCoverResults(data) : [];
  const isComplete = (data?.count ?? 0) <= results.length;

  const unsure: number[] = [];
  const covers = await Promise.all(
    albums.map(async (album, index) => {
      const matches = clauses[index] ? matchAlbums(album, results) : [];
      const cover =
        matches.length > 0 ? await firstCover(matches, signal) : undefined;
      if (matches.length === 0 || (!cover && !isComplete)) {
        unsure.push(index);
      }
      return cover;
    }),
  );
  return { covers, unsure: unsure.sort((a, b) => a - b) };
}
