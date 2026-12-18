import { useRef } from "react";
import { Button, Dropdown, message } from "antd";
import {
  BarChartOutlined,
  CheckSquareOutlined,
  DownloadOutlined,
  EllipsisOutlined,
  FolderOpenOutlined,
  GithubOutlined,
  PictureOutlined,
  PlayCircleOutlined,
  SettingOutlined,
  ShareAltOutlined,
  UploadOutlined,
} from "@ant-design/icons";

import { albumCount, describeImport } from "../../albums/albumFiles";
import { InvalidCsvError, readCsv } from "../../importExport/csv";
import { downloadCsv, downloadJson } from "../../importExport/downloads";
import { InvalidJsonError, readJson } from "../../importExport/json";
import { createWishlistText } from "../../importExport/wishlist";
import { Album } from "../../types";

interface MoreActionsMenuProps {
  /** Starts picking albums to change or delete together. */
  onSelectAlbums: () => void;
  /** Offers to look up covers for the albums without one. */
  onFindMissingCovers: () => void;
  /** Opens the page of an album owned, picked at random. */
  onPickAlbum: () => void;
  onOpenStats: () => void;
  /** Whether this device syncs with GitHub, which changes the sync item. */
  isSyncConnected: boolean;
  /** Opens the sync setup, or its settings once connected. */
  onOpenSync: () => void;
  onOpenSettings: () => void;
  albums: Album[];
  onImport: (albums: Album[]) => { added: number; skipped: number };
  /** Opens the dialog that imports the albums in a folder of music files. */
  onImportMusicFolder: () => void;
}

const isCsv = (file: File) =>
  file.type === "text/csv" || file.name.toLowerCase().endsWith(".csv");

/**
 * The ⋯ menu: select albums, find missing covers, sync with GitHub, pick an
 * album to play, see stats, share the wishlist, save the collection to a
 * file, add albums from one or from a folder of music, or change settings.
 */
export function MoreActionsMenu({
  albums,
  onImport,
  onImportMusicFolder,
  onSelectAlbums,
  onFindMissingCovers,
  onPickAlbum,
  onOpenStats,
  isSyncConnected,
  onOpenSync,
  onOpenSettings,
}: MoreActionsMenuProps) {
  const [messageApi, messageContextHolder] = message.useMessage();
  const fileInput = useRef<HTMLInputElement>(null);

  const exportJson = () => {
    downloadJson(albums);
    messageApi.success(`Exported ${albumCount(albums.length)}.`);
  };

  const exportCsv = () => {
    downloadCsv(albums);
    messageApi.success(`Exported ${albumCount(albums.length)}.`);
  };

  // The share sheet where there is one, as on phones, or else the clipboard.
  const shareWishlist = async () => {
    const text = createWishlistText(albums);
    if (navigator.share) {
      try {
        await navigator.share({ title: "My wishlist", text });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      messageApi.success("Copied your wishlist, to paste anywhere.");
    } catch {
      messageApi.error("Couldn't share or copy your wishlist.");
    }
  };

  const importFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Cleared so that choosing the same file again still triggers a change.
    event.target.value = "";
    if (!file) {
      return;
    }

    let contents: ReturnType<typeof readJson>;
    try {
      const text = await file.text();
      contents = isCsv(file) ? readCsv(text) : readJson(text);
    } catch (error) {
      messageApi.error(
        error instanceof InvalidJsonError || error instanceof InvalidCsvError
          ? error.message
          : "Couldn't read that file.",
      );
      return;
    }

    const { added, skipped } = onImport(contents.albums);
    const summary = describeImport({
      added,
      skipped,
      unreadable: contents.unreadable,
    });
    if (added > 0) {
      messageApi.success(summary);
    } else {
      messageApi.info(summary);
    }
  };

  return (
    <>
      <Dropdown
        trigger={["click"]}
        menu={{
          items: [
            {
              key: "select",
              icon: <CheckSquareOutlined />,
              label: "Select albums",
              disabled: albums.length === 0,
            },
            {
              key: "find-covers",
              icon: <PictureOutlined />,
              label: "Find missing covers…",
              disabled: albums.every((album) => album.coverUrl),
            },
            {
              key: "sync",
              icon: <GithubOutlined />,
              label: isSyncConnected ? "Sync settings…" : "Sync with GitHub…",
            },
            { type: "divider" },
            {
              key: "pick",
              icon: <PlayCircleOutlined />,
              label: "Pick something to play",
              disabled: !albums.some((album) => album.status === "owned"),
            },
            {
              key: "stats",
              icon: <BarChartOutlined />,
              label: "Collection stats…",
              disabled: albums.length === 0,
            },
            {
              key: "share-wishlist",
              icon: <ShareAltOutlined />,
              label: "Share wishlist…",
              disabled: !albums.some((album) => album.status === "wishlisted"),
            },
            { type: "divider" },
            {
              key: "export-json",
              icon: <DownloadOutlined />,
              label: "Export as JSON",
              disabled: albums.length === 0,
            },
            {
              key: "export-csv",
              icon: <DownloadOutlined />,
              label: "Export as CSV",
              disabled: albums.length === 0,
            },
            {
              key: "import",
              icon: <UploadOutlined />,
              label: "Import JSON or CSV",
            },
            {
              key: "import-music",
              icon: <FolderOpenOutlined />,
              label: "Import music folder…",
            },
            { type: "divider" },
            {
              key: "settings",
              icon: <SettingOutlined />,
              label: "Settings…",
            },
          ],
          onClick: ({ key }) => {
            if (key === "select") {
              onSelectAlbums();
            } else if (key === "find-covers") {
              onFindMissingCovers();
            } else if (key === "sync") {
              onOpenSync();
            } else if (key === "pick") {
              onPickAlbum();
            } else if (key === "stats") {
              onOpenStats();
            } else if (key === "share-wishlist") {
              void shareWishlist();
            } else if (key === "settings") {
              onOpenSettings();
            } else if (key === "export-json") {
              exportJson();
            } else if (key === "export-csv") {
              exportCsv();
            } else if (key === "import-music") {
              onImportMusicFolder();
            } else {
              fileInput.current?.click();
            }
          },
        }}
      >
        <Button icon={<EllipsisOutlined />} aria-label="More actions" />
      </Dropdown>
      <input
        ref={fileInput}
        type="file"
        accept=".json,.csv,application/json,text/csv"
        hidden
        onChange={importFile}
      />
      {messageContextHolder}
    </>
  );
}
