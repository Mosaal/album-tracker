import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { BarcodeAlbum, lookUpBarcode } from "../../api/barcodeLookup";
import { NoMotion } from "../../test/NoMotion";
import { Album } from "../../types";

vi.mock("../../api/barcodeLookup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/barcodeLookup")>()),
  lookUpBarcode: vi.fn(),
}));

const STORAGE_KEY = "album-tracker:albums";
const saved = (): Album[] =>
  JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");

const OK_COMPUTER: BarcodeAlbum = {
  barcode: "724384260927",
  title: "OK Computer",
  artist: "Radiohead",
  year: 1997,
  format: "cd",
  coverUrl: "https://coverartarchive.org/release-group/rg-1/front-500",
};

const album = (details: Partial<Album>): Album => ({
  id: "1",
  title: "OK Computer",
  artist: "Radiohead",
  status: "owned",
  ...details,
});

/** Opens the check, with these albums, and types a barcode into it. jsdom has no camera. */
async function check(albums: Album[], barcode = OK_COMPUTER.barcode) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(albums));
  const user = userEvent.setup();
  render(<App />, { wrapper: NoMotion });
  await user.click(screen.getByRole("button", { name: "Check a barcode" }));
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => expect(dialog).toBeVisible());
  await user.type(
    within(dialog).getByRole("textbox", { name: "Barcode number" }),
    barcode,
  );
  await user.click(within(dialog).getByRole("button", { name: "Look up" }));
  return { user, dialog };
}

describe("checking a barcode", () => {
  beforeEach(() => {
    vi.mocked(lookUpBarcode).mockReset().mockResolvedValue(OK_COMPUTER);
  });

  // So it works offline too, and for an album MusicBrainz names differently.
  it("finds an album saved with the barcode without looking it up", async () => {
    const { dialog } = await check(
      [album({ title: "OK Computer (Remastered)", barcode: "0724384260927" })],
      "724384260927",
    );

    expect(await within(dialog).findByText("You have it.")).toBeVisible();
    expect(lookUpBarcode).not.toHaveBeenCalled();
  });

  it("marks an album on the wishlist owned, with what the barcode says", async () => {
    const { user, dialog } = await check([album({ status: "wishlisted" })]);

    expect(
      await within(dialog).findByText("It's on your wishlist."),
    ).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "Mark as owned" }),
    );

    expect(await within(dialog).findByText("You have it.")).toBeVisible();
    expect(saved()).toEqual([
      expect.objectContaining({
        status: "owned",
        format: "cd",
        barcode: "724384260927",
      }),
    ]);
  });

  it("adds an album that isn't in the collection to the wishlist", async () => {
    const { user, dialog } = await check([]);

    expect(
      await within(dialog).findByText("It's not in your collection."),
    ).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "Add to wishlist" }),
    );

    expect(
      await within(dialog).findByText("It's on your wishlist."),
    ).toBeVisible();
    expect(saved()).toEqual([
      expect.objectContaining({ ...OK_COMPUTER, status: "wishlisted" }),
    ]);
  });

  it("says when the one you have is on another format", async () => {
    const { dialog } = await check([album({ format: "vinyl" })]);

    expect(
      await within(dialog).findByText("You have it on Vinyl, not on CD."),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Add as owned" }),
    ).toBeVisible();
  });
});
