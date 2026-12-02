import { useState } from "react";
import { Alert, Avatar, Button, Flex, Modal, theme, Typography } from "antd";
import { PictureOutlined } from "@ant-design/icons";

import { sameBarcode } from "../../albums/albumBarcodes";
import { FORMAT_LABELS } from "../../albums/albumFormats";
import { BarcodeAlbum } from "../../api/barcodeLookup";
import { isSameAlbum } from "../../api/coverArt";
import { Album, AlbumInput } from "../../types";
import { ScanPanel } from "../BarcodeScanDialog";
import { CoverImage } from "../CoverImage";

interface CheckActions {
  onAdd: (input: AlbumInput) => void;
  /** Marks an album on the wishlist owned, as the one scanned. */
  onMarkOwned: (album: Album, scanned: BarcodeAlbum) => void;
  onOpenAlbum: (album: Album) => void;
}

const formatsOf = (albums: Album[]) =>
  [
    ...new Set(
      albums.flatMap(({ format }) => (format ? [FORMAT_LABELS[format]] : [])),
    ),
  ].join(" and ");

interface CheckResultProps extends CheckActions {
  scanned: BarcodeAlbum;
  /** The albums in the collection it's thought to be. */
  matches: Album[];
}

/** Says whether the album scanned is in the collection, and what to do. */
function CheckResult({
  scanned,
  matches,
  onAdd,
  onMarkOwned,
  onOpenAlbum,
}: CheckResultProps) {
  const { token } = theme.useToken();
  const owned = matches.filter(({ status }) => status === "owned");
  const wishlisted = matches.filter(({ status }) => status === "wishlisted");
  // A copy on another format is a different thing to have.
  const isSameCopy = ({ format }: Album) =>
    !format || !scanned.format || format === scanned.format;
  const add = (status: Album["status"]) => {
    const { title, artist, year, format, coverUrl, barcode } = scanned;
    onAdd({ title, artist, year, format, coverUrl, barcode, status });
  };

  let verdict: string;
  let type: "success" | "info" | "warning";
  let actions: React.ReactNode = null;
  if (owned.some(isSameCopy)) {
    type = "success";
    verdict = "You have it.";
  } else if (owned.length > 0) {
    type = "info";
    verdict = `You have it on ${formatsOf(owned)}${
      scanned.format ? `, not on ${FORMAT_LABELS[scanned.format]}` : ""
    }.`;
    actions = (
      <>
        <Button onClick={() => add("owned")}>Add as owned</Button>
        <Button onClick={() => add("wishlisted")}>Add to wishlist</Button>
      </>
    );
  } else if (wishlisted.length > 0) {
    type = "warning";
    verdict = "It's on your wishlist.";
    actions = (
      <Button
        type="primary"
        onClick={() => onMarkOwned(wishlisted[0], scanned)}
      >
        Mark as owned
      </Button>
    );
  } else {
    type = "info";
    verdict = "It's not in your collection.";
    actions = (
      <>
        <Button type="primary" onClick={() => add("wishlisted")}>
          Add to wishlist
        </Button>
        <Button onClick={() => add("owned")}>Add as owned</Button>
      </>
    );
  }
  const shown = owned.find(isSameCopy) ?? owned[0] ?? wishlisted[0];
  const details = [
    scanned.artist,
    scanned.year,
    scanned.format && FORMAT_LABELS[scanned.format],
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Flex vertical gap="small">
      <Flex gap="middle" align="center">
        <Avatar
          shape="square"
          size={64}
          icon={<PictureOutlined />}
          // antd clears the square's background behind an image, which would
          // leave it blank while the cover loads.
          style={
            scanned.coverUrl
              ? { flex: "none", background: token.colorTextPlaceholder }
              : { flex: "none" }
          }
          src={
            scanned.coverUrl ? (
              <CoverImage src={scanned.coverUrl} alt="" loading="eager" />
            ) : undefined
          }
        />
        <Flex vertical style={{ minWidth: 0 }}>
          <Typography.Text strong ellipsis>
            {scanned.title}
          </Typography.Text>
          <Typography.Text type="secondary">{details}</Typography.Text>
        </Flex>
      </Flex>
      <Alert type={type} showIcon title={verdict} />
      <Flex gap="small" wrap>
        {actions}
        {shown && (
          <Button type="link" onClick={() => onOpenAlbum(shown)}>
            Open album
          </Button>
        )}
      </Flex>
    </Flex>
  );
}

interface CheckPanelProps extends CheckActions {
  albums: Album[];
}

const hasBarcode = (album: Album, barcode: string) =>
  album.barcode !== undefined && sameBarcode(album.barcode, barcode);

/** The scanner, and what it found. Mounted only while the dialog is open. */
function CheckPanel({ albums, ...actions }: CheckPanelProps) {
  const [scanned, setScanned] = useState<BarcodeAlbum>();

  // An album saved with the barcode needs no lookup, so it's found offline.
  const findLocally = (barcode: string) => {
    const album = albums.find((album) => hasBarcode(album, barcode));
    return album && { ...album, barcode };
  };
  const matches = scanned
    ? albums.filter(
        (album) =>
          hasBarcode(album, scanned.barcode) || isSameAlbum(album, scanned),
      )
    : [];

  return (
    <Flex vertical gap="large">
      <ScanPanel onFound={setScanned} findLocally={findLocally} />
      {scanned && (
        <CheckResult scanned={scanned} matches={matches} {...actions} />
      )}
    </Flex>
  );
}

interface BarcodeCheckDialogProps extends CheckActions {
  open: boolean;
  albums: Album[];
  onClose: () => void;
}

/**
 * Scans album after album, as in a record shop, and says for each whether
 * it's in the collection, offering to add it, or mark it owned.
 */
export function BarcodeCheckDialog({
  open,
  onClose,
  ...props
}: BarcodeCheckDialogProps) {
  return (
    <Modal
      open={open}
      title="Check a barcode"
      onCancel={onClose}
      footer={
        <Button type="primary" onClick={onClose}>
          Done
        </Button>
      }
      // Unmounting the panel stops the camera.
      destroyOnHidden
    >
      <CheckPanel {...props} />
    </Modal>
  );
}
