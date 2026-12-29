import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 部署於子路徑時以環境變數指定，例如 BASE_PATH=/Adventurer-Guild-Idle/
  base: process.env.BASE_PATH ?? '/',
  plugins: [
    react(),
    VitePWA({
      // prompt：新版就緒時由玩家決定何時套用，套用前會先存檔。
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: '冒險者公會 Idle',
        short_name: '冒險者公會',
        description: '單機放置型冒險者公會經營遊戲（開發原型）',
        lang: 'zh-Hant-TW',
        display: 'standalone',
        theme_color: '#17211f',
        background_color: '#17211f',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'], cleanupOutdatedCaches: true },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
