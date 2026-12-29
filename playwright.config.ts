import { defineConfig, devices } from '@playwright/test';

// 測試對象是建置後的產物（含 Service Worker），請用 npm run test:e2e 先建置再執行。
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', locale: 'zh-TW' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // 以 Chromium 模擬手機直向尺寸與觸控；不等同 iOS Safari 實機驗證。
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    { command: 'npx vite preview --port 4173 --strictPort --bypass-lock', port: 4173, reuseExistingServer: false },
    { command: 'npx vite preview --port 4174 --strictPort --outDir dist-formal --bypass-lock', port: 4174, reuseExistingServer: false },
  ],
});
