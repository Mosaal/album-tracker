import { Price } from "../types";
import { isHttpUrl } from "../utils/urls";
import {
  comparable,
  CoverQuery,
  CoverResult,
  matchAlbums,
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
    /** The album on Apple's site, which opens Apple Music where it can. */
    collectionViewUrl?: string;
    /** What the album costs in the iTunes Store, missing if it isn't sold. */
    collectionPrice?: number;
    currency?: string;
  }[];
}

type AppleMusicAlbum = AppleMusicSearchResponse["results"][number];

/** Why a search of Apple Music failed. */
export class AppleMusicError extends Error {
  constructor(
    readonly reason: "offline" | "unavailable",
    message: string,
  ) {
    super(message);
  }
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

const yearOf = ({ releaseDate }: AppleMusicAlbum) =>
  releaseDate?.slice(0, 4) || undefined;

/**
 * Searches Apple Music's catalogue for albums by their title and artist. It
 * matches the words anywhere, bringing the artist's other albums and other
 * artists' too, so only albums with the title in theirs, by the artist, are
 * kept. Throws an AppleMusicError when offline, or when Apple turns the
 * search away, as it does past about 20 searches a minute.
 */
async function searchAlbums(
  title: string,
  artist: string,
  signal?: AbortSignal,
): Promise<AppleMusicAlbum[]> {
  const params = new URLSearchParams({
    term: `${artist} ${title}`.trim(),
    entity: "album",
    country: storeCountry(),
    limit: "10",
  });
  let response: Response;
  try {
    response = await fetch(`${SEARCH_URL}?${params}`, { signal });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    throw navigator.onLine
      ? new AppleMusicError("unavailable", "Couldn't connect to Apple Music")
      : new AppleMusicError("offline", "The browser is offline");
  }
  if (!response.ok) {
    throw new AppleMusicError(
      "unavailable",
      `Apple Music's search failed with ${response.status}`,
    );
  }
  const { results } = (await response.json()) as AppleMusicSearchResponse;
  const wantedTitle = comparable(withoutEdition(title));
  const wantedArtist = comparable(artist);
  return results.filter(
    (result) =>
      comparable(withoutEdition(result.collectionName)).includes(wantedTitle) &&
      (!wantedArtist || comparable(result.artistName) === wantedArtist),
  );
}

/**
 * Searches Apple Music's catalogue for albums' covers, by their title and
 * artist, as `searchAlbums` does.
 */
export async function searchAppleMusic(
  title: string,
  artist: string,
  signal?: AbortSignal,
): Promise<CoverResult[]> {
  const results = await searchAlbums(title, artist, signal);
  return results.flatMap((result) =>
    result.artworkUrl100
      ? [
          {
            id: `apple-${result.collectionId}`,
            title: result.collectionName,
            artist: result.artistName,
            year: yearOf(result),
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
  return matchAlbums(album, results)[0]?.imageUrl;
}

/** An album for sale in the iTunes Store. */
export interface AppleMusicOffer {
  price: Price;
  /** The album in the iTunes Store, which opens its app where there is one. */
  url: string;
}

// Apple's album links open Apple Music, which streams it. This one opens the
// iTunes Store, which sells it.
function inITunesStore(url: string) {
  const link = new URL(url);
  link.searchParams.set("app", "itunes");
  return link.href;
}

/**
 * Looks up what an album costs to download from the iTunes Store, in the
 * device's region: the price of the first result that's the same album, as
 * for covers, and is for sale. Its single isn't the album, so singles don't
 * count. Undefined when there's none. Throws as `searchAppleMusic` does.
 */
export async function findAppleMusicOffer(
  album: CoverQuery,
  signal?: AbortSignal,
): Promise<AppleMusicOffer | undefined> {
  const results = await searchAlbums(
    withoutEdition(album.title),
    album.artist,
    signal,
  );
  const forSale = results.flatMap((result) => {
    const { collectionPrice, currency, collectionViewUrl } = result;
    const types = kindOf(result.collectionName);
    return collectionPrice !== undefined &&
      collectionPrice > 0 &&
      currency &&
      collectionViewUrl &&
      isHttpUrl(collectionViewUrl) &&
      types[0] !== "Single"
      ? [
          {
            title: result.collectionName,
            artist: result.artistName,
            year: yearOf(result),
            types,
            price: { value: collectionPrice, currency },
            url: inITunesStore(collectionViewUrl),
          },
        ]
      : [];
  });
  const [match] = matchAlbums(album, forSale);
  return match && { price: match.price, url: match.url };
}
