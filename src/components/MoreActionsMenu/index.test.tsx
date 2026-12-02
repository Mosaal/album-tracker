import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { createCsv, readCsv } from "../../importExport/csv";
import { createJson, readJson } from "../../importExport/json";
import { NoMotion } from "../../test/NoMotion";
import { Album } from "../../types";

// Album pages look up their tracks, which these tests don't need.
vi.mock("../../api/albumDetails", async (importOriginal) => ({
  ...(await importOriginal()),
  getAlbumDetails: vi.fn(async () => undefined),
}));

const STORAGE_KEY = "album-tracker:albums";
const saved = (): Album[] =>
  JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");

const ALBUMS: Album[] = [
  { id: "1", title: "Kind of Blue", artist: "Miles Davis", status: "owned" },
  { id: "2", title: "In Rainbows", artist: "Radiohead", status: "wishlisted" },
  { id: "3", title: "Blue Lines", artist: "Massive Attack", status: "owned" },
];

function renderApp(albums: Album[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(albums));
  render(<App />, { wrapper: NoMotion });
  return userEvent.setup();
}

const cardTitles = () =>
  [...document.querySelectorAll(".ant-card-meta-title")].map(
    (title) => title.textContent,
  );

const chooseFile = (file: File) =>
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [file] },
  });

/** Catches downloads, returning the spy on the link that's clicked. */
function mockDownloads() {
  URL.createObjectURL = vi.fn(() => "blob:download");
  URL.revokeObjectURL = vi.fn();
  return vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
}

const downloadedText = () =>
  (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text();

describe("more actions menu", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exports the collection as a JSON file", async () => {
    const click = mockDownloads();
    const user = renderApp(ALBUMS);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Export as JSON"));

    expect(readJson(await downloadedText()).albums).toEqual(ALBUMS);
    expect(click.mock.contexts[0]).toMatchObject({
      download: expect.stringMatching(
        /^album-tracker-\d{4}-\d{2}-\d{2}\.json$/,
      ),
    });
    expect(await screen.findByText("Exported 3 albums.")).toBeVisible();
  });

  it("exports the collection as a CSV file", async () => {
    const click = mockDownloads();
    const user = renderApp(ALBUMS);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Export as CSV"));

    expect(readCsv(await downloadedText()).albums).toEqual(
      ALBUMS.map((album) => ({ ...album, id: expect.any(String) })),
    );
    expect(click.mock.contexts[0]).toMatchObject({
      download: expect.stringMatching(/^album-tracker-\d{4}-\d{2}-\d{2}\.csv$/),
    });
    expect(await screen.findByText("Exported 3 albums.")).toBeVisible();
  });

  it("imports albums from a JSON file, skipping ones already in the collection", async () => {
    const user = renderApp([ALBUMS[0]]);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Import JSON or CSV"));
    chooseFile(new File([createJson(ALBUMS)], "albums.json"));

    expect(
      await screen.findByText(
        "Imported 2 albums. Skipped 1 already in your collection.",
      ),
    ).toBeVisible();
    expect(cardTitles()).toEqual(["Blue Lines", "In Rainbows", "Kind of Blue"]);
    expect(saved()).toEqual([
      ALBUMS[0],
      ...ALBUMS.slice(1).map((album) => ({
        ...album,
        addedAt: expect.any(String),
        updatedAt: expect.any(String),
      })),
    ]);
  });

  it("imports albums from a CSV file, skipping ones already in the collection", async () => {
    renderApp([ALBUMS[0]]);

    chooseFile(new File([createCsv(ALBUMS)], "albums.csv"));

    expect(
      await screen.findByText(
        "Imported 2 albums. Skipped 1 already in your collection.",
      ),
    ).toBeVisible();
    expect(cardTitles()).toEqual(["Blue Lines", "In Rainbows", "Kind of Blue"]);
  });

  it.each([
    ["notes.json", "{}", "That isn't a JSON file from Album Tracker."],
    [
      "notes.csv",
      "Name,Year\nKind of Blue,1959",
      "That CSV file needs Title and Artist columns.",
    ],
  ])("refuses %s, which it can't import", async (name, contents, error) => {
    renderApp(ALBUMS);

    chooseFile(new File([contents], name));

    expect(await screen.findByText(error)).toBeVisible();
    expect(saved()).toEqual(ALBUMS);
  });

  it("picks an album owned to play, and another", async () => {
    // The first of the albums it can pick, then the last.
    vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.99);
    const user = renderApp(ALBUMS);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Pick something to play"));
    const page = await screen.findByRole("dialog");
    await waitFor(() => expect(page).toHaveTextContent("Blue Lines"));
    await user.click(
      within(page).getByRole("button", { name: /pick another/i }),
    );

    // Not In Rainbows, which is on the wishlist, nor Blue Lines again.
    await waitFor(() => expect(page).toHaveTextContent("Kind of Blue"));
  });

  it("shares the wishlist as text", async () => {
    const share = vi.fn(async () => {});
    Object.defineProperty(navigator, "share", {
      value: share,
      configurable: true,
    });
    const user = renderApp(ALBUMS);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Share wishlist…"));

    expect(share).toHaveBeenCalledWith({
      title: "My wishlist",
      text: "My wishlist: 1 album\n\nRadiohead – In Rainbows",
    });
    delete (navigator as { share?: unknown }).share;
  });

  it("copies the wishlist where it can't be shared", async () => {
    const user = renderApp(ALBUMS);
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Share wishlist…"));

    expect(
      await screen.findByText("Copied your wishlist, to paste anywhere."),
    ).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(
      "My wishlist: 1 album\n\nRadiohead – In Rainbows",
    );
  });

  it("shows the collection's stats", async () => {
    const user = renderApp(ALBUMS);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByText("Collection stats…"));
    const stats = await screen.findByRole("dialog");

    expect(within(stats).getByText("on your wishlist")).toBeInTheDocument();
    expect(
      within(within(stats).getByRole("list", { name: "Top artists" }))
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["Massive Attack1", "Miles Davis1"]);
  });
});
