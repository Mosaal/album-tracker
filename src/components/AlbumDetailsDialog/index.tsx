import { useState } from "react";
import {
  Button,
  Flex,
  Modal,
  Skeleton,
  Space,
  Tabs,
  Tag,
  Typography,
} from "antd";
import {
  AppleOutlined,
  EditOutlined,
  PictureOutlined,
  SpotifyOutlined,
  SwapOutlined,
  YoutubeOutlined,
} from "@ant-design/icons";
import { createStyles } from "antd-style";

import { FORMAT_LABELS } from "../../albums/albumFormats";
import { AlbumDetails } from "../../api/albumDetails";
import { withoutEdition } from "../../api/coverArt";
import { MusicBrainzError } from "../../api/musicBrainz";
import { Album, DiscogsAccount } from "../../types";
import { AlbumByline } from "../AlbumByline";
import { AlbumOffers } from "../AlbumOffers";
import { AlbumStatusSwitch } from "../AlbumStatusSwitch";
import { CoverImage } from "../CoverImage";
import { useAlbumDetails } from "./useAlbumDetails";

const useStyles = createStyles(({ token, responsive }) => ({
  top: {
    display: "flex",
    gap: token.marginLG,
    [responsive.xs]: { flexDirection: "column" },
  },
  // A tinted square, which shows while the cover loads or if there's none.
  cover: {
    flex: "none",
    display: "grid",
    placeItems: "center",
    width: 200,
    aspectRatio: "1 / 1",
    overflow: "hidden",
    borderRadius: token.borderRadiusLG,
    fontSize: token.fontSizeHeading1,
    color: token.colorTextQuaternary,
    background: token.colorFillTertiary,
    [responsive.xs]: { width: "100%" },
  },
  image: {
    display: "block",
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },
  notes: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  tracks: { margin: 0, padding: 0, listStyle: "none" },
  track: {
    display: "grid",
    gridTemplateColumns: "2.5em 1fr auto",
    gap: token.marginXS,
    paddingBlock: token.paddingXXS,
    borderBottom: `${token.lineWidth}px solid ${token.colorSplit}`,
  },
  secondary: {
    color: token.colorTextSecondary,
    fontVariantNumeric: "tabular-nums",
  },
}));

