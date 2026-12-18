import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { AlbumDetails, getAlbumDetails } from "../../api/albumDetails";
import { MusicBrainzError } from "../../api/musicBrainz";
import { NoMotion } from "../../test/NoMotion";
import { Album } from "../../types";

vi.mock("../../api/albumDetails", async (importOriginal) => ({
  ...(await importOriginal()),
  getAlbumDetails: vi.fn(),
}));

const KID_A: AlbumDetails = {
  releaseGroupUrl: "https://musicbrainz.org/release-group/rg-1",
  release: {
    url: "https://musicbrainz.org/release/kid-a",
    year: 2000,
    country: "GB",
    format: "CD",
    labels: ["Parlophone CDKIDA 1"],
  },
  discs: [
    {
      format: "CD",
      tracks: [
        {
          number: "1",
          title: "Everything in Its Right Place",
          lengthMs: 251_426,
        },
        { number: "2", title: "Kid A", lengthMs: 284_506 },
      ],
    },
  ],
};

const album = (title: string, details: Partial<Album> = {}): Album => ({
  id: title,
  title,
  artist: "Radiohead",
  year: 2000,
  format: "cd",
  status: "owned",
  ...details,
});

/** Opens the page of the album by clicking its cover. */
async function openAlbumPage(albums: Album[], title: string) {
  localStorage.setItem("album-tracker:albums", JSON.stringify(albums));
  const user = userEvent.setup();
  render(<App />, { wrapper: NoMotion });
  await user.click(screen.getByRole("button", { name: `Open ${title}` }));
  const dialog = await screen.findByRole("dialog");
  // Past antd's opening animation.
  await waitFor(() => expect(dialog).toBeVisible());
  return { user, dialog };
}

describe("the album page", () => {
  beforeEach(() => {
    vi.mocked(getAlbumDetails).mockReset();
  });

  it("shows the album's tracks, and where to listen to it", async () => {
    vi.mocked(getAlbumDetails).mockResolvedValue(KID_A);
    const { dialog } = await openAlbumPage(
      [album("Kid A", { notes: "First pressing" })],
      "Kid A",
    );

    expect(within(dialog).getByText("First pressing")).toBeVisible();
    expect(
      await within(dialog).findByText("Everything in Its Right Place"),
    ).toBeVisible();
    expect(within(dialog).getByText("4:11")).toBeVisible();
    // How many tracks, and how long they are.
    expect(within(dialog).getByText("2 tracks")).toBeVisible();
    expect(within(dialog).getByText("8:56")).toBeVisible();
    expect(
      within(dialog).getByText(
        /^From the 2000 CD release, Parlophone CDKIDA 1, on/,
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("link", { name: /spotify/i }),
    ).toHaveAttribute(
      "href",
      "https://open.spotify.com/search/Radiohead%20Kid%20A",
    );
    expect(getAlbumDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Kid A",
        artist: "Radiohead",
        format: "cd",
      }),
    );
  });

  it("says when it's offline, and tries again", async () => {
    vi.mocked(getAlbumDetails)
      .mockRejectedValueOnce(
        new MusicBrainzError("offline", "The browser is offline"),
      )
      .mockResolvedValueOnce(KID_A);
    const { user, dialog } = await openAlbumPage(
      [album("OK Computer")],
      "OK Computer",
    );

    expect(await within(dialog).findByText(/you're offline/i)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(
      await within(dialog).findByText("Everything in Its Right Place"),
    ).toBeVisible();
  });

  it("says when MusicBrainz doesn't have the album", async () => {
    vi.mocked(getAlbumDetails).mockResolvedValue(undefined);
    const { dialog } = await openAlbumPage(
      [album("Garage Demos")],
      "Garage Demos",
    );

    expect(
      await within(dialog).findByText(
        "MusicBrainz doesn't have this album's tracks.",
      ),
    ).toBeVisible();
  });

  it("edits the album from its page", async () => {
    vi.mocked(getAlbumDetails).mockResolvedValue(KID_A);
    const { user, dialog } = await openAlbumPage(
      [album("Amnesiac")],
      "Amnesiac",
    );

    await user.click(within(dialog).getByRole("button", { name: /edit/i }));

    await waitFor(() =>
      expect(screen.getByLabelText("Title")).toHaveValue("Amnesiac"),
    );
    expect(screen.getByText("Edit album")).toBeInTheDocument();
  });
});
