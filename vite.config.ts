/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'

// Relative base so the build works on any static host (also under a sub-path).
export default defineConfig({
  base: './',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'Command Zone – Commander Deckbuilder & Arena',
        short_name: 'Command Zone',
        description: 'Commander-Decks bauen, Commander entdecken und gegen KI-Gegner spielen.',
        theme_color: '#0b0d12',
        background_color: '#0b0d12',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        lang: 'de',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
        // Firebase Auth's popup/redirect handler lives under /__/ – never answer it with the app shell.
        navigateFallbackDenylist: [/^\/__\//],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            // Only <img> loads (no-cors). CORS fetches (print/image export) must never get an opaque cached copy.
            urlPattern: ({ url, request }) => url.hostname === 'cards.scryfall.io' && request.mode !== 'cors',
            handler: 'CacheFirst',
            options: { cacheName: 'card-images', expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 60 * 24 * 60 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            // only plain <img> requests: canvas renders fetch with CORS and must never get an opaque cached copy
            urlPattern: ({ url, request }) => url.hostname === 'svgs.scryfall.io' && request.mode !== 'cors',
            handler: 'CacheFirst',
            options: { cacheName: 'symbols', expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 60 * 24 * 90 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            // self-hosted product photos of the sets (not precached – loaded when a set tile is shown)
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/set-products/'),
            handler: 'CacheFirst',
            options: { cacheName: 'set-products', expiration: { maxEntries: 2500, maxAgeSeconds: 60 * 60 * 24 * 180 }, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: /^https:\/\/api\.scryfall\.com\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'scryfall-api', expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 3 } },
          },
          {
            urlPattern: /^https:\/\/json\.edhrec\.com\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'edhrec', expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 7 } },
          },
          {
            urlPattern: /^https:\/\/raw\.githubusercontent\.com\/Card-Forge\//,
            handler: 'CacheFirst',
            options: { cacheName: 'forge-scripts', expiration: { maxEntries: 6000, maxAgeSeconds: 60 * 60 * 24 * 30 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'worker/**/*.test.ts'],
  },
})
