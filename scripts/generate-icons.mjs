// 由 public/icons/icon.svg 產生 PWA 所需的 PNG 圖示。圖案已留在 maskable 安全區內，可共用同一張。
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const svg = await readFile(`${dir}icon.svg`, 'utf8');
const browser = await chromium.launch();
await Promise.all(
  [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]].map(async ([name, size]) => {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`);
    await page.screenshot({ path: `${dir}${name}.png` });
  }),
);
await browser.close();
