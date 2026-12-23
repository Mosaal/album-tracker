import { Button, Flex, Typography } from "antd";
import { ExportOutlined } from "@ant-design/icons";
import { createStyles } from "antd-style";

import {
  AppleMusicError,
  AppleMusicOffer,
  findAppleMusicOffer,
} from "../../api/appleMusic";
import { withoutEdition } from "../../api/coverArt";
import {
  DiscogsError,
  DiscogsOffer,
  discogsSearchUrl,
  discogsShopUrl,
  findDiscogsOffer,
} from "../../api/discogs";
import { createLookupCache, useLookup } from "../../hooks";
import { Album, DiscogsAccount, Price } from "../../types";

// Prices change, and Discogs asks that its own aren't shown more than six
// hours after it gave them, so they're looked up again after an hour.
const PRICES_MAX_AGE_MS = 60 * 60 * 1000;
const discogsOffers = createLookupCache<DiscogsOffer | undefined>(
  PRICES_MAX_AGE_MS,
);
const iTunesOffers = createLookupCache<AppleMusicOffer | undefined>(
  PRICES_MAX_AGE_MS,
);

const useStyles = createStyles(({ token }) => ({
  shops: { margin: 0, padding: 0, listStyle: "none" },
  shop: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: token.margin,
    rowGap: token.marginXS,
    paddingBlock: token.paddingSM,
    borderBottom: `${token.lineWidth}px solid ${token.colorSplit}`,
  },
  // Wide enough that on a phone the button goes underneath.
  about: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginXXS,
    flex: "1 1 16em",
    minWidth: 0,
  },
  // A button that reads as a link in a sentence.
  inline: { padding: 0, height: "auto", border: 0 },
}));

/** A price as the device's language writes it, like "€10.99". */
function formatPrice({ value, currency }: Price) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

interface ShopProps {
  name: string;
  /** What it has of the album: a price, or why there's none. */
  children: React.ReactNode;
  /** A link to the album there, or a button to try again. */
  action?: React.ReactNode;
}

function Shop({ name, children, action }: ShopProps) {
  const { styles } = useStyles();
  return (
    <li className={styles.shop}>
      <div className={styles.about}>
        <Typography.Text strong>{name}</Typography.Text>
        {children}
      </div>
      {action}
    </li>
  );
}

/** A button that opens a shop in a new tab. */
const ShopLink = ({
  href,
  children,
}: React.PropsWithChildren<{ href: string }>) => (
  <Button
    href={href}
    target="_blank"
    rel="noreferrer"
    icon={<ExportOutlined />}
    iconPlacement="end"
  >
    {children}
  </Button>
);

const Note = ({ children }: React.PropsWithChildren) => (
  <Typography.Text type="secondary">{children}</Typography.Text>
);

/** How many copies Discogs has for sale, and from how much. */
function describeDiscogsOffer({ forSale, lowestPrice }: DiscogsOffer) {
  if (forSale === 0) {
    return "None for sale right now";
  }
  const copies =
    forSale === 1 ? "1 copy" : `${forSale.toLocaleString()} copies`;
  if (!lowestPrice) {
    return `${copies} for sale`;
  }
  return `${copies} for sale, ${forSale === 1 ? "at" : "from"} ${formatPrice(lowestPrice)}`;
}

const DISCOGS_FAILURES: Record<
  Exclude<DiscogsError["reason"], "unauthorized">,
  string
> = {
  offline: "You're offline. Prices show once you're connected.",
  busy: "Discogs is busy. Try again in a minute.",
  unavailable: "Couldn't reach Discogs.",
};

interface DiscogsShopProps {
  album: Album;
  account: DiscogsAccount;
  onOpenSettings: () => void;
}

