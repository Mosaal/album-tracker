import { useEffect, useState } from "react";

import { AlbumDetails, getAlbumDetails } from "../../api/albumDetails";
import { MusicBrainzError } from "../../api/musicBrainz";
import { Album } from "../../types";

export type DetailsLookup =
  | { status: "loading" }
  | { status: "done"; details?: AlbumDetails }
  | { status: "error"; reason: MusicBrainzError["reason"] };

type DetailsQuery = Pick<
  Album,
  "title" | "artist" | "year" | "format" | "coverUrl"
>;

// Kept while the app is open, so opening an album again shows its tracks at
// once, without asking MusicBrainz again. Failures aren't kept.
const lookups = new Map<string, Promise<AlbumDetails | undefined>>();

function lookUp(key: string, album: DetailsQuery) {
  let lookup = lookups.get(key);
  if (!lookup) {
    lookup = getAlbumDetails(album);
    lookups.set(key, lookup);
    lookup.catch(() => lookups.delete(key));
  }
  return lookup;
}

/**
 * The album's tracks from MusicBrainz, as they're looked up, and a function
 * that tries again after a failure.
 */
export function useAlbumDetails(
  album: Album,
): [lookup: DetailsLookup, retry: () => void] {
  const { title, artist, year, format, coverUrl } = album;
  const key = JSON.stringify([title, artist, year, format, coverUrl]);
  const [result, setResult] = useState<{
    key: string;
    lookup: DetailsLookup;
  }>();
  const [tries, setTries] = useState(0);

  // Keyed on what's looked up, rather than the album, which changes whenever
  // it's marked owned or wishlisted.
  useEffect(() => {
    let isCurrent = true;
    lookUp(key, { title, artist, year, format, coverUrl }).then(
      (details) => {
        if (isCurrent) {
          setResult({ key, lookup: { status: "done", details } });
        }
      },
      (error: unknown) => {
        if (isCurrent) {
          const reason =
            error instanceof MusicBrainzError ? error.reason : "unavailable";
          setResult({ key, lookup: { status: "error", reason } });
        }
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [key, title, artist, year, format, coverUrl, tries]);

  const retry = () => {
    setResult(undefined);
    setTries((tries) => tries + 1);
  };
  return [result?.key === key ? result.lookup : { status: "loading" }, retry];
}
