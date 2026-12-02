/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

import pkg from "./package.json" with { type: "json" };

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      // Fills in the version shown by the header copy in index.html.
      name: "app-version",
      transformIndexHtml: (html) =>
        html.replaceAll("%APP_VERSION%", pkg.version),
    },
    // Makes the built app installable and usable offline. Off in dev.
    VitePWA({
      // A new version waits until it's told to take over, which UpdatePrompt
      // offers, and the app registers the service worker itself.
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        name: "Album Tracker",
        short_name: "Albums",
        description: "Keep track of the albums you own and the ones you want.",
        theme_color: "#1677ff",
        background_color: "#1677ff",
        display: "standalone",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico}"],
        // Only link previews use the share image, so it isn't cached offline.
        globIgnores: ["**/og-image.png"],
        runtimeCaching: [
          {
            // Covers are cached as they're shown, so they stay visible
            // offline. CoverImage fetches the Cover Art Archive's and Apple
            // Music's with CORS, so only real covers are kept, at their real
            // size, and there's room for a big collection's. The cover
            // picker's thumbnails, from either, are left out: they're only
            // shown while choosing.
            urlPattern: ({ request, sameOrigin, url }) =>
              request.destination === "image" &&
              !sameOrigin &&
              request.mode === "cors" &&
              !/\/(front-250|250x250bb\.\w+)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "covers",
              expiration: { maxEntries: 5000, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Covers from other sites come without CORS, so the worker can't
            // see whether one loaded, and keeps the answer as it is. Browsers
            // count each as several megabytes of storage, whatever its size,
            // so fewer are kept. A separate cache, as a copy kept this way
            // can't answer a request made with CORS.
            urlPattern: ({ request, sameOrigin }) =>
              request.destination === "image" &&
              !sameOrigin &&
              request.mode !== "cors",
            handler: "CacheFirst",
            options: {
              cacheName: "other-covers",
              expiration: { maxEntries: 300, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  // GitHub Pages serves this project site under /album-tracker/. Keyed on mode,
  // not command, so `vite preview` (command: "serve") also uses the prefix.
  base: mode === "production" ? "/album-tracker/" : "/",
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
}));
