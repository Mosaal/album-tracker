import { useMemo } from "react";
import { Button, Flex, Modal, Typography } from "antd";
import { createStyles } from "antd-style";

import { collectionStats, StatsRow } from "../../albums/albumStats";
import { Album } from "../../types";

const useStyles = createStyles(({ token }) => ({
  totals: { display: "flex", gap: token.marginXL },
  total: {
    fontSize: token.fontSizeHeading2,
    fontWeight: token.fontWeightStrong,
    lineHeight: 1.2,
  },
  heading: { margin: 0 },
  rows: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginXXS,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  // The same columns on every row, so the bars line up.
  row: {
    display: "grid",
    gridTemplateColumns: "9em 1fr 3.5em",
    alignItems: "center",
    gap: token.marginSM,
  },
  label: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  bar: {
    height: token.sizeXS,
    borderRadius: token.borderRadiusXS,
    background: token.colorPrimary,
  },
  count: {
    color: token.colorTextSecondary,
    fontVariantNumeric: "tabular-nums",
    textAlign: "end",
  },
}));

function Bars({ title, rows }: { title: string; rows: StatsRow[] }) {
  const { styles } = useStyles();
  const most = Math.max(...rows.map(({ count }) => count));
  if (rows.length === 0) {
    return null;
  }

  return (
    <Flex vertical gap="small">
      <Typography.Title level={5} className={styles.heading}>
        {title}
      </Typography.Title>
      <ul className={styles.rows} aria-label={title}>
        {rows.map(({ label, count }) => (
          <li key={label} className={styles.row}>
            <span className={styles.label} title={label}>
              {label}
            </span>
            <span aria-hidden>
              <div
                className={styles.bar}
                // At least a sliver, so a count of one still shows.
                style={{ width: `max(${(count / most) * 100}%, 4px)` }}
              />
            </span>
            <span className={styles.count}>{count.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </Flex>
  );
}

interface CollectionStatsDialogProps {
  open: boolean;
  albums: Album[];
  onClose: () => void;
}

/**
 * What the collection holds: how many albums are owned and wanted, and those
 * owned by format, decade and artist, and by the year they were added.
 */
export function CollectionStatsDialog({
  open,
  albums,
  onClose,
}: CollectionStatsDialogProps) {
  const { styles } = useStyles();
  const stats = useMemo(() => collectionStats(albums), [albums]);

  return (
    <Modal
      open={open}
      title="Collection stats"
      onCancel={onClose}
      footer={
        <Button type="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Flex vertical gap="large">
        <div className={styles.totals}>
          <div>
            <div className={styles.total}>{stats.owned.toLocaleString()}</div>
            <Typography.Text type="secondary">owned</Typography.Text>
          </div>
          <div>
            <div className={styles.total}>
              {stats.wishlisted.toLocaleString()}
            </div>
            <Typography.Text type="secondary">on your wishlist</Typography.Text>
          </div>
        </div>
        <Bars title="Formats" rows={stats.byFormat} />
        <Bars title="Decades" rows={stats.byDecade} />
        <Bars title="Top artists" rows={stats.topArtists} />
        <Bars title="Added each year" rows={stats.addedByYear} />
      </Flex>
    </Modal>
  );
}
