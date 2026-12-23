import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { getAlbumDetails } from "../../api/albumDetails";
import { AppleMusicError, findAppleMusicOffer } from "../../api/appleMusic";
import { DiscogsError, findDiscogsOffer } from "../../api/discogs";
import { NoMotion } from "../../test/NoMotion";
import { Album, DiscogsAccount } from "../../types";

vi.mock("../../api/albumDetails", async (importOriginal) => ({
  ...(await importOriginal()),
  getAlbumDetails: vi.fn(),
}));
vi.mock("../../api/appleMusic", async (importOriginal) => ({
  ...(await importOriginal()),
  findAppleMusicOffer: vi.fn(),
}));
vi.mock("../../api/discogs", async (importOriginal) => ({
  ...(await importOriginal()),
  findDiscogsOffer: vi.fn(),
}));

const ACCOUNT: DiscogsAccount = {
  token: "secret",
  username: "digger",
  currency: "EUR",
};

// Each test has an album of its own, as prices are kept while the app is
// open.
const album = (title: string, details: Partial<Album> = {}): Album => ({
  id: title,
  title,
  artist: "Radiohead",
  year: 2000,
  status: "wishlisted",
  ...details,
});

const inITunesStore = (price: number) => ({
  price: { value: price, currency: "EUR" },
  url: "https://music.apple.com/pt/album/1?uo=4&app=itunes",
});

function renderApp(albums: Album[], discogs?: DiscogsAccount) {
  localStorage.setItem("album-tracker:albums", JSON.stringify(albums));
  if (discogs) {
    localStorage.setItem("album-tracker:settings", JSON.stringify({ discogs }));
  }
  render(<App />, { wrapper: NoMotion });
  return userEvent.setup();
}

/** Opens the page of the album by clicking its cover. */
async function openAlbumPage(
  user: ReturnType<typeof userEvent.setup>,
  title: string,
) {
  await user.click(screen.getByRole("button", { name: `Open ${title}` }));
  const dialog = await screen.findByRole("dialog");
  // Past antd's opening animation.
  await waitFor(() => expect(dialog).toBeVisible());
  expect(dialog).toHaveTextContent(title);
  return dialog;
}

/** A shop on the album's page, by its name. */
const shop = (dialog: HTMLElement, name: string) =>
  within(within(dialog).getByText(name, { selector: "strong" }).closest("li")!);

