import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  // Native builds unpack third-party example sites below artifacts/.
  // Only discover dependencies from the Spectrum application.
  optimizeDeps: { entries: ["index.html"] },
  worker: { format: "es" },
  plugins: [
    react(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src/pwa",
      filename: "sw.js",
      registerType: "prompt",
      injectRegister: false,
      includeManifestIcons: false,
      manifest: {
        id: "/",
        name: "Spectrum — RTL-SDR Analyzer",
        short_name: "Spectrum",
        description:
          "A local spectrum analyzer and radio decoder for RTL-SDR. Receive, decode, and record IQ offline.",
        lang: "en",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#101419",
        theme_color: "#101419",
        categories: ["utilities", "productivity"],
        icons: [
          {
            src: "/icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      injectManifest: {
        globPatterns: [
          "**/*.{js,css,html,wasm,woff,woff2,png,svg,json,webmanifest,txt,md,c,sh,gz}",
        ],
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
        rollupFormat: "iife",
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    watch: { ignored: ["**/artifacts/**", "**/wasm/target/**"] },
    host: "127.0.0.1",
    port: 5176,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8081",
        changeOrigin: false,
        ws: true,
      },
    },
    strictPort: true,
    headers: {
      "Permissions-Policy": "usb=(self)",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 5177,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8081",
        changeOrigin: false,
        ws: true,
      },
    },
    strictPort: true,
    headers: {
      "Permissions-Policy": "usb=(self)",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
});
