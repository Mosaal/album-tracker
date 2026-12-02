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
            // Covers come from other sites, so they're cached as they're
            // shown and stay visible offline. The cover picker's thumbnails
            // are left out: searching needs a connection anyway, and the
            // worker can't see the status of another site's image, so a
            // thumbnail that failed during an outage would stay broken.
            urlPattern: ({ request, sameOrigin, url }) =>
              request.destination === "image" &&
              !sameOrigin &&
              !(
                url.hostname === "coverartarchive.org" &&
                url.pathname.endsWith("/front-250")
              ),
            handler: "CacheFirst",
            options: {
              cacheName: "album-covers",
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