describe("where to buy an album", () => {
  beforeEach(() => {
    vi.mocked(getAlbumDetails).mockReset().mockResolvedValue(undefined);
    vi.mocked(findAppleMusicOffer).mockReset().mockResolvedValue(undefined);
    vi.mocked(findDiscogsOffer).mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens an album on the wishlist on where to buy it", async () => {
    vi.mocked(findAppleMusicOffer).mockResolvedValue(inITunesStore(10.99));
    const user = renderApp([album("In Rainbows", { year: 2007 })]);
    const dialog = await openAlbumPage(user, "In Rainbows");

    expect(within(dialog).getByRole("tab", { name: "Buy" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const iTunes = shop(dialog, "iTunes Store");
    expect(await iTunes.findByText(/^Download, .*10\.99$/)).toBeVisible();
    expect(
      iTunes.getByRole("link", { name: /buy on itunes/i }),
    ).toHaveAttribute("href", inITunesStore(10.99).url);
    expect(findAppleMusicOffer).toHaveBeenCalledWith({
      title: "In Rainbows",
      artist: "Radiohead",
      year: 2007,
    });
    // Without an account, Discogs is only searched.
    const discogs = shop(dialog, "Discogs");
    expect(
      discogs.getByRole("link", { name: /search discogs/i }),
    ).toHaveAttribute(
      "href",
      "https://www.discogs.com/shop/list?q=Radiohead+In+Rainbows",
    );
    expect(
      discogs.getByRole("button", { name: "Connect your Discogs account" }),
    ).toBeVisible();
    expect(findDiscogsOffer).not.toHaveBeenCalled();
    expect(
      shop(dialog, "Bandcamp").getByRole("link", { name: /search bandcamp/i }),
    ).toHaveAttribute(
      "href",
      "https://bandcamp.com/search?q=Radiohead+In+Rainbows&item_type=a",
    );
    // The tracks aren't looked up until they're shown.
    expect(getAlbumDetails).not.toHaveBeenCalled();
  });

  it("opens an album owned on its tracks, and looks up prices once Buy is chosen", async () => {
    const user = renderApp([album("OK Computer", { status: "owned" })]);
    const dialog = await openAlbumPage(user, "OK Computer");

    expect(within(dialog).getByRole("tab", { name: "Tracks" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      await within(dialog).findByText(
        "MusicBrainz doesn't have this album's tracks.",
      ),
    ).toBeVisible();
    expect(findAppleMusicOffer).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("tab", { name: "Buy" }));

    expect(
      await shop(dialog, "iTunes Store").findByText(
        "Not for sale in the iTunes Store.",
      ),
    ).toBeVisible();
  });

  it("shows what's for sale on Discogs, with an account connected", async () => {
    vi.mocked(findDiscogsOffer).mockResolvedValue({
      kind: "master",
      id: 2,
      url: "https://www.discogs.com/master/2-Radiohead-Kid-A",
      forSale: 412,
      lowestPrice: { value: 9.5, currency: "EUR" },
    });
    const user = renderApp([album("Kid A", { format: "vinyl" })], ACCOUNT);
    const dialog = await openAlbumPage(user, "Kid A");

    const discogs = shop(dialog, "Discogs");
    expect(
      await discogs.findByText(/^412 copies for sale, from .*9\.50$/),
    ).toBeVisible();
    // Only the copies on the album's format.
    expect(
      discogs.getByRole("link", { name: /shop on discogs/i }),
    ).toHaveAttribute(
      "href",
      "https://www.discogs.com/shop/list?master=2&formatName=Vinyl",
    );
    expect(
      discogs.getByRole("link", { name: "Data provided by Discogs" }),
    ).toHaveAttribute(
      "href",
      "https://www.discogs.com/master/2-Radiohead-Kid-A",
    );
    expect(findDiscogsOffer).toHaveBeenCalledWith(
      { title: "Kid A", artist: "Radiohead", year: 2000 },
      ACCOUNT,
    );
  });

  it("opens the settings over the page when Discogs doesn't accept the token", async () => {
    vi.mocked(findDiscogsOffer).mockRejectedValue(
      new DiscogsError("unauthorized", "Discogs didn't accept the token"),
    );
    const user = renderApp([album("Pablo Honey", { year: 1993 })], ACCOUNT);
    // Settings opened before the page could otherwise stay underneath it.
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Settings…"));
    await user.click(await screen.findByRole("button", { name: "Done" }));
    const page = await openAlbumPage(user, "Pablo Honey");

    const discogs = shop(page, "Discogs");
    expect(await discogs.findByText(/didn't accept your token/)).toBeVisible();
    await user.click(discogs.getByRole("button", { name: "Settings" }));

    // Both are open, and the settings come later, so they're on top.
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(2));
    const settings = screen
      .getAllByRole("dialog")
      .find((dialog) => dialog !== page)!;
    expect(settings).toHaveTextContent("Discogs prices");
    expect(
      page.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("tries again after failing", async () => {
    vi.mocked(findAppleMusicOffer)
      .mockRejectedValueOnce(
        new AppleMusicError("offline", "The browser is offline"),
      )
      .mockResolvedValueOnce(inITunesStore(7.99));
    const user = renderApp([album("Amnesiac", { year: 2001 })]);
    const dialog = await openAlbumPage(user, "Amnesiac");

    expect(
      await shop(dialog, "iTunes Store").findByText(/you're offline/i),
    ).toBeVisible();
    await user.click(
      shop(dialog, "iTunes Store").getByRole("button", { name: "Try again" }),
    );

    expect(
      await shop(dialog, "iTunes Store").findByText(/7\.99/),
    ).toBeVisible();
  });

  it("looks prices up again once they're an hour old, when the app is back in view", async () => {
    vi.mocked(findAppleMusicOffer)
      .mockResolvedValueOnce(inITunesStore(10.99))
      .mockResolvedValueOnce(inITunesStore(6.99));
    const user = renderApp([album("Hail to the Thief", { year: 2003 })]);
    const dialog = await openAlbumPage(user, "Hail to the Thief");
    expect(
      await shop(dialog, "iTunes Store").findByText(/10\.99/),
    ).toBeVisible();

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(
      await shop(dialog, "iTunes Store").findByText(/6\.99/),
    ).toBeVisible();
    expect(findAppleMusicOffer).toHaveBeenCalledTimes(2);
  });
});
