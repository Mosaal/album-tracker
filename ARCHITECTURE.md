# Architecture

This document explains how Album Tracker is built: what each part does, where
it lives, how the parts work together, and why they were built that way. It's
for anyone changing the code. For what the app does and how to use it, see the
[README](README.md).

When a change makes something here wrong, update it in the same pull request.

## Contents

- [The big picture](#the-big-picture)
- [Principles](#principles)
- [Tech stack](#tech-stack)
- [Where things are](#where-things-are)
- [The data](#the-data)
- [Where data is kept](#where-data-is-kept)
- [How a change travels](#how-a-change-travels)
- [The screen](#the-screen)
- [Album rules](#album-rules)
- [Covers](#covers)
- [Album pages](#album-pages)
- [Barcodes](#barcodes)
- [Import and export](#import-and-export)
- [Sync](#sync)
- [Offline and updates](#offline-and-updates)
- [Look and feel](#look-and-feel)
- [Tests](#tests)
- [Build, releases and deploys](#build-releases-and-deploys)
- [Recipes](#recipes)
- [Decisions and trade-offs](#decisions-and-trade-offs)
- [Known limitations](#known-limitations)

## The big picture

Album Tracker is a static web app: HTML, JavaScript and CSS, served by GitHub
Pages. There's no Album Tracker server, API or database. Everything happens in
the browser, which talks to the outside services directly.

```mermaid
flowchart TB
    pages["GitHub Pages"]
    subgraph device["Your browser"]
        sw["Service worker"]
        ui["Interface<br/>App.tsx and components"]
        store["Collection store<br/>albums/albumStore.ts"]
        storage[("localStorage")]
        engine["Sync engine<br/>sync/engine.ts"]
    end
    mb["MusicBrainz and<br/>Cover Art Archive"]
    shops["iTunes Store and<br/>your Discogs account"]
    repo["Your GitHub repository<br/>albums.json"]

    pages -->|the app's files| sw
    sw -->|the app, online or offline| ui
    ui -->|changes, through hooks| store
    ui -->|cover searches and barcodes| mb
    ui -->|prices| shops
    store <--> storage
    store <--> engine
    engine <-->|GitHub's API| repo
```

- **The interface** is React with Ant Design. There's one screen,
  `src/App.tsx`, with the albums as a grid or a list. Everything else opens in
  a dialog over it.
- **The collection** is saved in the browser's `localStorage`, behind a small
  store that the interface and the sync engine share.
- **MusicBrainz and the Cover Art Archive** are called straight from the
  browser, to find covers and look up barcodes, and so is Apple Music's
  search, for covers MusicBrainz doesn't have, and the iTunes Store's prices.
  None needs a key, and all allow requests from other sites.
- **Discogs' prices** are optional. Discogs needs a token for every request,
  so each person who wants them connects their own Discogs account.
- **Sync** is optional. Once it's on, the sync engine keeps the collection in
  step with `albums.json` in a GitHub repository that belongs to the user.
- **A service worker** keeps the app's files and the covers on the device, so
  the app opens and works offline.

## Principles

A few ideas explain most of the decisions below.

- **No server of its own.** Album Tracker isn't a hosted service. Anything
  stored beyond one browser goes somewhere each person sets up for themselves:
  their own GitHub repository. A service that needs an account, like Discogs,
  uses each person's own. Nobody has to run, pay for or trust a server.
- **Local first.** The collection is read and saved on the device, without
  waiting for the network. Covers, barcodes, prices and sync add to the app,
  but it works without them.
- **Don't lose albums.** Everything read from outside is checked. A file the
  app can't fully read is left alone rather than saved over. Deleting can be
  undone, deleted albums are remembered so sync can't bring them back, and
  connecting a device offers an export before replacing its albums.
- **Plain TypeScript under a thin React layer.** Only `App.tsx`,
  `src/components` and `src/hooks` use React. The rules for albums, files,
  sync and the outside services are plain functions and objects, which the
  tests call directly.
- **Load only what's needed.** The barcode reader loads the first time someone
  scans, the music folder import the first time someone opens it, covers load
  as they scroll into view, and the first paint doesn't wait for the
  JavaScript.

## Tech stack

| What                                            | Used for                                    | Why                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| React 19 and TypeScript (strict)                | The interface and everything else           | Components and hooks suit a single interactive screen, and types catch mistakes in the data rules                                  |
| Vite 8                                          | The dev server and the build                | Fast, with little config. The build runs `tsc` first, so type errors fail it                                                       |
| Ant Design 6, antd-style, `@ant-design/icons`   | Components, theming and styles              | A complete, accessible set of components with light and dark themes. antd-style writes each component's styles with theme tokens   |
| vite-plugin-pwa (Workbox)                       | The service worker and the web app manifest | Installable and offline with a few lines of config                                                                                 |
| `barcode-detector` and `zxing-wasm`             | Reading barcodes where the browser can't    | The same API as the browser's own `BarcodeDetector`, backed by ZXing compiled to WebAssembly                                       |
| `music-metadata`                                | Reading the tags of music files             | Reads the tags of every common audio format in the browser, a slice of each file at a time, loading each format's parser as needed |
| `@tanstack/react-virtual`                       | Building only the albums near the screen    | Handles rows of different heights that follow the page's scrolling, and leaves the markup to the app                               |
| Vitest, Testing Library and jsdom               | Tests                                       | Vitest shares Vite's config, and Testing Library tests the app the way people use it                                               |
| ESLint and Prettier                             | Linting and formatting                      | Checked in CI                                                                                                                      |
| GitHub Actions, release-please and GitHub Pages | CI, releases and hosting                    | Free, with nothing to run                                                                                                          |

There's no router, state library or data-fetching library. The app has one
screen, one small store and a handful of `fetch` calls, so they wouldn't earn
their weight.

## Where things are

| Path                 | What it is                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`         | The page. It sets the theme before the first paint, shows a copy of the header until React takes over, and has the link preview tags              |
| `vite.config.ts`     | The base path, the version, the service worker and manifest, and the test setup                                                                   |
| `public/`            | Icons and the link preview image, copied into the build as they are                                                                               |
| `.github/workflows/` | CI, releases and deploys                                                                                                                          |
| `src/main.tsx`       | Starts React, and loads antd's reset CSS                                                                                                          |
| `src/App.tsx`        | The screen. It creates the store, uses the hooks, lays out the components, and holds what's on screen: the search, filters, selection and dialogs |
| `src/types.ts`       | The types shared across the app, like `Album`, `Collection` and `Settings`                                                                        |
| `src/vite-env.d.ts`  | Vite's types, and `__APP_VERSION__`                                                                                                               |

Tests sit next to the code they test, as `*.test.ts` or `*.test.tsx`.

### `src/albums`: albums and their rules

| File               | What it does                                                                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `albumStore.ts`    | The collection store: saves the albums and deleted albums in `localStorage`, and announces every change, other tabs' too                                                   |
| `albumFiles.ts`    | Checks albums read from files (`toAlbum`), finds duplicates, adds imported albums, compares albums found in a music folder with the collection, and words import summaries |
| `albumFormats.ts`  | The five formats, their labels, and the names files use for them                                                                                                           |
| `albumYears.ts`    | Reads years, and works out decades                                                                                                                                         |
| `albumBarcodes.ts` | Reads barcodes, and tells whether two are the same                                                                                                                         |
| `albumStats.ts`    | Counts the albums owned by format, decade, artist and the year they were added, for the stats                                                                              |
| `albumList.ts`     | Searches, filters, sorts and groups the albums for the screen, and lists the artists and decades to filter by                                                              |
| `timestamps.ts`    | Reads and compares dates, and picks the time to record a change at                                                                                                         |

### `src/api`: the outside services

| File               | What it does                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `musicBrainz.ts`   | Requests to MusicBrainz, with retries, and helpers for the files that ask it                                                             |
| `coverArt.ts`      | Finds covers by title and artist, for one album or ten at once, and picks out an album among search results, as tracks and prices do too |
| `barcodeLookup.ts` | Finds an album by its barcode                                                                                                            |
| `appleMusic.ts`    | Finds covers on Apple Music, with the iTunes Search API, for what MusicBrainz lacks, and what albums cost in the iTunes Store            |
| `discogs.ts`       | Connects a Discogs account by its token, finds how many copies of an album are for sale on Discogs and from how much, and links to them  |
| `albumDetails.ts`  | Finds an album's tracks, from the release that stands for it                                                                             |
| `github.ts`        | A small GitHub client: open a repository, read and save a file, and explain failures                                                     |

### `src/barcodes`: reading barcodes

| File               | What it does                                                         |
| ------------------ | -------------------------------------------------------------------- |
| `barcodeReader.ts` | Picks a barcode reader: the browser's own, or ZXing's                |
| `zxingReader.ts`   | Loads ZXing and its WebAssembly file, only when the browser needs it |

### `src/importExport`: files

| File              | What it does                                                                           |
| ----------------- | -------------------------------------------------------------------------------------- |
| `json.ts`         | Writes and reads JSON exports                                                          |
| `csv.ts`          | Writes and reads CSV files, including Discogs collection exports                       |
| `downloads.ts`    | Saves an export as a file named with the date                                          |
| `wishlist.ts`     | Writes the wishlist as plain text, to share                                            |
| `musicTags.ts`    | Reads the tags of music files, with music-metadata, which it loads when first needed   |
| `musicLibrary.ts` | Puts the tracks of a music folder together into albums, and says which look incomplete |

### `src/covers`: finding missing covers

| File             | What it does                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `coverFinder.ts` | Looks up covers for albums without one, in the background, ten albums a search and a search a second, and saves them as it goes |

### `src/sync`: syncing through GitHub

| File             | What it does                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `engine.ts`      | The sync engine: when to sync, a sync round, connecting and disconnecting, and the status |
| `merge.ts`       | Merges this device's collection with the repository's                                     |
| `syncFile.ts`    | Writes and reads `albums.json`, and words the commit messages                             |
| `config.ts`      | Saves the repository and token on the device                                              |
| `setupCode.ts`   | Setup codes, to connect another device                                                    |
| `githubLinks.ts` | Links to GitHub's forms for a new repository and a new token, filled in                   |
| `syncStatus.ts`  | Puts the sync status in a sentence                                                        |

### `src/hooks`: React hooks

| File                | What it does                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `useAlbums.ts`      | The albums, and every change to them: add, edit, mark, delete with undo, import from files and music folders |
| `useCoverFinder.ts` | Creates the cover finder, and stops it when the app closes                                                   |
| `useGitHubSync.ts`  | Creates and starts the sync engine, and follows its state                                                    |
| `useSettings.ts`    | This device's settings                                                                                       |
| `useLookup.ts`      | Looks something up while a component is shown, and keeps what it found while the app is open, or for a while |
| `useThemeMode.ts`   | Light, dark or the system's theme, whichever was chosen                                                      |
| `useMediaQuery.ts`  | Whether a CSS media query matches                                                                            |

### `src/components`: the interface

Each component has a folder with an `index.tsx`, and some an `index.test.tsx`.
`src/components/index.ts` exports the ones `App.tsx` uses, except
`MusicFolderDialog`, which `App.tsx` loads the first time it's opened. The rest
are parts of those.

| Component               | What it is                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Layout`                | The theme, the header (name, version, sync icon and theme menu) and the page background. `theme.ts` beside it has the theme overrides, and `pinPage.ts` holds the page still behind dialogs |
| `AlbumFilters`          | Search, sort, grouping, the status, format, artist and decade filters, and the album count                                                                                                  |
| `AlbumViewToggle`       | Grid or list                                                                                                                                                                                |
| `AlbumSection`          | A heading and its albums, when they're grouped. A long collection only uses the heading                                                                                                     |
| `AlbumView`             | The albums shown, as a grid or a list, in sections when grouped. A long collection only has the rows near the screen built                                                                  |
| `MoreActionsMenu`       | The ⋯ menu: select albums, sync, pick an album to play, stats, share the wishlist, export, import and settings. Shares and exports itself                                                   |
| `CollectionStatsDialog` | What the collection holds, as bars                                                                                                                                                          |
| `MusicFolderDialog`     | Imports the albums in a folder of music files: choose the folder, read it, pick the format and the albums                                                                                   |
| `AlbumCard`             | An album in the grid                                                                                                                                                                        |
| `AlbumRow`              | An album in the list                                                                                                                                                                        |
| `AlbumByline`           | The artist and year, like "Miles Davis · 1959"                                                                                                                                              |
| `CoverImage`            | A cover that fades in once it has loaded, wherever covers show. Loads the Cover Art Archive's and Apple Music's with CORS, so they can be kept offline                                      |
| `AlbumStatusSwitch`     | Owned or wishlisted, switched in one click                                                                                                                                                  |
| `AlbumNotesButton`      | Shows an album's notes in a popover                                                                                                                                                         |
| `AlbumActionButtons`    | The edit and delete buttons                                                                                                                                                                 |
| `AlbumCheckbox`         | Picks an album in selection mode                                                                                                                                                            |
| `SelectionBar`          | What to do with the selected albums                                                                                                                                                         |
| `AlbumDetailsDialog`    | An album's page: where to listen, and its tracks and where to buy it, in tabs. `useAlbumDetails.ts` beside it looks the tracks up                                                           |
| `AlbumOffers`           | The album page's **Buy** tab: Discogs, the iTunes Store and Bandcamp, with prices where they're known                                                                                       |
| `AlbumFormModal`        | The add and edit dialog                                                                                                                                                                     |
| `AlbumCoverField`       | The cover field, and the cover search                                                                                                                                                       |
| `BarcodeScanDialog`     | The camera or a typed number, and the barcode lookup. Its `ScanPanel` is shared with `BarcodeCheckDialog`                                                                                   |
| `BarcodeCheckDialog`    | Says whether each album scanned is in the collection, and adds it or marks it owned                                                                                                         |
| `SettingsDialog`        | The grid density, the format for new albums, and the Discogs account                                                                                                                        |
| `SyncSetupDialog`       | Connects to a repository, as a new setup or with a setup code                                                                                                                               |
| `SyncSettingsDialog`    | The sync status, Sync now, the setup code, the token and Disconnect                                                                                                                         |
| `SyncStatusButton`      | The sync icon in the header                                                                                                                                                                 |
| `CoverFinderStatus`     | How finding covers is going, as a ring in the header, with **Stop**                                                                                                                         |
| `UpdatePrompt`          | Registers the service worker, and offers each new version as soon as it's ready. `watchForUpdates.ts` beside it does the watching                                                           |
| `ThemeMenu`             | The theme button in the header, with Light, Dark and System to pick from                                                                                                                    |
| `ExternalLink`          | A link that opens in a new tab                                                                                                                                                              |
| `formRules.ts`          | Form checks the sync dialogs share                                                                                                                                                          |

### `src/test` and `src/utils`

| File                 | What it does                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| `test/setup.ts`      | Runs before the tests: adds jest-dom's matchers, stands in for browser APIs jsdom lacks, and cleans up |
| `test/NoMotion.tsx`  | Turns off antd's animations in tests                                                                   |
| `test/fakeGitHub.ts` | A stand-in for GitHub's API, and in-memory storage for more devices                                    |
| `utils/base64.ts`    | Base64 for any text, not just Latin-1                                                                  |
| `utils/urls.ts`      | Checks that a URL is http or https                                                                     |
| `utils/wait.ts`      | Waits a while, unless it's cancelled first                                                             |

### Which folder uses which

Each layer only imports from the layers below it:

1. `App.tsx`
2. `components`
3. `hooks`
4. `sync` and `covers`
5. `api`, `importExport` and `barcodes`
6. `albums`
7. `utils` and `types.ts`

So `albums` knows nothing about sync or the screen, and nothing below `hooks`
knows about React. Keep it that way: it's what lets the tests check the rules
without rendering anything.

## The data

Everything is defined in `src/types.ts`. An `Album` has:

| Field       | Type               | Notes                                                      |
| ----------- | ------------------ | ---------------------------------------------------------- |
| `id`        | string             | A random UUID, given when it's added                       |
| `title`     | string             | Required                                                   |
| `artist`    | string             | Required                                                   |
| `year`      | number, optional   | The year it came out                                       |
| `coverUrl`  | string, optional   | An http or https URL                                       |
| `format`    | string, optional   | `vinyl`, `cd`, `cassette`, `digital` or `other`            |
| `barcode`   | string, optional   | The digits of the barcode it was scanned by                |
| `status`    | string             | `owned` or `wishlisted`                                    |
| `notes`     | string, optional   | Anything else, like the pressing or its condition          |
| `addedAt`   | ISO date, optional | When it joined the collection. Sorts **Recently added**    |
| `updatedAt` | ISO date, optional | When it last changed. Decides which copy wins when syncing |

Albums saved before the app kept dates have no `addedAt` or `updatedAt`.
Everything that compares dates treats a missing one as older than any other.

The other types:

- **`AlbumInput`** is an album without its id and dates: what the add and edit
  form fills in.
- **`DeletedAlbum`** (`{ id, deletedAt }`) remembers a deletion, so other
  devices delete their copy too, rather than syncing it back.
- **`Collection`** (`{ albums, deleted }`) is everything saved about the
  collection, and what the store and sync work with.
- **`Settings`** has the grid density, the format for new albums, the view,
  sort order and grouping last chosen, and the Discogs account connected, if
  there is one (`DiscogsAccount`). Settings belong to the device and aren't
  synced.

## Where data is kept

The app saves everything in `localStorage`:

| Key                         | Holds                                                    | Used by                                                        |
| --------------------------- | -------------------------------------------------------- | -------------------------------------------------------------- |
| `album-tracker:albums`      | The albums, in the order they were added                 | `albums/albumStore.ts`                                         |
| `album-tracker:deleted`     | The ids of deleted albums, and when                      | `albums/albumStore.ts`                                         |
| `album-tracker:settings`    | The settings, with the Discogs token if one is connected | `hooks/useSettings.ts`                                         |
| `album-tracker:theme`       | `light` or `dark`, or nothing to follow the system       | `hooks/useThemeMode.ts`, and `index.html` before the app loads |
| `album-tracker:github-sync` | The repository and token, while syncing                  | `sync/config.ts`                                               |

Every key starts with `album-tracker:`, because the storage is shared with
anything else on the same origin. Settings, the theme and the sync config fall
back to their defaults when they're missing or can't be read. The service
worker keeps the app's files and covers in caches of its own, as
[Offline and updates](#offline-and-updates) explains.

Why `localStorage` rather than IndexedDB:

- It's synchronous, so the first render already has the albums, with no
  loading state.
- Another tab's changes arrive as `storage` events, which keeps open tabs in
  step for free.
- A personal collection is small: an album takes a few hundred bytes.

The costs: browsers allow about 5 MB for each origin, every change rewrites the
whole list, and Safari can clear it for sites that aren't opened for a while,
unless they're on the Home Screen. Sync and exports are the backup.

### The collection store

`createCollectionStore()` in `albums/albumStore.ts` is the only code that reads
or writes the album keys:

- **`get()`** returns the collection. It never changes in place: every change
  makes a new object, so React can tell what changed by comparing references.
- **`update(change)`** passes the collection to `change`, and saves what it
  returns. Returning the same object means nothing changed: nothing is saved,
  nobody is told, and nothing syncs. Only the lists that changed are written.
- **`subscribe(listener)`** calls the listener after every change. The first
  subscriber also starts listening for `storage` events, so a change in another
  tab reloads the lists and tells everyone.

`App.tsx` creates one store, with `useState(createCollectionStore)`, and gives
it to both `useAlbums` and `useGitHubSync`. So the interface and the sync engine
see the same collection, and each sees the other's changes.

### The hooks

**`useAlbums(store)`** reads the collection with `useSyncExternalStore`, and
returns the albums and the ways to change them. Each change is a function of
the current collection, given to `store.update`, and records its time with
`nextTimestamp`:

- `addAlbum` gives the album a UUID, and sets `addedAt` and `updatedAt`.
- `updateAlbum` does nothing if no detail changed (`sameDetails`), so opening
  the form and saving it as it is doesn't make a commit.
- `setAlbumsStatus` marks albums as owned or wishlisted, and `setAlbumsFormat`
  sets their format. Both only stamp the albums that change.
- `deleteAlbums` removes albums, remembers their deletion, and returns a
  function that undoes it. Undoing puts them back where they were, gives them a
  new `updatedAt` so they win over the deletion when syncing, and forgets the
  deletion.
- `importAlbums` adds the albums that aren't in the collection yet.
- `importMusicFolder` adds albums found in a music folder as owned, in the
  format chosen, and marks the wishlisted ones found there as owned, in one
  change.

**`useSettings`** fills in a default for any setting that's missing or can't
be read. It reads the storage again before each save, so it can't undo a change
made in another tab, and follows other tabs through `storage` events.

**`useThemeMode`** returns the theme chosen (light, dark or system) and whether
it's dark. System, the default, follows the device's theme, as it changes.

**`useGitHubSync(store)`** creates the sync engine once, starts it in an effect
(whose cleanup stops it), and reads its state with `useSyncExternalStore`.

**`useCoverFinder(store)`** creates the cover finder once, and stops it when the
app closes. It doesn't read the finder's state: `CoverFinderStatus` does, so
its progress, which changes every second, only renders that button rather than
the whole screen.

## How a change travels

Editing an album, from the click to the commit:

1. **Edit** on an `AlbumCard` calls `openEditForm` in `App.tsx`, which opens
   `AlbumFormModal` with the album.
2. On **Save**, the form checks its fields, trims them, turns the year into a
   number and calls `onSubmit`. `App.tsx` passes the result to `updateAlbum`.
3. `updateAlbum` calls `store.update`. If nothing changed, it returns the
   collection as it was, and that's the end of it. Otherwise it returns a new
   collection with the edited album and a new `updatedAt`.
4. The store saves `album-tracker:albums` and tells its subscribers. React
   renders the change through `useSyncExternalStore`, and other open tabs get
   a `storage` event and reload it.
5. The sync engine is a subscriber too. It sees that the collection no longer
   matches what GitHub has, shows **pending**, and waits 2 seconds, starting
   over with each change, so a burst of changes makes one commit.
6. Then it runs a sync round: it fetches `albums.json`, merges, and saves it
   with a commit message like `Edit "Kind of Blue" by Miles Davis`. The icon
   shows **synced**.

## The screen

`App.tsx` holds two kinds of state:

- **What's on screen:** the search, the status, format, artist and decade
  filters, the selection, and which dialog is open. These last until the page
  closes.
- **Settings:** the view (grid or list), the sort order and the grouping, saved
  so that each device opens the way it was left, plus the grid density, the
  format for new albums and the Discogs account.

From top to bottom, it renders `Layout` with the header, which shows
`CoverFinderStatus` and `SyncStatusButton` while they have something to show;
the toolbar, with
`AlbumFilters` on one side and `AlbumViewToggle`, the barcode button, **Add
album** and `MoreActionsMenu` on the other; `SelectionBar` in selection mode; and
`AlbumView`, with the albums that `selectAlbums` picks, as `AlbumCard`s in a
grid or `AlbumRow`s in a list. When they're grouped, `groupAlbums` splits them
into sections, each under a heading, with a divider between them. The
dialogs come last: `AlbumDetailsDialog`, `BarcodeCheckDialog`,
`CollectionStatsDialog`, `AlbumFormModal`, `SyncSetupDialog`,
`SyncSettingsDialog`, `SettingsDialog` and `MusicFolderDialog`. The last is loaded with `lazy()` and
only rendered once it's first opened, so its code, about 10 kB compressed,
isn't part of the main bundle.

Some details:

- **Confirmations and messages** come from `Modal.useModal()` and
  `message.useMessage()`, with their holders rendered inside `Layout`, so they
  pick up the theme. antd's static `Modal.confirm()` and `message` wouldn't.
- **Deleting** asks first, with the focus on **Cancel** so Enter can't delete
  by accident. A message then offers **Undo** for 8 seconds.
- **Selection mode** swaps each album's buttons for a checkbox. `SelectionBar`
  marks the selected albums owned or wishlisted, sets their format, or deletes
  them. Only albums still shown count as selected, so a filter can't hide what
  gets changed. Escape ends it, unless the focus is in a dialog.
- **The decade filter** only appears once an album has a year. If the decade
  chosen disappears, say because its last album was deleted, the filter stops
  applying, so a hidden filter can't hide albums.
- **The grid** has 5, 4, 3, 2 or 1 columns, from the widest screens to phones,
  or 6 to 2 when it's compact. Compact cards also have half the padding around
  their details, using antd's small card size.
- **Long collections only have the albums near the screen built.** Up to 100
  albums shown, `AlbumView` builds every card, as it always did. Above that,
  where 2,000 antd cards took more than 2 seconds, it splits them into rows:
  as many albums as fit across in the grid, one in the list, and a heading
  before each section's. TanStack Virtual's `useWindowVirtualizer` then builds
  only the rows on screen and a couple either side, placed in a box as tall as
  all of them, as the page scrolls. The columns come from the same breakpoints
  as the grid's styles. A row starts at an estimated height, is measured once
  built, and again whenever its size changes.
- **A card only renders again when its album does.** `AlbumCard` and
  `AlbumRow` are memoised, `App` gives them handlers that stay the same, and
  selection reaches them as a plain `selected` flag. So flipping a switch,
  ticking an album or opening a dialog renders one card, not all of them.
- **An album's page** opens from its cover in the grid, or its thumbnail in
  the list, both buttons named "Open" and the title. In selection mode the
  checkbox covers the card, so a tap there picks the album instead. `App`
  keeps the album's id, so the page shows the album as it changes, and keeps
  it while the page closes, so the dialog doesn't empty as it animates out.
  **Edit** closes the page and opens the edit form. **Connect your Discogs
  account**, on its **Buy** tab, opens the settings over the page, which stays
  open beneath them. Two dialogs open at once stack in the order they're in the
  page, so `SettingsDialog` is added afresh each time it opens
  (`destroyOnHidden`), which puts it last. See [Album pages](#album-pages).
- **Pick something to play,** in the ⋯ menu, opens the page of an album owned,
  at random: one of those shown, so a filter for vinyl picks a record, or of
  all those owned when none are shown, and not the one just shown. Opened that
  way, the page has **Pick another**. `Math.random` is only called when a pick
  is asked for, never while rendering.
- **Collection stats,** in the ⋯ menu, come from `collectionStats`
  (`albums/albumStats.ts`): how many are owned and wishlisted, then those
  owned by format, by decade, the top 10 artists, and how many were added each
  year, from `addedAt`, so albums from before the app kept dates aren't
  counted there. Albums without a format or a year come last. The bars are
  plain CSS, with the counts beside them for screen readers.
- **The add and edit form** wraps the whole dialog in its `Form`, through
  `modalRender`, so Enter and the button in the footer submit it, and the footer
  can see the fields. A click outside doesn't close it, so a half-filled form
  isn't lost. While the title, artist and format match an album already in the
  collection, it shows a warning and its button reads **Add anyway** or **Save
  anyway**. **Scan a barcode** only shows when adding.
- **Covers** in the grid and list are `<img loading="lazy">`, so only the ones
  near the screen load. One that's missing or fails to load shows a
  placeholder. Each is a `CoverImage`, as are the cover picker's thumbnails and
  the music folder list's. It stays hidden over a tinted square until it has
  loaded, then fades in, so covers don't pop in as they arrive, which can take
  a second or two. A cover that's ready within a tenth of a second, as one from
  a cache is, shows straight away, so switching between grid and list doesn't
  make covers fade again. There's no fade either for people who ask their
  device to reduce motion. Whether a cover has loaded is kept on the
  `<img>` itself, so a long list doesn't render again as each one arrives.

## Album rules

These live in `src/albums`.

- **Checking albums from outside.** Albums from imports and from `albums.json`
  go through `toAlbum`. An album needs a title, an artist and a status of
  `owned` or `wishlisted`, or it can't be read. Other fields are kept only if
  they're valid: a cover must be an http or https URL, a year a whole number
  from 1000 to 9999, and a date an ISO date and time. A format is read by name
  or by a common name for it, and anything else counts as `other`. Text is
  trimmed, and an album without an id gets a new UUID.
- **Duplicates.** `findDuplicate` matches the title and artist, ignoring case
  and spaces around them. The format only tells two albums apart when both have
  one: a vinyl and a CD copy of an album can both be added, but an album without
  a format matches either. The form warns about duplicates, imports skip them,
  and connecting to sync counts the albums only this device has.
- **Formats.** `toFormat` understands the names files use, like `LP`, `12"`,
  `Compact Disc`, `tape` or `FLAC`, and Discogs' `2xLP, Album, RE`, whose first
  part is the medium.
- **Years.** `toYear` reads a number, or text that starts with four digits,
  like "1959-08-17". The form accepts years up to next year, for albums on the
  way.
- **Search, filters and sort.** `selectAlbums` keeps the albums whose title or
  artist contains the search, and that pass every filter, then sorts them. The
  artist filter ignores case. The year sorts put albums without a year last,
  either way, and sort albums from the same year by artist, then title.
  **Recently added** sorts by `addedAt`, newest first. Albums from before the
  app kept dates come last, newest of them first: the reverse of the order
  they're saved in.
- **Grouping.** `groupAlbums` splits the albums `selectAlbums` picked into
  sections, keeping their order within each, so the sort applies inside every
  section:
  - **Artist:** A to Z, ignoring case, headed as the first album shown spells
    the name.
  - **Decade:** oldest first, then "No year".
  - **Format:** in the order the form lists them, then "No format".
  - **Letter:** the first letter of the title, or of the artist when sorting by
    artist, like a record shop's bins. Accents and leading punctuation are
    skipped, so "(What's the Story)" goes under W, and titles that start with a
    number go under "#", last.

  Sections run backwards when the sort goes backwards by the same thing, such
  as Z to A, or newest first when grouping by decade. Sections for albums
  without a year or format stay last either way.

- **Times.** `nextTimestamp` records a change at the current time, or 1 ms
  after the newest time already in the collection, if that's later. That way, a
  device whose clock runs behind can't make its new changes look older than ones
  it already has, which would make them lose when syncing.

## Covers

- **Finding covers.** **Find covers** in the form calls `searchCovers`
  (`api/coverArt.ts`). It searches MusicBrainz's release groups, which are
  albums across all their editions, by title and artist, and returns up to 8.
  Their covers come from the Cover Art Archive by release group: the 250 px
  thumbnail in the picker, and the 500 px image saved with the album. Search
  terms are lowercased and escaped, because MusicBrainz reads them as Lucene
  queries, where an uppercase "AND" in a title would be an operator.
- **Apple Music's covers** follow MusicBrainz's in the picker:
  `searchAppleMusic` (`api/appleMusic.ts`) asks the iTunes Search API, in the
  store for the device's region, for up to 10 albums. It matches the words
  anywhere, so it only keeps albums by the artist typed whose titles contain
  the one typed. Its artwork comes at any size, named in the URL, so it takes
  250 px for the picker and 500 px for the album. Apple Music's copy of an
  album that MusicBrainz's shows is left out, until the archive turns out not
  to have its cover. The picker shows whichever answered: MusicBrainz's error
  only shows when Apple Music found nothing either.
- **Missing covers.** Not every album on MusicBrainz has a cover, and there's
  no asking without loading it, so thumbnails that fail to load are dropped from
  the picker. If they all fail, the picker says the archive may not have them,
  or may be down.
- **Picking a cover** fills in the year too, if it's empty or was filled in by
  the cover picked before. A year that was typed stays.
- **Any image works.** The cover field takes any http or https URL.
- **MusicBrainz requests** all go through `getFromMusicBrainz`
  (`api/musicBrainz.ts`). MusicBrainz turns requests away in short bursts when
  it's busy, so it retries 502, 503 and 504 answers and dropped connections,
  after 1, 2 and 4 seconds. When the browser is offline, it gives up straight
  away. Failures throw a `MusicBrainzError`, with `offline` or `unavailable` as
  the reason, for the interface to explain. Each request takes an
  `AbortSignal`, so closing a dialog cancels its requests.

### Finding missing covers

**Find missing covers…** in the ⋯ menu looks up a cover for every album
without one, after asking, and saying how long it takes. Importing a music
folder does the same, without asking, for the albums it adds or marks owned
that still have none. Both hand the albums to the cover finder,
`createCoverFinder` (`covers/coverFinder.ts`), which works in the background
while the app is open:

- **Ten albums a search,** at least 1.1 seconds apart, as MusicBrainz asks for
  one request a second. `findCovers` (`api/coverArt.ts`) searches for up to
  ten albums at once, needing every word of each title, so that each finds
  only a few results and they nearly always all come back. An album that
  search didn't find, or found without a cover when not every result came
  back, is looked up again by itself, with `findCover` and the usual search,
  which still finds a title with a word that differs, like "&" for "and". In
  a test of 100 albums, that was 14 searches instead of 100, with the same
  covers found. Albums are read from the store when their turn comes, so one
  deleted, or given a cover, meanwhile is skipped.
- **Only the same album's cover.** Both search for the album's title without
  its edition (`withoutEdition` drops "(Remastered 2009)", "[Deluxe Edition]",
  " - EP" and the like), then keep the results whose title and artist match its
  own, ignoring accents, case, punctuation, "&" and a leading "The"
  (`matchCovers`). An album comes before a single, an EP or a live recording
  of the same name, then the year closest to the album's, which picks the
  right one of Weezer's albums called "Weezer". Searches rank results
  differently, so the order never rests on theirs alone. Nothing else is
  taken: a wrong cover is worse than none.
- **Only covers that exist.** It asks the Cover Art Archive for the cover with
  `HEAD` and `redirect: "manual"`: the archive redirects to images it has,
  which the browser hides as an opaque redirect without following it, and
  answers 404 otherwise. It checks up to 3 matches for each album, and all the
  albums of a search at once.
- **Then Apple Music,** for the albums MusicBrainz has no cover for, with
  `findAppleMusicCover`: the same matching, on Apple Music's results, whose
  artwork always exists. Apple turns away more than about 20 searches a
  minute, so it's asked every 3 seconds at most, alongside MusicBrainz: each
  turn goes to whichever can be asked soonest, MusicBrainz when both can.
  When Apple turns a search away, it's tried again a minute later, and after
  three times in a row the run goes on without Apple Music. Its covers are
  Apple's to show, and its terms are written for apps that send people to its
  store, so it only fills in what MusicBrainz can't.
- **Saved in batches,** once 20 covers are waiting or 30 seconds after the last
  save, and at the end. Each save is one change to the store, so the screen
  and sync redo their work a few times rather than once per album. A cover
  isn't saved over one set meanwhile.
- **When MusicBrainz stays busy** after its own retries, the finder waits 30
  seconds, then a minute, then two, trying the same albums each time, while
  Apple Music carries on, and stops if it's still busy. Offline, it stops
  straight away. The covers found are kept either way, and running it again
  carries on: only albums without a cover are looked up.
- **Progress** shows in the header, as a ring that `CoverFinderStatus` draws
  with SVG rather than antd's `Progress`, which would add to the main bundle.
  Clicking it says how far it's got, and offers **Stop**. When a run ends,
  `App.tsx` says how it went (`describeCoverSearch`).

## Album pages

`AlbumDetailsDialog` shows an album's cover, artist, year, status, format and
notes, buttons to listen to it, and two tabs: **Tracks** and **Buy**. An album
on the wishlist opens on **Buy**, as it's one to buy, and the others on
**Tracks**. antd only renders a tab once it's chosen, so each tab looks
things up the first time it's shown, and keeps them while the page is open.
The page is keyed by the album, so **Pick another** opens the next one on its
own tab.

- **Listening** links search for the artist and title, without the edition,
  on Spotify, Apple Music and YouTube Music. On a phone with the app, the link
  opens it.
- **The tracks** come from `getAlbumDetails` (`api/albumDetails.ts`), in up to
  three requests to MusicBrainz:
  1. **The release group,** from the album's cover when that's the Cover Art
     Archive's (`releaseGroupOfCover`), which saves a request, or else from a
     search, with the matching that finding covers uses.
  2. **Its releases,** up to 100, with what each came on (`inc=media`).
     `pickRelease` takes one on the album's format, or else on CD, then
     digital; official before promotions and bootlegs; the earliest, with an
     exact date before one with only a year; and on the fewest discs, rather
     than a deluxe edition. A CD and a record of the same album can number
     their tracks differently, "1" or "A1".
  3. **That release,** with its tracks, their lengths and its labels
     (`inc=recordings+labels`).
- **The tab says where they're from:** how many tracks there are and how long
  they last, the year and format of that release, its labels and catalogue
  numbers, and a link to it on MusicBrainz. A release of more than one disc
  shows each under its own heading.
- **Looking up** goes through `useLookup` (`hooks/useLookup.ts`), which keeps
  each lookup for as long as the app is open, so opening an album again shows
  its tracks straight away. A failure isn't kept, and the tab offers **Try
  again**. Offline, it says the tracks show once you're connected. An album
  MusicBrainz doesn't have says so.

### Where to buy

`AlbumOffers` lists three shops on the **Buy** tab, each with a button that
opens the album there:

- **Discogs,** the marketplace for records, CDs and tapes, new and used. With
  a Discogs account connected, `findDiscogsOffer` (`api/discogs.ts`) searches
  Discogs' master releases, which gather every version of an album, by the
  artist and the title without its edition, and picks the album with the same
  matching as covers (`matchAlbums`), reading Discogs' "Nirvana (2)" and
  "Radiohead\*" as plain names. An album with no master release is looked up
  among the releases instead. Then it reads that master release, or release,
  for how many copies are for sale and the lowest price, in the account's
  currency. That's two requests, or three for an album with only a release.
  The button opens the marketplace's copies, only those on the album's format
  when it's vinyl, a CD or a cassette. Without an account, the row searches
  Discogs' marketplace by the artist and title, and offers to connect one,
  which opens the settings over the page.
- **The iTunes Store,** for a download. `findAppleMusicOffer`
  (`api/appleMusic.ts`) searches Apple's catalogue as for covers, and takes
  the price of the first result that's the same album and for sale, leaving
  out singles. It's the store for the device's region, so the price is in its
  currency. The button adds `app=itunes` to Apple's link, which opens the
  iTunes Store rather than Apple Music on Apple's devices.
- **Bandcamp,** which has no API, only gets a search for albums.

Prices are kept for an hour (`createLookupCache` with a maximum age), as they
change, and Discogs asks that its data isn't shown more than six hours after
it gave it. A tab left open in the background, as on a phone, looks prices up
again when the app comes back, if they're older than that. A shop that
fails says why: offline, or Discogs busy (429) or unreachable, with **Try
again**, or Discogs no longer accepting the token, with a button to the
settings.

### Discogs

Discogs' API needs a token for every request, even a search, and allows
requests from other sites. An app's own key and secret can't be kept secret in
a browser, so each person connects their own account, with a personal access
token from Discogs' developer settings, the way sync uses each person's GitHub
token:

- **Connecting,** in Settings, checks the token with `GET /oauth/identity`,
  then reads the account's profile, `GET /users/{username}`, for the currency
  it buys in. `DiscogsAccount` keeps the token, the username and that
  currency in the settings, as plain text, like the GitHub token. Prices are
  asked for in that currency (`curr_abbr`). **Disconnect** forgets them.
- **The token goes in the `Authorization` header,** as `Discogs token=…`,
  which Discogs' preflight allows, rather than in the URL.
- **A token Discogs turns away** gets a 401 without the headers that let other
  sites read it, so the browser reports a failed request, as when Discogs is
  down. So after a failure while online, `getFromDiscogs` asks Discogs once
  without the token: if it answers, the token was refused (`unauthorized`),
  and if not, Discogs is `unavailable`.
- **Limits:** 60 requests a minute for each account. A page asks at most four
  times.
- **What Discogs asks of apps:** "Data provided by Discogs", next to its
  data and linked to the page it came from, without `nofollow`, which the
  **Buy** tab shows; and a notice that the app isn't affiliated with Discogs,
  which Settings and the README show. Its marketplace data can't be used
  commercially or passed on, and the app only shows it to the account that
  asked for it.

A personal access token can reach the whole account, not just its data, so
the token field says so.

## Barcodes

1. **Scan a barcode** in the add form opens `BarcodeScanDialog`.
2. It asks for the camera with `getUserMedia`, preferring the one on the back,
   and shows what it sees.
3. It creates a barcode reader with `createBarcodeReader`, and reads a frame
   every 250 ms.
4. A barcode of 8 to 14 digits is looked up on MusicBrainz with
   `lookUpBarcode`. While a lookup runs, no other starts, and a barcode that
   stays in view isn't looked up again.
5. If MusicBrainz knows it, the title, artist, year, format, cover and the
   barcode itself are filled in, and the dialog closes. The status and notes
   stay as they were. The form shows the barcode, with **Remove**, only when
   there is one, so a wrong one can be taken off.

The number under the barcode can be typed instead, which is also the way to go
when there's no camera, no permission to use it, or no secure connection.

**Two readers.** `createBarcodeReader` uses the browser's own `BarcodeDetector`
when it reads EAN-13, the barcode on most albums, as Chrome on Android does.
Otherwise, as on iPhones, it loads ZXing: the `barcode-detector` package's
ponyfill, which has the same API, backed by ZXing compiled to WebAssembly
(`zxing-wasm`). It's loaded with `import()`, so neither ZXing's code nor its
950 kB `.wasm` file is part of the app's main bundle.

**The `.wasm` file is served with the app,** imported with Vite's `?url`, rather
than from the CDN the library uses by default. Scanning makes no requests to a
third party, and doesn't depend on that CDN. The file has to match ZXing's
JavaScript, so `zxing-wasm` is pinned to the exact version `barcode-detector`
was built for, and `zxingReader.test.ts` fails if they differ.
`prepareZXingModule` loads the file straight away, so a failure shows as
"Couldn't load the barcode reader" instead of as barcodes never being found,
and `purgeZXingModule` lets the next scan try again.

**The camera only runs while the dialog is open.** Closing it unmounts its
contents (`destroyOnHidden`), which stops the camera and cancels a lookup.
Frames are read on the device, and only the number goes to MusicBrainz.

**Checking a barcode,** from the barcode button by **Add album**, says whether
an album in hand is in the collection, as in a record shop. `BarcodeCheckDialog`
uses the same `ScanPanel`, which carries on scanning after each album, so one
can be scanned after another:

- **An album saved with the barcode** is found without a lookup, so offline
  too. `sameBarcode` (`albums/albumBarcodes.ts`) compares them as GTIN-14, so
  a UPC matches the EAN-13 it's part of.
- **Otherwise** the barcode is looked up, and albums with the same title and
  artist, whatever the edition (`isSameAlbum`), are the same album.
- **It says** "You have it", or that you have it on another format, or that
  it's on your wishlist, or not in your collection, and offers **Mark as
  owned**, **Add to wishlist** or **Add as owned**, which keep the barcode, and
  **Open album**. Marking an album owned also fills in its format and barcode
  from the one in hand, unless it has them.

**The lookup** (`api/barcodeLookup.ts`) searches MusicBrainz's releases for the
barcode. A UPC-A barcode is an EAN-13 one without its leading 0, and MusicBrainz
has both, so it searches for both forms. From the first match, it takes the
release group's title, the artist as credited, the format of its first medium,
and the release group's cover. A release only has its own date, so a second
request gets the year the album first came out. If that fails, the year is left
empty.

## Import and export

These are all in the ⋯ menu, `MoreActionsMenu`.

- **Export as JSON** saves everything about every album:
  `{ "format": "album-tracker", "version": 1, "exportedAt": …, "albums": […] }`.
- **Export as CSV** has the columns Title, Artist, Year, Format, Status, Cover
  URL, Notes and Barcode. It starts with a byte order mark, so Excel reads it as UTF-8.
  Cells that spreadsheets would run as formulas, like ones starting with `=`,
  get an apostrophe in front, and importing takes it off again.
- **Share wishlist…** writes the wishlist as plain text (`createWishlistText`),
  one album a line, by artist, with the year and format, and hands it to the
  device's share sheet (`navigator.share`), or copies it where there's none.
  Cancelling the share sheet does nothing more.
- **The files** are named `album-tracker-YYYY-MM-DD`, with the local date. They
  download through a temporary object URL, which is kept for 40 seconds because
  Safari can still be reading it after the click.
- **Import** reads a JSON export, or a CSV file with a header row. `albums.json`
  from a sync repository has the same shape as a JSON export, so it can be
  imported too. CSV columns are found by name, ignoring case and anything but
  letters, and by other names for them, like "Released" for the year and
  "Collection Notes" for the notes, as Discogs exports have, or "UPC" and
  "EAN" for the barcode. The separator is
  whichever of comma, semicolon and tab the header uses most, since Excel uses
  semicolons in some countries. A row without a status is an album you own.
- **Importing only adds.** `mergeAlbums` skips albums already in the collection,
  by id or as duplicates, and never changes or removes one. Imported albums keep
  their `addedAt` if they have one, and get a new `updatedAt`. The message says
  how many albums were added, how many were already there, and how many
  couldn't be read.

### Music folders

**Import music folder…** opens `MusicFolderDialog`, which adds the albums in a
folder of music files, like CD rips or downloads from any store, as albums you
own.

1. **Choose.** A file input with `webkitdirectory` picks a folder, and gives
   the page every file in it, with its path. Browsers that can't pick folders
   pick files instead. Nothing is uploaded: the files are read where they are.
2. **Read.** `readTracks` (`importExport/musicTags.ts`) keeps the music files,
   by their extension, and reads their tags with music-metadata, four at a time.
   It only reads the tags, not the audio or the cover art in them, so a 7 MB
   MP3 takes about 20 kB of reading. Hidden files, like `.Trashes` or the `._`
   files macOS leaves on other drives, are skipped, as are audiobooks and
   podcasts. Album names that start with dots, like "...And Justice for All",
   aren't hidden. music-metadata is loaded with `import()`, and loads each
   format's parser when it first meets that format.
3. **Albums.** `findAlbums` (`importExport/musicLibrary.ts`) puts the tracks
   together by album artist and title, compared as duplicates are, so the discs
   of an album, and copies of it in other file types, make one album.
   - Titles lose disc suffixes like "(Disc 1)" or "[CD 2]", and folders like
     "CD1" count as part of the album's folder.
   - The artist is the album artist tag, or Various Artists for a compilation.
     Without either, in a folder that has one album, it's the artist of more
     than half the tracks, leaving out guests ("feat."), and Various Artists if
     no artist has that many. In a folder of loose tracks from many albums, it's
     each track's artist, without guests.
   - The year is the one the album first came out, as MusicBrainz Picard tags
     it, then the year in the tags. Tracks that disagree go by the most common,
     then the earliest.
   - The cover comes from the MusicBrainz release group most of the tracks are
     tagged with, if they have one. Nothing is looked up, so a big folder
     doesn't send thousands of searches to MusicBrainz.
   - Files without an album tag go by their folder's name, like "Massive
     Attack - Mezzanine (1998)", or "OK Computer" in a "Radiohead" folder. The
     folder chosen is never used as a name, so a "Music" folder can't become an
     album. Files the app can't place are left out, and counted.
4. **Review.** Nothing is listed until a format is chosen, as it decides which
   albums are new. `matchFoundAlbums` (`albums/albumFiles.ts`) compares the
   albums found with the collection:
   - Owned in that format, or with no format: already there, so not listed.
   - On the wishlist in that format, or with no format: ticked, and marked as
     owned on import, getting the format, and the cover its files name, if it
     had none.
   - Owned only in other formats: listed, unticked, saying which.
   - Anything else is new, including albums wished for in another format: you
     might want the record even with the download. New albums are ticked
     unless they look incomplete (`whyIncomplete`): a single, under 3 tracks,
     or under half the tracks their tags count.
5. **Import.** `importMusicFolder` adds the albums ticked and marks the
   wishlisted ones owned, in one change, so one sync. If the browser's storage
   is full, nothing changes and the dialog says so. The albums it added or
   marked that still have no cover then have one looked up, as
   [finding missing covers](#finding-missing-covers) does.

A library can have thousands of albums, so each row of the list is plain
elements rather than antd components, rows out of view skip layout with
`content-visibility: auto`, and ticking one only renders that row again. A list
of 2,000 albums takes about 150 ms to show, and scrolls smoothly.

## Sync

The README explains sync for the people using it, in
[Sync across devices](README.md#sync-across-devices). This is how it works.

### Why GitHub

Sync had to work without a server of Album Tracker's own, so each person
brings their own storage. A GitHub repository fits:

- Its API takes requests from web pages on other sites, so the app can talk to
  it directly.
- Fine-grained personal access tokens can be limited to one repository's
  contents.
- Every save is a commit, so the history is a backup of every change.
- A save names the version of the file it replaces (its `sha`), and GitHub turns
  it down if the file has changed since, so devices can't overwrite each other's
  changes.
- It's free, and `albums.json` can be read, and even edited, on GitHub.

What was ruled out:

| Option                         | Why not                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| A server for Album Tracker     | Someone would have to run it, pay for it and look after everyone's data                        |
| Dropbox                        | Without an app the maintainer registers and runs, each person would have to register their own |
| Google Drive                   | Tokens for apps in the browser last about an hour, with no refresh token to renew them         |
| OneDrive                       | Refresh tokens for apps in the browser expire after 24 hours                                   |
| iCloud                         | Needs the paid Apple Developer Program                                                         |
| Signing in with GitHub (OAuth) | Needs a client secret, so a server, and GitHub's token endpoint doesn't take browser requests  |
| GitHub gists                   | A token that can reach gists can reach every gist on the account                               |

### The file

`albums.json` holds the albums in the same shape as a JSON export, plus the
deleted albums. The app writes it like this:

```json
{
  "format": "album-tracker",
  "version": 3,
  "albums": [
    {
      "id": "7d0c9a52-4b1e-4f8a-9d3c-2e6b1a5f8c47",
      "title": "Kind of Blue",
      "artist": "Miles Davis",
      "year": 1959,
      "format": "vinyl",
      "barcode": "5099749523825",
      "status": "owned",
      "coverUrl": "https://coverartarchive.org/release-group/…/front-500",
      "notes": "2015 reissue",
      "addedAt": "2025-01-02T10:00:00.000Z",
      "updatedAt": "2025-01-05T18:30:00.000Z"
    }
  ],
  "deleted": [
    {
      "id": "c3e8f1d4-6a2b-4c9e-8f7d-1b5a3e9c2d60",
      "deletedAt": "2025-01-04T09:12:00.000Z"
    }
  ]
}
```

- **Small diffs.** The keys are always in the same order (`ALBUM_KEYS`), and the
  deletions are sorted oldest first, so each commit's diff only shows what
  changed.
- **Versions.** Version 2 added years and notes, and version 3 barcodes. An
  older version of the app
  would drop fields it doesn't know about when it saves, so it refuses to sync
  with a newer file, and asks to be reloaded instead.
- **Strict reading.** The app saves over this file, so it reads it carefully.
  If anything's wrong, it leaves the file alone, and syncing stops with a
  message saying why until it's fixed:
  - If it isn't JSON from Album Tracker, `readSyncFile` throws an
    `InvalidSyncFileError`.
  - If a newer version of the app saved it, a `NewerSyncFileError`.
  - If any album or deletion in it can't be read, perhaps after an edit on
    GitHub, an `UnreadableEntriesError`, since saving would lose them.
- **Albums added on GitHub** without an id, or with one copied from another
  album, get an id made from a hash of their details, so every device gives
  them the same one. The next save writes it into the file.

### When it syncs

| When                                                                                    | Why                                                                  |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| The app starts                                                                          | To catch up with other devices                                       |
| 2 seconds after a change, starting over with each change                                | So a burst of changes makes one commit                               |
| The app comes back into view or gets the focus, 30 seconds or more after the last round | To pick up other devices' changes, without a request at every switch |
| The app is hidden with changes not yet sent                                             | The browser may stop it soon after                                   |
| The connection comes back                                                               | To send what was changed offline                                     |
| **Sync now** in Sync settings                                                           | On request                                                           |
| Another tab connects, changes the token or disconnects                                  | So open tabs follow each other's sync settings                       |

When the engine merges changes from GitHub into the store, it sets `isMerging`,
so they don't count as changes to send.

### A sync round

```mermaid
sequenceDiagram
    participant Store as Collection store
    participant Engine as Sync engine
    participant GitHub as GitHub API
    Note over Engine: A change 2 s ago, or another reason to sync
    Engine->>GitHub: GET albums.json
    GitHub-->>Engine: The file and its sha
    Engine->>Store: Merge it into this device's collection
    alt The merged file is the same as GitHub's
        Note over Engine: Nothing to send
    else There's something to send
        Engine->>GitHub: PUT albums.json, with the sha and a commit message
        alt Nobody saved in between
            GitHub-->>Engine: Saved
        else Another device saved first
            GitHub-->>Engine: 409 Conflict
            Note over Engine: Wait 1, 2 or 4 s, then start again
        end
    end
```

1. Fetch `albums.json` and its `sha`.
2. Read it, and merge it into this device's collection with
   `mergeCollections`. The store is only updated if that changes something.
3. Write the merged collection as the file's text. If it's the same as the file
   on GitHub, there's nothing to send, and the round is done.
4. Otherwise, save it with the `sha` it was based on, and a commit message from
   `describeChanges`, like `Add 3 albums, edit 1 and delete 1` or
   `Mark "Blue" by Joni Mitchell as owned`.
5. If GitHub answers that the file changed in the meantime, because another
   device saved, wait 1 second and start again from the top, then 2, then 4.
   After that, give up and report it.

Rounds never overlap: one runs at a time, with at most one more waiting behind
it. Across tabs, a Web Lock (`album-tracker:sync`) lets only one tab sync at a
time, so two tabs don't make a commit each. If the repository or token changes
during a round, because another tab disconnected, say, the round stops.

The engine remembers the text of the file it last synced, and compares the
collection with it to know whether there's anything to send. That's the
**pending** status.

### Merging

`mergeCollections(local, remote)` in `sync/merge.ts` runs on every round:

- **For each album, the latest change wins,** by `updatedAt`. On a tie, the
  repository's copy wins, so an edit made on GitHub, which leaves `updatedAt`
  as it was, sticks. When both copies are the same, this device's stays, so
  the albums that didn't change aren't drawn again.
- **A deletion wins over the changes made before it.** If either side deleted
  an album at or after its last change, it's gone. If it changed after it was
  deleted, by an undo or an import, it stays, and the deletion is forgotten.
- **The order** is the repository's, followed by the albums only this device
  has.

It's "last change wins" for each album as a whole: simple, predictable, and the
file stays plain JSON that people can read and edit. For one person's devices,
two changes to the same album between syncs are rare. When they happen, the
later one wins, including fields only the earlier one changed. The README lists
what this means for people in [Limitations](README.md#limitations).

Deletions are remembered forever. Otherwise, a device that was offline for a
while would bring deleted albums back. Each takes under 100 bytes.

### Statuses

| Status         | In the header         | Meaning                                             |
| -------------- | --------------------- | --------------------------------------------------- |
| `disconnected` | Nothing               | Not syncing                                         |
| `syncing`      | Spinning arrows       | A round is running                                  |
| `synced`       | A cloud               | Up to date, as of the last round                    |
| `pending`      | A cloud with an arrow | Changes are waiting to be sent                      |
| `offline`      | A broken link         | GitHub couldn't be reached. It syncs when it's back |
| `error`        | A warning             | Something needs attention. Sync settings says what  |

`describeSyncError` in `sync/engine.ts` puts each failure into words: a token
that GitHub doesn't accept or that can't save, a repository it can't find, the
rate limit and when it lifts, repeated conflicts, problems at GitHub, and the
file problems above.

### Connecting

`SyncSetupDialog` has two ways in:

- **New setup** takes a repository and a token. Its links open GitHub's forms
  filled in (`sync/githubLinks.ts`): a private repository called
  `album-collection`, and a fine-grained token called "Album Tracker" with
  read and write access to contents and no expiry. A link can't pick the
  repository for the token, so the dialog says to.
- **Setup code** takes a code copied from a device that's already syncing.

Then it connects:

1. `engine.check` opens the repository with the token, and reads `albums.json`
   if there is one.
2. If the repository is public, it asks first: anyone could see the
   collection.
3. If the repository has a collection, it replaces this device's. If this
   device has albums the repository doesn't, it says how many and offers to
   **Export first**.
4. If it has none, this device's collection starts it: `engine.connect` creates
   `albums.json` with a commit like `Start syncing 12 albums`. If another device
   created it in the meantime, GitHub refuses, and the dialog asks to connect
   again.
5. The repository and token are saved, and a round catches up with anything
   saved since the check.

**Setup codes** (`sync/setupCode.ts`) are `album-tracker-sync:` followed by the
repository and token, as JSON in base64url: one thing to copy and paste, which
messaging apps leave alone. Sync settings copies it to the clipboard, or shows
it to copy by hand if the clipboard can't be used. It includes the token, so
it's only for your own devices. It isn't offered as a QR code: the iPhone's
Camera app finds "No usable data" in a QR code of plain text, so it can't be
copied from one.

**Changing the token** checks that the new one opens the repository before it's
saved. **Disconnecting** forgets the repository and token on this device. The
albums stay as they are, on the device and on GitHub.

### Talking to GitHub

`createGitHubClient(token)` in `api/github.ts` makes three requests to
`api.github.com`:

- `GET /repos/{owner}/{repo}`, to check the repository exists, the token opens
  it, and whether it's private.
- `GET /repos/{owner}/{repo}/contents/albums.json`, for the file and its `sha`.
  Files over 1 MB come without their contents, so those are fetched through the
  Git blobs API.
- `PUT /repos/{owner}/{repo}/contents/albums.json`, to commit the file to the
  default branch, naming the `sha` it replaces.

Requests send the token as a Bearer token, and pin the API version. They also
skip the browser's cache (`cache: "no-cache"`): GitHub lets browsers reuse its
answers for a minute, which could hide another device's save, and checking back
doesn't count against the rate limit when nothing changed. Failures become a
`GitHubError` with a reason:

| Reason         | When                                                                     |
| -------------- | ------------------------------------------------------------------------ |
| `offline`      | The request didn't get an answer                                         |
| `unauthorized` | 401: GitHub doesn't accept the token                                     |
| `forbidden`    | 403: the token can't do this                                             |
| `rate-limited` | 403 or 429 with rate limit headers. Says when the limit lifts, if it can |
| `not-found`    | 404: no such repository, or the token can't open it                      |
| `conflict`     | 409, or 422 when creating a file that already exists                     |
| `unavailable`  | Anything else                                                            |

`parseRepo` accepts `owner/name`, a GitHub URL or a clone address.

### The token

The token is a fine-grained personal access token that can only read and write
the contents of one repository. It doesn't expire, so sync doesn't stop without
warning, and deleting it on GitHub revokes it everywhere.

It's saved in `localStorage`, as plain text, like the albums. Anything running
on the same origin could read it. The app loads no scripts from other sites, and
the token can't reach anything but that one repository. On GitHub Pages, all of
an account's project sites share an origin, `https://<owner>.github.io`, and so
share the storage: only publish sites you trust there, or use a custom domain.

## Offline and updates

vite-plugin-pwa builds the service worker, with Workbox, and the web app
manifest, both configured in `vite.config.ts`. It's off in development.

- **The app's files** are downloaded on the first visit (`globPatterns`): the
  JavaScript, CSS, HTML, icons and manifest. Later visits load them from the
  device, online or not, and opening the app offline gets the saved
  `index.html`. That includes the JavaScript loaded only when needed, like the
  music folder dialog and music-metadata, about 340 kB before compression, so
  a music folder can be read offline. The link preview image, `og-image.png`,
  is left out, and so is ZXing's `.wasm` file: looking a barcode up needs the
  network anyway, and the file is nearly as big as everything else put
  together.
- **Covers** are saved as they're shown, so they stay visible offline.
  `CoverImage` loads the Cover Art Archive's with CORS
  (`crossorigin="anonymous"`), which the archive and archive.org allow through
  both their redirects, and Apple Music's, from `mzstatic.com`, so the service
  worker can see what came back: the `covers` cache keeps only covers that
  loaded, at their real size, up to 5,000. Covers from other sites load
  without CORS, as a site that doesn't allow it would fail them. The worker
  can't see whether one of those loaded, so it keeps the answer as it is, in
  `other-covers`, up to 300, as browsers count each as several megabytes of
  storage, whatever its size. A copy kept without CORS can't answer a request
  made with it, hence the two caches, and `main.tsx` deletes `album-covers`,
  where every cover was kept before. The 250 px thumbnails, in the cover
  picker and the music folder list, are left out: they're only shown while
  choosing.
- **Updates.** `UpdatePrompt` registers the service worker once the page has
  loaded, so it doesn't hold up the first paint, with `watchForUpdates.ts`
  beside it. When the browser finds a new version, it downloads its files in
  the background, and the new version waits: by itself, it only takes over once
  no tab or window has the old one open, which a phone can put off for days. So
  as soon as it's ready, a notification offers it. **Reload** sends it
  Workbox's `SKIP_WAITING` message, which has it take over, then reloads the
  page; if another tab has already done that, it just reloads. **Later** leaves
  it waiting. After the reload, a message says which version is running. The
  browser only looks for a new version as a page loads, and a Home Screen app
  comes back without loading, so `watchForUpdates` also looks whenever the app
  comes back into view. The config has `registerType: "prompt"` and
  `injectRegister: false`, as the app registers the service worker itself.
  Don't switch to `"autoUpdate"` without `injectRegister`: vite-plugin-pwa then
  has each new version take over at once, under a page that might be half way
  through something.
- **The first paint.** An inline script in `index.html` picks the theme the
  same way `useThemeMode` does, and sets `data-theme` on `<html>`. Inline CSS
  then paints the background and a copy of the header in that theme, so the
  page shows the header straight away, in the right colours, while the
  JavaScript loads. React replaces it on its first render. The CSS uses
  `[data-theme]` selectors rather than `light-dark()`, which the build's CSS
  minifier rewrites into something that doesn't work here. Keep the copy in step
  with `Layout`.
- **The page around the app.** Mobile browsers paint the page's own background
  around their status bar and toolbars, so `PageBackground` in `Layout` keeps
  `data-theme`, `color-scheme` and the background of `<html>` in step with the
  theme.
- **The version** comes from `package.json`, which release-please bumps. A small
  Vite plugin writes it into the header copy in `index.html` (`%APP_VERSION%`),
  and `define` makes it `__APP_VERSION__` for `Layout`.
- **The base path.** GitHub Pages serves the site under `/album-tracker/`, so
  production builds use that as their base, and development uses `/`. It
  depends on the mode rather than the command, so `vite preview` uses it too. A
  copy in a repository with another name changes it, as
  [Run your own copy](README.md#run-your-own-copy) explains.

## Look and feel

- **The theme.** `Layout` gives antd's `ConfigProvider` the theme from
  `components/Layout/theme.ts`: antd's light or dark algorithm, with a few
  colours changed so small text meets WCAG AA's contrast of 4.5:1 in both.
- **Touch screens** (`pointer: coarse`) get 16 px text in text fields and
  selects, because iOS zooms in on a field with smaller text when it's focused.
  Selects keep their 22 px line, so they don't grow taller.
- **Light, dark or system** is picked from the theme button in the header.
  System, the default, follows the device as it changes. Light or dark is
  remembered, until System is picked again.
  The choice is saved as `album-tracker:theme`, which `index.html` reads too.
- **Dialogs** get 24 px of space below them, through the `modal` setting
  `Layout` gives `ConfigProvider`. antd 6 leaves none, so a dialog taller than
  the screen would end flush with its bottom edge.
- **The page behind a dialog stays still.** antd stops it scrolling by hiding
  the body's vertical overflow, which iOS Safari ignores when you drag the page.
  So while antd's lock is on, `pinPage.ts` in `Layout` cuts the page to the
  window's height and scrolls the body instead, keeping the same albums in
  view, then scrolls the page back when the last dialog closes. It doesn't fix
  the body in place, the usual way, because that turns the strips behind
  Safari 26's status bar and toolbar grey.
- **Styles** live with their component, written with antd-style's
  `createStyles` and the theme's tokens, so they follow the theme. The only
  global CSS is antd's reset, loaded in `main.tsx`. `CoverImage` builds its
  styles once with `createStaticStyles` instead, using antd's CSS variables,
  because `createStyles` does a little work for every copy of a component, which
  adds up in a grid of thousands of covers.
- **Accessibility.** Buttons with only an icon have a label, the album count and
  the sync status are announced as they change (`role="status"`), and
  confirmations that delete or disconnect start on **Cancel**.

## Tests

`npm test` runs them once, and `npm run test:watch` on every change. Vitest runs
them in jsdom, with Testing Library and user-event.

- **The rules are tested directly.** `src/albums`, `src/importExport`, `src/api`
  (with `fetch` replaced) and most of `src/sync` are plain functions, so their
  tests give them data and check what comes back.
- **The sync engine is tested with several devices.** Each `createDevice` in
  `sync/engine.test.ts` has its own in-memory storage, store and engine, all
  talking to `createFakeGitHub`. The fake keeps `albums.json` in memory and
  follows GitHub's rules: a save based on an old `sha` gets a 409, and creating
  a file that exists a 422. Tests can take it offline (`online`), make the next
  request fail (`failNextWith`), or run code when a save arrives
  (`beforeNextSave`), to have another device save at just the wrong moment.
  `commits` lists each commit's message and text.
- **The cover finder is tested with fake timers** and a stand-in for
  `findCover`, so its pace, its batches and its waits for a busy MusicBrainz
  take no time.
- **The interface is tested the way people use it.** Most of its tests render
  the whole `<App />` and click through it, including those for the menu, the
  selection bar, and the settings and sync dialogs, so they test the real
  wiring.
- **`src/test/setup.ts`** adds jest-dom's matchers, stands in for `matchMedia`
  and `ResizeObserver`, which jsdom lacks and antd uses, and after each test
  unmounts everything and clears `localStorage`.

Testing antd in jsdom has a few catches:

- Render with `{ wrapper: NoMotion }`. antd's animations never finish in jsdom,
  so closed dialogs would linger.
- antd gives every generated id the same value in tests, so find dialogs by
  their role and text, not by their accessible name.
- A button with an icon and text has the icon's name in its accessible name,
  like "plus Add album", so match it with a regular expression like
  `/add album/i`.
- Popovers, and dialogs opened over another dialog, stay transparent, part way
  through their animation, so check them with `toBeInTheDocument()`, not
  `toBeVisible()`.
- A dialog loaded with `lazy()` mounts already open, and plays an opening
  animation that jsdom only ends after about half a second, so wait for it with
  `waitFor(() => expect(dialog).toBeVisible())`.
- The add and edit form marks optional fields, so their labels read like "Year
  (optional)": match them with `/^Year/`.

jsdom has no layout, camera or service worker, so those are checked by hand in a
browser. Reading real music files is too: the tests replace music-metadata's
`parseBlob` with `vi.mock`, and give files a `webkitRelativePath`, which jsdom's
files lack. jsdom measures every row of a long collection as 0 tall, so
`AlbumView` uses its estimated heights there, and the tests can still tell that
only the first rows are built.

## Build, releases and deploys

- **The build.** `npm run build` runs `tsc`, which type-checks the app and its
  tests, then `vite build`, which writes the site to `dist/`.
- **CI.** `.github/workflows/ci.yml` has one job, `check`: it installs, then
  runs lint, the format check, the tests and the build, on every pull request
  and push to `main`. `main` is protected, so changes land through pull
  requests, and `check` has to pass.
- **Releases.** release-please reads the commit messages on `main`, which
  follow Conventional Commits, and keeps a release pull request open that bumps
  the version and updates `CHANGELOG.md`. Merging it tags a release. See
  [Releases](README.md#releases).
- **Deploys.** When release-please creates a release, its workflow calls
  `deploy.yml`. That runs `check` again, on exactly what's about to go live,
  builds, and publishes `dist/` to GitHub Pages. It can also be run by hand, on
  `main` to publish it again, or on a tag to go back to that version. A deploy
  in progress is never cancelled. See [Deploys](README.md#deploys).
- **Why deploy on release:** the live site is always a released version, with a
  changelog, and merging a pull request doesn't change what people use until
  it's released.

## Recipes

### Add a field to albums

A new field has to survive every path an album takes, including older versions
of the app:

1. `types.ts`: add it to `Album`, which adds it to `AlbumInput` too.
2. `albums/albumFiles.ts`: read and check it in `toAlbum`, or imports and sync
   drop it.
3. `hooks/useAlbums.ts`: compare it in `sameDetails`, or changing only that
   field won't save.
4. `sync/syncFile.ts`: add it to `ALBUM_KEYS`, or it won't sync, and bump
   `VERSION`, so older versions of the app stop syncing instead of dropping it.
5. `components/AlbumFormModal`: add a form field, and pass it on in
   `handleFinish`.
6. Show it, in `AlbumCard`, `AlbumRow` or `AlbumByline`.
7. `importExport/csv.ts`: add a column to `HEADER` and `createCsv`, its names
   to `COLUMNS`, and read it in `readCsv`. JSON exports include it already.
8. Test each of these.

### Add a setting

1. `types.ts`: add it to `Settings`.
2. `hooks/useSettings.ts`: read it in `readSettings`, checking the saved value,
   with a default.
3. `components/SettingsDialog`: add a control, unless it's changed elsewhere,
   like the view and sort order.
4. Use it from `settings` in `App.tsx`.

### Add a sort order, a filter or a grouping

- **A sort order:** add it to `AlbumSortOrder` in `types.ts`, a comparator to
  `SORT_COMPARATORS` in `albums/albumList.ts`, and an option to `AlbumFilters`.
  `isSortOrder` uses `SORT_COMPARATORS`, so a saved sort order is accepted from
  then on.
- **A filter:** add its state to `App.tsx`, an option and a check to
  `selectAlbums`, and a control to `AlbumFilters`.
- **A grouping:** add it to `AlbumGrouping` in `types.ts`, and to `GROUPINGS`,
  `sectionOf` and `runsBackwards` in `albums/albumList.ts`, then an option to
  `AlbumFilters`.

### Ask MusicBrainz for something new

Use `getFromMusicBrainz`, for its retries and offline check. Pass it the
component's `AbortSignal`, and catch `MusicBrainzError` to show an offline or
unavailable message. Covers come from `COVER_ART_URL`.

### Save something new on the device

Name the key `album-tracker:…`, check what's read back and fall back to a
default, and listen for `storage` events if open tabs should follow.

## Decisions and trade-offs

| Decision                                                          | Why                                                                                         | The cost                                                                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| No server: sync through each person's own GitHub repository       | Nothing to run or pay for, people own their data, and the history is a backup               | Setting up sync takes a GitHub account, a repository and a token                                         |
| `localStorage`, not IndexedDB                                     | Synchronous, so the first render has the albums, and `storage` events keep tabs in step     | About 5 MB, the whole list is saved on every change, and Safari can clear it                             |
| One store for the interface and sync                              | Each sees the other's changes, with nothing to wire up                                      | None to speak of                                                                                         |
| The latest change wins, for each album                            | Simple and predictable, and the file stays plain JSON                                       | If two devices change different fields of an album between syncs, only the later change stays            |
| Deletions remembered forever                                      | A device that's been offline can't bring deleted albums back                                | The list only grows, though each entry is tiny                                                           |
| The whole collection in one file                                  | One request to read it and one to save, and it's easy to read and edit on GitHub            | Devices saving at once conflict, which retrying handles                                                  |
| Tokens pasted in, not signing in with GitHub                      | Signing in needs a server                                                                   | More steps to set up, and a token saved on each device                                                   |
| Setup codes to copy, not QR codes                                 | The iPhone's Camera app can't copy text from a QR code                                      | Getting the code to the other device is up to you                                                        |
| Ant Design                                                        | Complete, accessible components, with themes                                                | A large bundle, which the app shell and the service worker make up for                                   |
| The browser's barcode reader, or ZXing loaded when needed         | The browser's is built in, and ZXing covers iPhones without slowing anyone else             | Two paths to test                                                                                        |
| Music folders read in the browser, from their tags                | Nothing is uploaded, and no server is needed                                                | Files with poor tags fall back to folder names, and some albums need fixing by hand afterwards           |
| Covers for music folders from their MusicBrainz ids, first        | They're exact, and need no search                                                           | Albums whose files have no ids wait for the cover finder                                                 |
| Missing covers only when the title and artist match               | A wrong cover is worse than none                                                            | Albums named differently from MusicBrainz get none, and need **Find covers** by hand                     |
| One MusicBrainz search a second, for up to ten albums             | MusicBrainz asks for it, and turns busier clients away                                      | A big library still takes a while: about a minute and a half for 400 albums                              |
| Apple Music's covers when MusicBrainz has none                    | Apple has artwork for a lot that MusicBrainz lacks, with no key, and allows CORS            | A search every 3 seconds, and terms written for apps that send people to Apple's store                   |
| Deploy on release, not on merge                                   | The site is always a released version                                                       | Merged changes wait for the next release                                                                 |
| New versions offered, not forced                                  | Reloading by itself could throw away a half-filled form                                     | The old version runs until you reload                                                                    |
| The Cover Art Archive's and Apple Music's covers loaded with CORS | The service worker sees real answers, so it keeps only covers, at their real size           | A cover site that stopped allowing CORS would need taking off the list in `CoverImage`                   |
| Only the rows near the screen, above 100 albums                   | 2,000 albums took more than 2 seconds to show, and any change drew every card again         | Find-in-page and screen readers only reach the albums near the screen, and two paths to test             |
| Discogs prices with each person's own token                       | Discogs needs a token for every request, and an app's own secret can't be kept in a browser | Prices on Discogs need an account and a token, which can reach the whole account                         |
| Discogs' count and lowest price for every version of an album     | A master release has them, in one request, where each version would need its own            | The cheapest copy may be on another format than the album's, so the button opens only the album's format |
| Prices kept for an hour                                           | Prices change, and Discogs asks that its data isn't shown more than six hours later         | Opening an album again after an hour asks again                                                          |

## Known limitations

- **An unreadable album list reads as empty.** If `album-tracker:albums` or
  `album-tracker:deleted` can't be parsed, the store reads it as an empty list,
  and the next change saves over it. With sync on, the next round brings the
  albums back from GitHub. Without it, only an export can.
- **Clocks decide.** Which change is later depends on each device's clock.
  `nextTimestamp` keeps a device's new changes after those it already has, but
  two devices whose clocks are far apart can still pick the wrong winner.
- **Two devices that add the same album** before syncing end up with two
  copies, as they have different ids.
- **Deletions are remembered forever,** so the list only grows.
- **Size.** Every change saves the whole list in `localStorage`, and the whole
  `albums.json` on GitHub. That's fine for a personal collection, but it isn't
  built for tens of thousands of albums.
- **Find-in-page and screen readers only reach the albums near the screen** in
  a collection of more than 100 albums shown, as the rest aren't built. The
  app's search still finds them all. A card that has the focus is lost if you
  scroll it far out of view.
- **Music on phones.** Phones' browsers can only pick folders from their file
  apps, so music that apps like Music or Spotify keep can't be imported. A
  computer can import it, and sync brings the albums to the phone.
- **Finding covers only runs while the app is open,** and browsers slow down
  timers in background tabs, so it slows down there too. If the app closes,
  **Find missing covers…** picks up where it stopped, looking up again the
  albums it couldn't find covers for.
- **A tab doesn't update by itself.** A new version is offered as soon as it's
  ready, but only takes over once you reload, or once every tab and window of
  the app has been closed.
- **The main bundle** is about 1 MB of JavaScript, about 320 kB compressed, and
  Vite warns that it's over 500 kB on every build.
- **Prices are a guide.** Discogs' count and lowest price are for every
  version of an album, on any format, before shipping. The iTunes Store's are
  from the store for the device's language and region, which may not be where
  you live.
- **Discogs doesn't document the currency of a master release's lowest
  price.** The app asks for it in the account's currency, as Discogs documents
  for releases, and shows it in that.
- **jsdom** can't test the layout, the camera, the service worker or reading
  real music files, so those are checked by hand.