/** What's for sale on Discogs, looked up with the account connected. */
function DiscogsPrices({ album, account, onOpenSettings }: DiscogsShopProps) {
  const { title, artist, year, format } = album;
  const [lookup, retry] = useLookup(
    discogsOffers,
    JSON.stringify([title, artist, year, account.token, account.currency]),
    () => findDiscogsOffer({ title, artist, year }, account),
  );

  if (lookup.status === "loading") {
    return (
      <Shop name="Discogs">
        <Note>Looking up prices…</Note>
      </Shop>
    );
  }
  if (lookup.status === "error") {
    const reason =
      lookup.error instanceof DiscogsError
        ? lookup.error.reason
        : "unavailable";
    return reason === "unauthorized" ? (
      <Shop
        name="Discogs"
        action={<Button onClick={onOpenSettings}>Settings</Button>}
      >
        <Note>
          Discogs didn&apos;t accept your token. Connect your account again in
          Settings.
        </Note>
      </Shop>
    ) : (
      <Shop name="Discogs" action={<Button onClick={retry}>Try again</Button>}>
        <Note>{DISCOGS_FAILURES[reason]}</Note>
      </Shop>
    );
  }

  const offer = lookup.value;
  if (!offer) {
    return (
      <Shop
        name="Discogs"
        action={
          <ShopLink href={discogsSearchUrl(album)}>Search Discogs</ShopLink>
        }
      >
        <Note>Discogs doesn&apos;t seem to have this album.</Note>
      </Shop>
    );
  }
  return (
    <Shop
      name="Discogs"
      action={
        offer.forSale > 0 ? (
          <ShopLink href={discogsShopUrl(offer, format)}>
            Shop on Discogs
          </ShopLink>
        ) : (
          <ShopLink href={offer.url}>See on Discogs</ShopLink>
        )
      }
    >
      <Typography.Text>{describeDiscogsOffer(offer)}</Typography.Text>
      <Note>
        {offer.kind === "master" && "Of any version or format. "}
        {/* Discogs asks for this, linked to where the data came from. */}
        <Typography.Link href={offer.url} target="_blank" rel="noreferrer">
          Data provided by Discogs
        </Typography.Link>
      </Note>
    </Shop>
  );
}

function DiscogsShop({
  album,
  account,
  onOpenSettings,
}: Omit<DiscogsShopProps, "account"> & { account?: DiscogsAccount }) {
  const { styles } = useStyles();
  if (account) {
    return (
      <DiscogsPrices
        album={album}
        account={account}
        onOpenSettings={onOpenSettings}
      />
    );
  }
  return (
    <Shop
      name="Discogs"
      action={
        <ShopLink href={discogsSearchUrl(album)}>Search Discogs</ShopLink>
      }
    >
      <Note>New and used copies, from shops and collectors.</Note>
      <Note>
        <Button type="link" className={styles.inline} onClick={onOpenSettings}>
          Connect your Discogs account
        </Button>{" "}
        to see prices here.
      </Note>
    </Shop>
  );
}

function ITunesShop({ album }: { album: Album }) {
  const { title, artist, year } = album;
  const [lookup, retry] = useLookup(
    iTunesOffers,
    JSON.stringify([title, artist, year]),
    () => findAppleMusicOffer({ title, artist, year }),
  );

  if (lookup.status === "loading") {
    return (
      <Shop name="iTunes Store">
        <Note>Looking up the price…</Note>
      </Shop>
    );
  }
  if (lookup.status === "error") {
    const isOffline =
      lookup.error instanceof AppleMusicError &&
      lookup.error.reason === "offline";
    return (
      <Shop
        name="iTunes Store"
        action={<Button onClick={retry}>Try again</Button>}
      >
        <Note>
          {isOffline
            ? "You're offline. Prices show once you're connected."
            : "Couldn't reach the iTunes Store."}
        </Note>
      </Shop>
    );
  }
  const offer = lookup.value;
  return offer ? (
    <Shop
      name="iTunes Store"
      action={<ShopLink href={offer.url}>Buy on iTunes</ShopLink>}
    >
      <Typography.Text>Download, {formatPrice(offer.price)}</Typography.Text>
    </Shop>
  ) : (
    <Shop name="iTunes Store">
      <Note>Not for sale in the iTunes Store.</Note>
    </Shop>
  );
}

function BandcampShop({ album }: { album: Album }) {
  const params = new URLSearchParams({
    q: `${album.artist} ${withoutEdition(album.title)}`.trim(),
    item_type: "a",
  });
  return (
    <Shop
      name="Bandcamp"
      action={
        <ShopLink href={`https://bandcamp.com/search?${params}`}>
          Search Bandcamp
        </ShopLink>
      }
    >
      <Note>Downloads and records, often straight from the artist.</Note>
    </Shop>
  );
}

interface AlbumOffersProps {
  album: Album;
  /** The Discogs account to look up prices with, if one is connected. */
  discogs?: DiscogsAccount;
  onOpenSettings: () => void;
}

/**
 * Where to buy an album, and for how much where that's known: on Discogs,
 * with an account connected, and in the iTunes Store. Looked up while it's
 * shown, and kept for an hour.
 */
export function AlbumOffers({
  album,
  discogs,
  onOpenSettings,
}: AlbumOffersProps) {
  const { styles } = useStyles();
  return (
    <Flex vertical gap="small">
      <ul className={styles.shops} aria-label="Where to buy">
        <DiscogsShop
          album={album}
          account={discogs}
          onOpenSettings={onOpenSettings}
        />
        <ITunesShop album={album} />
        <BandcampShop album={album} />
      </ul>
      <Note>Prices are as listed now, before shipping.</Note>
    </Flex>
  );
}
