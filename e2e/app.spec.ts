import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { appendFile, cp, readFile } from 'node:fs/promises';
import { preview } from 'vite';

const goTo = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
const saved = (page: Page) => expect(page.getByTestId('save-status')).toHaveAttribute('data-kind', 'saved');
const swReady = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('核心流程：入庫、滿倉、擴建、圖鑑，重新載入後保留', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('30 / 50')).toBeVisible();

  await goTo(page, '測試');
  const addNew = page.getByRole('button', { name: '入庫一種新物品' });
  for (let i = 0; i < 20; i += 1) await addNew.click();
  await addNew.click();
  await expect(page.getByText('倉庫沒有空格可存放新種類')).toBeVisible();

  await goTo(page, '倉庫');
  await expect(page.getByText('20 / 20')).toBeVisible();
  await page.getByRole('button', { name: '擴建', exact: true }).click();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('gold')).toHaveText('1,000 金幣');
  await page.getByRole('button', { name: '擴建', exact: true }).click();
  await page.getByRole('button', { name: '支付並擴建' }).click();
  await expect(page.getByTestId('gold')).toHaveText('900 金幣');
  await expect(page.getByText('20 / 21')).toBeVisible();

  await saved(page);
  await page.reload();
  await expect(page.getByText('50 / 120')).toBeVisible();
  await expect(page.getByRole('heading', { name: '公會 Lv.2' })).toBeVisible();
  await goTo(page, '圖鑑');
  await expect(page.getByText('20 / 24')).toBeVisible();
  await expect(page.getByTestId('collection-list').getByText('未收集')).toHaveCount(4);
});

test('N 階段冒險者可預覽 N／E／L，未升階者標示未生效', async ({ page }) => {
  await page.goto('/');
  await goTo(page, '冒險者');
  await page.getByText('艾伯特．暗爐').click();
  const table = page.locator('details[open] table');
  await expect(table.getByText('目前')).toHaveCount(1);
  await expect(table.getByText('未升階')).toHaveCount(2);
});

