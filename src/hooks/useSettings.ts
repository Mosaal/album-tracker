import { useCallback, useEffect, useState } from "react";

import { isRecord } from "../albums/albumFiles";
import { FORMAT_OPTIONS } from "../albums/albumFormats";
import { isGrouping, isSortOrder } from "../albums/albumList";
import { AlbumFormat, DiscogsAccount, Settings } from "../types";

const STORAGE_KEY = "album-tracker:settings";

const isFormat = (value: unknown): value is AlbumFormat =>
  FORMAT_OPTIONS.some((option) => option.value === value);

/** The Discogs account saved, or undefined if it can't be read. */
function toDiscogsAccount(value: unknown): DiscogsAccount | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { token, username, currency } = value;
  return typeof token === "string" &&
    token !== "" &&
    typeof username === "string" &&
    typeof currency === "string" &&
    /^[A-Z]{3}$/.test(currency)
    ? { token, username, currency }
    : undefined;
}

/** The saved settings, with the default for any that are missing or unreadable. */
function readSettings(): Settings {
  let stored: unknown;
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    stored = null;
  }
  const saved: Record<string, unknown> = isRecord(stored) ? stored : {};
  const settings: Settings = {
    gridDensity: saved.gridDensity === "compact" ? "compact" : "normal",
    viewMode: saved.viewMode === "list" ? "list" : "grid",
    sortOrder: isSortOrder(saved.sortOrder) ? saved.sortOrder : "title-asc",
    grouping: isGrouping(saved.grouping) ? saved.grouping : "none",
  };
  if (isFormat(saved.defaultFormat)) {
    settings.defaultFormat = saved.defaultFormat;
  }
  const discogs = toDiscogsAccount(saved.discogs);
  if (discogs) {
    settings.discogs = discogs;
  }
  return settings;
}

/** Settings saved on this device, like the theme. Open tabs stay in step. */
export function useSettings() {
  const [settings, setSettings] = useState(readSettings);

  useEffect(() => {
    // A null key means another tab cleared the storage.
    const reload = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        setSettings(readSettings());
      }
    };
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, []);

  const updateSettings = useCallback((change: Partial<Settings>) => {
    // Read afresh, so a change saved by another tab isn't undone.
    const next = { ...readSettings(), ...change };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSettings(next);
  }, []);

  return { settings, updateSettings };
}
