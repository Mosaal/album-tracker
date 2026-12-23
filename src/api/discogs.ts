import { Album, AlbumFormat, DiscogsAccount, Price } from "../types";
import { CoverQuery, matchAlbums, withoutEdition } from "./coverArt";

// Discogs' API allows requests from other sites, but only with a token.
const API_URL = "https://api.discogs.com";
const SITE_URL = "https://www.discogs.com";
/** Where a Discogs account's personal access token is made. */
export const DISCOGS_TOKEN_URL = `${SITE_URL}/settings/developers`;

/** The currencies Discogs gives prices in. */
const CURRENCIES = new Set([
  "USD",
  "GBP",
  "EUR",
  "CAD",
  "AUD",
  "JPY",
  "CHF",
  "MXN",
  "BRL",
  "NZD",
  "SEK",
  "ZAR",
]);

// The formats Discogs' marketplace can show only copies of, by its names.
const FORMAT_NAMES: Partial<Record<AlbumFormat, string>> = {
  vinyl: "Vinyl",
  cd: "CD",
  cassette: "Cassette",
};

/** Why a request to Discogs failed. */
export class DiscogsError extends Error {
  constructor(
    readonly reason: "offline" | "unauthorized" | "busy" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

/** Whether Discogs answers at all, as it does without a token. */
async function isDiscogsUp() {
  try {
    await fetch(`${API_URL}/`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Gets JSON from Discogs' API, which needs a token for every request.
 * Undefined when there's no such thing. Throws a DiscogsError when offline,
 * when Discogs doesn't accept the token, when the account has made too many
 * requests, past 60 a minute, or when Discogs fails.
 */
async function getFromDiscogs<T>(
  path: string,
  token: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T | undefined> {
  const query = new URLSearchParams(params).toString();
  let response: Response;
  try {
    response = await fetch(`${API_URL}/${path}${query ? `?${query}` : ""}`, {
      headers: { Authorization: `Discogs token=${token}` },
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    if (!navigator.onLine) {
      throw new DiscogsError("offline", "The browser is offline");
    }
    // Discogs turns a token away without the headers that let other sites
    // read its answers, so it fails like a request that didn't get through.
    // If Discogs answers without the token, it was the token.
    throw (await isDiscogsUp())
      ? new DiscogsError("unauthorized", "Discogs didn't accept the token")
      : new DiscogsError("unavailable", "Couldn't connect to Discogs");
  }
  if (response.status === 404) {
    return undefined;
  }
  if (response.status === 401) {
    throw new DiscogsError("unauthorized", "Discogs didn't accept the token");
  }
  if (response.status === 429) {
    throw new DiscogsError("busy", "Too many requests to Discogs");
  }
  if (!response.ok) {
    throw new DiscogsError(
      "unavailable",
      `Discogs failed with ${response.status}`,
    );
  }
  return response.json();
}

interface IdentityResponse {
  username?: string;
}

interface ProfileResponse {
  /** The currency the account buys in. */
  curr_abbr?: string;
}

/**
 * Connects a Discogs account by its personal access token: checks that
 * Discogs accepts it, and finds whose it is and the currency they buy in,
 * which prices are given in. Throws a DiscogsError as `getFromDiscogs` does.
 */
export async function connectDiscogs(
  token: string,
  signal?: AbortSignal,
): Promise<DiscogsAccount> {
  const identity = await getFromDiscogs<IdentityResponse>(
    "oauth/identity",
    token,
    {},
    signal,
  );
  if (!identity?.username) {
    throw new DiscogsError(
      "unavailable",
      "Discogs didn't say whose token it is",
    );
  }
  const profile = await getFromDiscogs<ProfileResponse>(
    `users/${encodeURIComponent(identity.username)}`,
    token,
    {},
    signal,
  );
  const currency = profile?.curr_abbr?.toUpperCase();
  return {
    token,
    username: identity.username,
    currency: currency && CURRENCIES.has(currency) ? currency : "USD",
  };
}

interface SearchResponse {
  results: {
    id: number;
    /** The artist and title, like "Radiohead - Kid A". */
    title: string;
    year?: string;
    /** Like ["Vinyl", "LP", "Album"]. */
    format?: string[];
  }[];
}

/** A master release or a release, with what its marketplace has. */
interface MarketplaceItem {
  uri?: string;
  num_for_sale?: number;
  lowest_price?: number | null;
}

/** What Discogs' marketplace has of an album. */
export interface DiscogsOffer {
  /**
   * A master release, which gathers every version of an album, or, for an
   * album that has only one, its release.
   */
  kind: "master" | "release";
  id: number;
  /** Its page on Discogs. */
  url: string;
  /** How many copies are for sale, of every version. */
  forSale: number;
  /** What the cheapest costs, in the account's currency, before shipping. */
  lowestPrice?: Price;
}

// Discogs numbers artists who share a name, like "Nirvana (2)", and marks a
// name credited differently on the album with an asterisk.
const artistName = (name: string) =>
  name
    .replace(/\s\(\d+\)/g, "")
    .replace(/\*/g, "")
    .trim();

/** A search result's artist and title, which it gives as "Artist - Title". */
function splitTitle(text: string) {
  const at = text.indexOf(" - ");
  return at < 0
    ? { artist: "", title: text }
    : {
        artist: artistName(text.slice(0, at)),
        title: text.slice(at + " - ".length).trim(),
      };
}

/** What a result is, as matching albums needs it, from its formats. */
function kindOf(formats: string[] = []) {
  if (formats.includes("Album") || formats.includes("LP")) {
    return ["Album"];
  }
  if (formats.includes("EP")) {
    return ["EP"];
  }
  return formats.includes("Single") ? ["Single"] : undefined;
}

async function searchDiscogs(
  kind: DiscogsOffer["kind"],
  album: CoverQuery,
  token: string,
  signal?: AbortSignal,
) {
  const params: Record<string, string> = {
    type: kind,
    release_title: withoutEdition(album.title),
    per_page: "10",
  };
  if (album.artist.trim()) {
    params.artist = album.artist.trim();
  }
  const data = await getFromDiscogs<SearchResponse>(
    "database/search",
    token,
    params,
    signal,
  );
  return (data?.results ?? []).map((result) => ({
    id: result.id,
    ...splitTitle(result.title),
    year: result.year && result.year !== "0" ? result.year : undefined,
    types: kindOf(result.format),
  }));
}

/**
 * Looks up how many copies of an album are for sale on Discogs, and what the
 * cheapest costs. Searches the master releases, which gather every version
 * of an album, for the same album, as for covers, and then the releases, for
 * an album with only one. Undefined when Discogs doesn't have it. Throws a
 * DiscogsError as `getFromDiscogs` does.
 */
export async function findDiscogsOffer(
  album: CoverQuery,
  account: DiscogsAccount,
  signal?: AbortSignal,
): Promise<DiscogsOffer | undefined> {
  for (const kind of ["master", "release"] as const) {
    const results = await searchDiscogs(kind, album, account.token, signal);
    const [match] = matchAlbums(album, results);
    if (!match) {
      continue;
    }
    const item = await getFromDiscogs<MarketplaceItem>(
      `${kind}s/${match.id}`,
      account.token,
      { curr_abbr: account.currency },
      signal,
    );
    if (item) {
      const forSale = item.num_for_sale ?? 0;
      return {
        kind,
        id: match.id,
        url: item.uri?.startsWith(`${SITE_URL}/`)
          ? item.uri
          : `${SITE_URL}/${kind}/${match.id}`,
        forSale,
        lowestPrice:
          forSale > 0 && item.lowest_price
            ? { value: item.lowest_price, currency: account.currency }
            : undefined,
      };
    }
  }
  return undefined;
}

/** The marketplace's name for the album's format, if it's one it sells. */
const formatName = (format?: AlbumFormat) => format && FORMAT_NAMES[format];

/**
 * The copies of an album for sale on Discogs: those on its format, when it's
 * one the marketplace sells, of every version of a master release.
 */
export function discogsShopUrl(
  offer: Pick<DiscogsOffer, "kind" | "id">,
  format?: AlbumFormat,
) {
  if (offer.kind === "release") {
    return `${SITE_URL}/sell/release/${offer.id}`;
  }
  const params = new URLSearchParams({ master: String(offer.id) });
  const name = formatName(format);
  if (name) {
    params.set("formatName", name);
  }
  return `${SITE_URL}/shop/list?${params}`;
}

/**
 * A search of Discogs' marketplace for an album, by its artist and title,
 * for copies on its format, when it's one the marketplace sells.
 */
export function discogsSearchUrl({
  title,
  artist,
  format,
}: Pick<Album, "title" | "artist" | "format">) {
  const params = new URLSearchParams({
    q: `${artist} ${withoutEdition(title)}`.trim(),
  });
  const name = formatName(format);
  if (name) {
    params.set("formatName", name);
  }
  return `${SITE_URL}/shop/list?${params}`;
}
