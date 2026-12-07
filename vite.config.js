import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      // Register the same custom worker during local development so push
      // settings can be exercised without navigator.serviceWorker.ready hanging.
      devOptions: { enabled: true, type: 'module' },
      srcDir: 'src',
      filename: 'sw.js',
      // The dev plugin directly registers /dev-sw.js?dev-sw as the configured
      // module type; it avoids the stale generated registerSW.js script path.
      // Production still emits one registration for the built /sw.js.
      injectRegister: 'inline',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'favicon-32.png', 'favicon.ico', 'apple-touch-icon.png'],
      manifest: {
        name: 'My Santa',
        short_name: 'My Santa',
        description: 'A little mystery. A lot of Christmas magic.',
        theme_color: '#c9232d',
        background_color: '#f7f0e2',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
})