test('各頁面沒有水平溢出，且主要按鈕達 44px', async ({ page }) => {
  await page.goto('/');
  for (const name of ['總覽', '冒險者', '商業', '倉庫', '圖鑑', '設定', '測試']) {
    await goTo(page, name);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${name}水平溢出`).toBeLessThanOrEqual(0);
    for (const button of await page.locator('main button:visible').all()) {
      expect((await button.boundingBox())!.height, `${name}按鈕高度`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('斷網後可重新開啟並繼續存檔', async ({ page, context }) => {
  await page.goto('/');
  await swReady(page);
  await goTo(page, '測試');
  await page.getByRole('button', { name: '金幣 +1,000' }).click();
  await saved(page);
  await page.close();
  await context.setOffline(true);

  const offline = await context.newPage();
  await offline.goto('/');
  await expect(offline.getByTestId('gold')).toHaveText('2,000 金幣');
  await goTo(offline, '測試');
  await offline.getByRole('button', { name: '金幣 +1,000' }).click();
  await saved(offline);
  await offline.reload();
  await expect(offline.getByTestId('gold')).toHaveText('3,000 金幣');
});

test('同時只有一個分頁可進行遊戲，關閉後自動接手最新進度', async ({ page, context }) => {
  await page.goto('/');
  await goTo(page, '測試');
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByText('遊戲已在另一個分頁開啟')).toBeVisible();
  await page.getByRole('button', { name: '金幣 +1,000' }).click();
  await saved(page);
  await page.close();
  await expect(second.getByTestId('gold')).toHaveText('2,000 金幣');
});

test('存檔匯出、重置、匯入可往返；無效檔案不影響進度', async ({ page }) => {
  await page.goto('/');
  await goTo(page, '測試');
  await page.getByRole('button', { name: '金幣 +1,000' }).click();
  await goTo(page, '設定');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '匯出存檔' }).click()]);
  const buffer = await readFile(await download.path());

  await page.getByRole('button', { name: '重置遊戲' }).click();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('gold')).toHaveText('2,000 金幣');
  await page.getByRole('button', { name: '重置遊戲' }).click();
  await page.getByRole('button', { name: '確認重置' }).click();
  await expect(page.getByTestId('gold')).toHaveText('1,000 金幣');

  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.getByText('這不是本遊戲的存檔')).toBeVisible();
  await input.setInputFiles({ name: 'save.json', mimeType: 'application/json', buffer });
  await page.getByRole('button', { name: '匯入', exact: true }).click();
  await expect(page.getByTestId('gold')).toHaveText('2,000 金幣');
});

test('正式資料建置不含測試內容', async ({ page }) => {
  await page.goto('http://localhost:4174/');
  await expect(page.getByText('等級門檻尚未定案')).toBeVisible();
  await expect(page.getByText('測試資料版')).toHaveCount(0);
  await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(6);
  await goTo(page, '商業');
  await expect(page.getByText('尚無正式商業行動資料')).toBeVisible();
  await goTo(page, '倉庫');
  await expect(page.getByText('擴建費用尚未定案')).toBeVisible();
  await expect(page.getByRole('button', { name: '擴建', exact: true })).toBeDisabled();
});

test('Service Worker 更新由玩家確認，更新後進度保留', async ({ page }, info) => {
  const outDir = info.outputPath('site');
  await cp('dist', outDir, { recursive: true });
  const server = await preview({ configFile: false, build: { outDir }, preview: { port: 4180 + info.parallelIndex, strictPort: true } });
  try {
    await page.goto(server.resolvedUrls!.local[0]!);
    await swReady(page);
    await goTo(page, '測試');
    await page.getByRole('button', { name: '金幣 +1,000' }).click();
    await saved(page);
    await appendFile(`${outDir}/sw.js`, '\n// 新版本\n');
    await page.reload();
    const update = page.getByRole('button', { name: '立即更新' });
    await expect(update).toBeVisible();
    await Promise.all([page.waitForEvent('load'), update.click()]);
    await expect(page.getByTestId('gold')).toHaveText('2,000 金幣');
    await expect(update).toHaveCount(0);
  } finally {
    await server.close();
  }
});

test('商業行動：派遣、線上產出、離線結算、停止', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') });
  await page.goto('/');
  await goTo(page, '商業');
  await page.getByLabel('行動').selectOption('iron_mining');
  await page.getByRole('button', { name: /艾伯特/ }).click();
  await expect(page.getByText('週期 13.3 秒')).toBeVisible();
  await page.getByRole('button', { name: '開始', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: '鐵礦開採' })).toBeVisible();
  await expect(page.getByText('完成公會擴建後開放。')).toHaveCount(2);

  await page.clock.runFor(14_000);
  await goTo(page, '倉庫');
  await expect(page.getByTestId('warehouse-items')).toContainText('×2');
  await saved(page);

  await page.clock.setSystemTime(new Date('2027-01-01T01:00:00Z'));
  await page.reload();
  await expect(page.getByRole('heading', { name: '離線結算' })).toBeVisible();
  await expect(page.getByText('鐵礦開採：完成')).toBeVisible();
  await page.getByRole('button', { name: '關閉' }).click();
  await goTo(page, '倉庫');
  await expect(page.getByTestId('warehouse-items')).toContainText('×540'); // floor(3600 秒 / 13.333 秒) × 2

  await goTo(page, '商業');
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await page.getByRole('button', { name: '停止行動' }).click();
  await expect(page.getByLabel('行動')).toBeVisible();
});

test('加工缺料時顯示原因，補足後自動開始', async ({ page }) => {
  await page.goto('/');
  await goTo(page, '測試');
  await page.getByLabel('數量').fill('1');
  await page.getByRole('button', { name: '入庫', exact: true }).click();
  await goTo(page, '商業');
  await page.getByLabel('行動').selectOption('iron_smelting');
  await page.getByRole('button', { name: /萊利/ }).click();
  await page.getByRole('button', { name: '開始', exact: true }).click();
  await expect(page.getByText('材料不足，尚缺：鐵礦 ×2')).toBeVisible();
  await goTo(page, '測試');
  await page.getByLabel('數量').fill('2');
  await page.getByRole('button', { name: '入庫', exact: true }).click();
  await goTo(page, '商業');
  await expect(page.getByRole('progressbar', { name: '鐵錠冶煉' })).toBeVisible();
});