/** A length in minutes and seconds, like "4:11", or hours, like "1:02:05". */
function toDuration(ms: number) {
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** Searches for the album on each service, which opens its app if it has one. */
function listenLinks({ title, artist }: Album) {
  const terms = encodeURIComponent(`${artist} ${withoutEdition(title)}`);
  return [
    {
      name: "Spotify",
      icon: <SpotifyOutlined />,
      url: `https://open.spotify.com/search/${terms}`,
    },
    {
      name: "Apple Music",
      icon: <AppleOutlined />,
      url: `https://music.apple.com/search?term=${terms}`,
    },
    {
      name: "YouTube Music",
      icon: <YoutubeOutlined />,
      url: `https://music.youtube.com/search?q=${terms}`,
    },
  ];
}

function TrackList({ details }: { details: AlbumDetails }) {
  const { styles } = useStyles();
  const { discs, release } = details;
  const tracks = discs.flatMap((disc) => disc.tracks);
  const length = tracks.every((track) => track.lengthMs !== undefined)
    ? tracks.reduce((sum, track) => sum + (track.lengthMs ?? 0), 0)
    : undefined;
  const from = [release.year, release.format].filter(Boolean).join(" ");

  return (
    <Flex vertical gap="small">
      <Flex justify="space-between" align="baseline">
        <span className={styles.secondary}>
          {tracks.length === 1 ? "1 track" : `${tracks.length} tracks`}
        </span>
        {length !== undefined && length > 0 && (
          <span className={styles.secondary}>{toDuration(length)}</span>
        )}
      </Flex>
      {discs
        .filter((disc) => disc.tracks.length > 0)
        .map((disc, index) => (
          <Flex key={index} vertical gap="small">
            {discs.length > 1 && (
              <Typography.Text strong>
                {[`Disc ${index + 1}`, disc.title].filter(Boolean).join(": ")}
              </Typography.Text>
            )}
            <ol className={styles.tracks}>
              {disc.tracks.map((track, position) => (
                <li key={position} className={styles.track}>
                  <span className={styles.secondary}>{track.number}</span>
                  <span>{track.title}</span>
                  <span className={styles.secondary}>
                    {track.lengthMs !== undefined && toDuration(track.lengthMs)}
                  </span>
                </li>
              ))}
            </ol>
          </Flex>
        ))}
      <Typography.Text type="secondary">
        From the {from ? `${from} ` : ""}release
        {release.labels.length > 0 && `, ${release.labels.join(", ")}`}, on{" "}
        <Typography.Link href={release.url} target="_blank">
          MusicBrainz
        </Typography.Link>
        .
      </Typography.Text>
    </Flex>
  );
}

function Tracks({ album }: { album: Album }) {
  const [lookup, retry] = useAlbumDetails(album);

  if (lookup.status === "loading") {
    return (
      <Skeleton
        active
        title={{ width: "30%" }}
        paragraph={{ rows: 6 }}
        aria-label="Looking up the tracks"
      />
    );
  }
  if (lookup.status === "error") {
    const isOffline =
      lookup.error instanceof MusicBrainzError &&
      lookup.error.reason === "offline";
    return (
      <Space wrap>
        <Typography.Text type="secondary">
          {isOffline
            ? "You're offline. The tracks show once you're connected."
            : "Couldn't reach MusicBrainz for the tracks."}
        </Typography.Text>
        <Button size="small" onClick={retry}>
          Try again
        </Button>
      </Space>
    );
  }
  return lookup.value ? (
    <TrackList details={lookup.value} />
  ) : (
    <Typography.Text type="secondary">
      MusicBrainz doesn't have this album's tracks.
    </Typography.Text>
  );
}

interface AlbumPageProps {
  album: Album;
  /** The Discogs account to look up prices with, if one is connected. */
  discogs?: DiscogsAccount;
  onStatusChange: (album: Album, status: Album["status"]) => void;
  onOpenSettings: () => void;
}

/** What the dialog shows. Mounted only while it's open. */
function AlbumPage({
  album,
  discogs,
  onStatusChange,
  onOpenSettings,
}: AlbumPageProps) {
  const { styles } = useStyles();
  // Tracks the URL that failed, so editing in a different one tries again.
  const [failedUrl, setFailedUrl] = useState<string>();
  const { coverUrl } = album;

  return (
    <Flex vertical gap="large">
      <div className={styles.top}>
        <div className={styles.cover}>
          {coverUrl && coverUrl !== failedUrl ? (
            <CoverImage
              key={coverUrl}
              className={styles.image}
              alt={album.title}
              src={coverUrl}
              loading="eager"
              onError={() => setFailedUrl(coverUrl)}
            />
          ) : (
            <PictureOutlined />
          )}
        </div>
        <Flex vertical gap="small">
          <Typography.Text type="secondary">
            <AlbumByline album={album} />
          </Typography.Text>
          <Flex gap="small" align="center" wrap>
            <AlbumStatusSwitch album={album} onChange={onStatusChange} />
            {album.format && <Tag>{FORMAT_LABELS[album.format]}</Tag>}
          </Flex>
          {album.barcode && (
            <Typography.Text type="secondary">
              Barcode {album.barcode}
            </Typography.Text>
          )}
          {album.notes && <p className={styles.notes}>{album.notes}</p>}
        </Flex>
      </div>
      <Flex gap="small" wrap>
        {listenLinks(album).map(({ name, icon, url }) => (
          <Button
            key={name}
            icon={icon}
            href={url}
            target="_blank"
            rel="noreferrer"
          >
            {name}
          </Button>
        ))}
      </Flex>
      <Tabs
        // An album on the wishlist is one to buy. Marking it owned doesn't
        // switch tabs, and a tab is only looked up once it's shown.
        defaultActiveKey={album.status === "wishlisted" ? "buy" : "tracks"}
        items={[
          {
            key: "tracks",
            label: "Tracks",
            children: <Tracks album={album} />,
          },
          {
            key: "buy",
            label: "Buy",
            children: (
              <AlbumOffers
                album={album}
                discogs={discogs}
                onOpenSettings={onOpenSettings}
              />
            ),
          },
        ]}
      />
    </Flex>
  );
}

interface AlbumDetailsDialogProps {
  open: boolean;
  /** The album shown, kept while the dialog closes. */
  album?: Album;
  /** The Discogs account to look up prices with, if one is connected. */
  discogs?: DiscogsAccount;
  onEdit: (album: Album) => void;
  onStatusChange: (album: Album, status: Album["status"]) => void;
  /** Shows another album, picked at random, when this one was. */
  onPickAnother?: () => void;
  /** Opens the settings, over the album's page, to connect Discogs. */
  onOpenSettings: () => void;
  onClose: () => void;
}

/**
 * An album's page: its cover, details and notes, where to listen to it, its
 * tracks, looked up on MusicBrainz, and where to buy it.
 */
export function AlbumDetailsDialog({
  open,
  album,
  discogs,
  onEdit,
  onStatusChange,
  onPickAnother,
  onOpenSettings,
  onClose,
}: AlbumDetailsDialogProps) {
  return (
    <Modal
      open={open && album !== undefined}
      title={album?.title}
      width={640}
      onCancel={onClose}
      // Unmounting the page stops it looking up tracks while it's closed.
      destroyOnHidden
      footer={
        album && (
          <>
            {onPickAnother && (
              <Button icon={<SwapOutlined />} onClick={onPickAnother}>
                Pick another
              </Button>
            )}
            <Button icon={<EditOutlined />} onClick={() => onEdit(album)}>
              Edit
            </Button>
            <Button type="primary" onClick={onClose}>
              Close
            </Button>
          </>
        )
      }
    >
      {album && (
        // Keyed, so another album, picked at random, opens on its own tab.
        <AlbumPage
          key={album.id}
          album={album}
          discogs={discogs}
          onStatusChange={onStatusChange}
          onOpenSettings={onOpenSettings}
        />
      )}
    </Modal>
  );
}
