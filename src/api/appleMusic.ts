import {
  comparable,
  CoverQuery,
  CoverResult,
  matchCovers,
  withoutEdition,
} from "./coverArt";

// Apple's iTunes Search API, which needs no key and allows requests from
// other sites.
const SEARCH_URL = "https://itunes.apple.com/search";

interface AppleMusicSearchResponse {
  results: {
    collectionId: number;
    collectionName: string;
    artistName: string;
    releaseDate?: string;
    artworkUrl100?: string;
  }[];
}

/** The store for the device's region, which has its local releases too. */
function storeCountry() {
  try {
    return new Intl.Locale(navigator.language).region ?? "US";
  } catch {
    return "US";
  }
}

// Apple names singles and EPs with a suffix, like "Hey Jude - Single".
function kindOf(name: string) {
  if (/ - single$/i.test(name)) {
    return ["Single"];
  }
  return / - ep$/i.test(name) ? ["EP"] : ["Album"];
}

// Apple's artwork comes in any size, named in its URL, as in "100x100bb.jpg".
const artworkAt = (url: string, size: number) =>
  url.replace(/\/\d+x\d+bb\./, `/${size}x${size}bb.`);

/**
 * Searches Apple Music's catalogue for albums by their title and artist. It
 * matches the words anywhere, bringing the artist's other albums and other
 * artists' too, so only albums with the title in theirs, by the artist, are
 * kept. Throws when offline, or when Apple turns the search away, as it does
 * past about 20 searches a minute.
 */
export async function searchAppleMusic(
  title: string,
  artist: string,
  signal?: AbortSignal,
): Promise<CoverResult[]> {
  const params = new URLSearchParams({
    term: `${artist} ${title}`.trim(),
    entity: "album",
    country: storeCountry(),
    limit: "10",
  });
  const response = await fetch(`${SEARCH_URL}?${params}`, { signal });
  if (!response.ok) {
    throw new Error(`Apple Music's search failed with ${response.status}`);
  }
  const { results } = (await response.json()) as AppleMusicSearchResponse;
  const wantedTitle = comparable(withoutEdition(title));
  const wantedArtist = comparable(artist);
  return results.flatMap((result) =>
    result.artworkUrl100 &&
    comparable(withoutEdition(result.collectionName)).includes(wantedTitle) &&
    (!wantedArtist || comparable(result.artistName) === wantedArtist)
      ? [
          {
            id: `apple-${result.collectionId}`,
            title: result.collectionName,
            artist: result.artistName,
            year: result.releaseDate?.slice(0, 4) || undefined,
            types: kindOf(result.collectionName),
            source: "appleMusic" as const,
            thumbnailUrl: artworkAt(result.artworkUrl100, 250),
            imageUrl: artworkAt(result.artworkUrl100, 500),
          },
        ]
      : [],
  );
}

/**
 * Looks up an album's cover on Apple Music: that of the first result that's
 * the same album, as for MusicBrainz's. Apple always has artwork for what it
 * finds, so it isn't checked. Undefined when there's none. Throws as
 * `searchAppleMusic` does.
 */
export async function findAppleMusicCover(
  album: CoverQuery,
  signal?: AbortSignal,
) {
  const results = await searchAppleMusic(
    withoutEdition(album.title),
    album.artist,
    signal,
  );
  return matchCovers(album, results)[0]?.imageUrl;
}
