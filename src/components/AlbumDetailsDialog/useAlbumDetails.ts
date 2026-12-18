import { AlbumDetails, getAlbumDetails } from "../../api/albumDetails";
import { createLookupCache, useLookup } from "../../hooks";
import { Album } from "../../types";

// Kept while the app is open, so opening an album again shows its tracks at
// once, without asking MusicBrainz again.
const lookups = createLookupCache<AlbumDetails | undefined>();

/**
 * The album's tracks from MusicBrainz, as they're looked up, and a function
 * that tries again after a failure.
 */
export function useAlbumDetails(album: Album) {
  const { title, artist, year, format, coverUrl } = album;
  // Keyed on what's looked up, rather than the album, which changes whenever
  // it's marked owned or wishlisted.
  return useLookup(
    lookups,
    JSON.stringify([title, artist, year, format, coverUrl]),
    () => getAlbumDetails({ title, artist, year, format, coverUrl }),
  );
}
