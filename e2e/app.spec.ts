import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { appendFile, cp, readFile } from 'node:fs/promises';
import { preview } from 'vite';

/** 手機版的次要頁面收在「更多」裡。 */
const goTo = async (page: Page, name: string) => {
  const nav = page.getByRole('navigation');
  const target = nav.getByRole('button', { name, exact: true });
  await expect(nav).toBeVisible();
  if (!(await target.isVisible())) await nav.getByRole('button', { name: '更多' }).click();
  await target.click();
};
const demo = async (page: Page, ...buttons: string[]) => {
  await goTo(page, '測試');
  for (const name of buttons) await page.getByRole('button', { name, exact: true }).click();
};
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
  await expect(page.getByText('30 / 100')).toBeVisible();

  await goTo(page, '測試');
  const addNew = page.getByRole('button', { name: '入庫一種新物品' });
  for (let i = 0; i < 20; i += 1) await addNew.click();
  await addNew.click();
  await expect(page.getByText('倉庫沒有空格可存放新種類')).toBeVisible();

  await goTo(page, '倉庫');
  await expect(page.getByText('20 / 20')).toBeVisible();
  await page.getByRole('button', { name: '擴建倉庫' }).click();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('gold')).toHaveText('1,000 金幣');
  await page.getByRole('button', { name: '擴建倉庫' }).click();
  await page.getByRole('button', { name: '支付並擴建' }).click();
  await expect(page.getByTestId('gold')).toHaveText('500 金幣');
  await expect(page.getByText('20 / 21')).toBeVisible();

  await saved(page);
  await page.reload();
  await expect(page.getByText('50 / 100')).toBeVisible();
  await expect(page.getByRole('heading', { name: '公會 Lv.1' })).toBeVisible();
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
  for (const name of ['總覽', '冒險者', '戰鬥', '商業', '倉庫', '商店', '酒館', '擴建', '圖鑑', '設定', '測試']) {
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
  await expect(page.getByText('30 / 100')).toBeVisible();
  await expect(page.getByText('測試資料版')).toHaveCount(0);
  await expect(page.getByRole('navigation').getByText('測試')).toHaveCount(0);
  await goTo(page, '戰鬥');
  await expect(page.getByText('尚無正式地牢資料')).toBeVisible();
  await goTo(page, '商業');
  await expect(page.getByText('尚無正式商業行動資料')).toBeVisible();
  await goTo(page, '倉庫');
  await expect(page.getByText('擴建 1 格需 500 金幣')).toBeVisible();
  await goTo(page, '擴建');
  await expect(page.getByTestId('upgrades').getByText('成本尚未議定')).toHaveCount(8);
  await goTo(page, '酒館');
  await expect(page.getByRole('button', { name: '刷新名單' })).toBeDisabled();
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

test('升階：經驗不足停用，確認後扣除一次並更新', async ({ page }) => {
  await page.goto('/');
  await goTo(page, '冒險者');
  await page.getByText('格芮絲').click();
  await expect(page.getByRole('button', { name: '升階' })).toBeDisabled();
  await demo(page, '經驗 +100,000');
  await goTo(page, '冒險者');
  await page.getByText('格芮絲').click();
  await page.getByRole('button', { name: '升階' }).click();
  await expect(page.getByText('力量 2 → 3')).toBeVisible();
  await expect(page.getByText('每輪薪資 10 → 18')).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText('100,000 / 1,000,000')).toBeVisible();
  await page.getByRole('button', { name: '升階' }).click();
  await page.getByRole('button', { name: '確認升階' }).click();
  await expect(page.getByText('0 / 1,000,000', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '升階' })).toBeDisabled();
});

test('擴建與駐派：取得資格、付費、1 小時後技能生效', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') });
  await page.goto('/');
  await goTo(page, '商店');
  await expect(page.getByText('完成「商店駐派」擴建後開放')).toBeVisible();
  await demo(page, '通關測試特殊地牢乙');
  await goTo(page, '擴建');
  await page.getByRole('button', { name: '擴建商店駐派' }).click();
  await page.getByRole('button', { name: '支付並擴建' }).click();
  await expect(page.getByTestId('gold')).toHaveText('800 金幣');

  await goTo(page, '商店');
  await page.getByRole('button', { name: '「飛毛腿」萊利' }).click();
  await page.getByRole('button', { name: '確認駐派' }).click();
  await expect(page.getByText('準備中，剩餘')).toBeVisible();
  const ore = page.getByTestId('shop-items').getByRole('listitem').filter({ hasText: '鐵礦' });
  await expect(ore.locator('summary .gold')).toHaveText('10');
  await page.clock.fastForward(3_601_000);
  await expect(page.getByText('技能生效中')).toBeVisible();
  await expect(ore.locator('summary .gold')).toHaveText('9');
});

test('商店買入與賣出', async ({ page }) => {
  await page.goto('/');
  await goTo(page, '商店');
  await page.getByText('鐵礦').click();
  await page.getByLabel('鐵礦數量').fill('1000');
  await expect(page.getByText('尚差 9,000 金幣')).toBeVisible();
  await expect(page.getByRole('button', { name: '購買', exact: true }).last()).toBeDisabled();
  await page.getByLabel('鐵礦數量').fill('10');
  await page.getByRole('button', { name: '購買', exact: true }).last().click();
  await page.getByRole('button', { name: '確認購買' }).click();
  await expect(page.getByTestId('gold')).toHaveText('900 金幣');
  await page.getByRole('button', { name: '出售', exact: true }).click();
  await page.getByText('鐵礦', { exact: false }).first().click();
  await page.getByRole('button', { name: '全部' }).click();
  await page.getByRole('button', { name: '出售', exact: true }).last().click();
  await page.getByRole('button', { name: '確認出售' }).click();
  await expect(page.getByTestId('gold')).toHaveText('920 金幣');
  await expect(page.getByText('沒有可出售的物品')).toBeVisible();
});

test('酒館：招募後留空，重新載入不變，付費刷新後補上', async ({ page }) => {
  await page.goto('/');
  await goTo(page, '酒館');
  const offers = page.getByTestId('tavern-offers');
  await expect(offers.locator('details')).toHaveCount(3);
  await offers.locator('summary').first().click();
  await offers.getByRole('button', { name: '招募' }).click();
  await page.getByRole('button', { name: '確認招募' }).click();
  await expect(offers.getByText('空位')).toHaveCount(1);
  await saved(page);
  await page.reload();
  await goTo(page, '酒館');
  await expect(offers.getByText('空位')).toHaveCount(1);
  await page.getByRole('button', { name: '刷新名單' }).click();
  await page.getByRole('button', { name: '支付並刷新' }).click();
  await expect(offers.locator('details')).toHaveCount(3);
});

test('商業：下一週期換人，滿倉時可確認捨棄產出', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') });
  await page.goto('/');
  await goTo(page, '商業');
  await page.getByLabel('行動').selectOption('iron_mining');
  await page.getByRole('button', { name: /艾伯特/ }).click();
  await page.getByRole('button', { name: '開始', exact: true }).click();
  await page.getByRole('button', { name: '調整配置' }).click();
  await page.getByRole('button', { name: /艾伯特/ }).click();
  await page.getByRole('button', { name: /格芮絲/ }).click();
  await page.getByRole('button', { name: '套用' }).click();
  await expect(page.getByText('格芮絲；神器 無')).toBeVisible();
  await expect(page.getByText('艾伯特．暗爐（N）')).toBeVisible();

  // 先填滿 20 格，再用火把取代鐵礦，使產出成為放不下的新種類。
  // 火把是第 21 種，不在前 20 種之內。
  await goTo(page, '測試');
  for (let i = 0; i < 20; i += 1) await page.getByRole('button', { name: '入庫一種新物品' }).click();
  await page.getByLabel('數量').fill('1');
  await page.getByRole('button', { name: '扣除' }).click();
  await page.getByLabel('物品').selectOption('torch');
  await page.getByRole('button', { name: '入庫', exact: true }).click();
  await page.clock.runFor(14_000);

  await goTo(page, '商業');
  await expect(page.getByText('倉庫沒有空格，待入庫：鐵礦 ×2')).toBeVisible();
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await expect(page.getByText('將捨棄待入庫的產出：鐵礦 ×2')).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText('待入庫：鐵礦 ×2')).toBeVisible();
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await page.getByRole('button', { name: '捨棄並停止' }).click();
  await expect(page.getByText('閒置')).toBeVisible();
});

const dispatchParty = async (page: Page, dungeon: string) => {
  await goTo(page, '戰鬥');
  await page.getByLabel('地牢').selectOption(dungeon);
  for (const name of [/格芮絲/, /艾伯特/, /萊利/]) await page.getByRole('button', { name }).click();
};

test('戰鬥：派遣前資訊、循環、離線結算、本輪後停止、撤退', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') });
  await page.goto('/');
  await demo(page, '金幣 +1,000');
  await goTo(page, '戰鬥');
  await expect(page.getByTestId('combat-ready')).toHaveText('請選擇地牢');
  await expect(page.getByRole('button', { name: '派遣', exact: true })).toBeDisabled();
  await dispatchParty(page, 'demo_dungeon');
  await expect(page.getByText('測試綠史萊姆 → 測試藍史萊姆 → 測試狼')).toBeVisible();
  await expect(page.getByTestId('combat-ready')).toContainText('每輪薪資 32 金幣');
  await page.getByText('魔物數值').click();
  await page.getByText('隊伍數值').click();
  // 展開所有資訊後，內容仍不可超出面板。
  const panel = (await page.locator('main .panel').first().boundingBox())!;
  for (const inner of await page.locator('main .panel :is(select, button, input, .table-wrap):visible').all()) {
    const box = (await inner.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
  }
  await page.getByLabel('消耗品 1').selectOption('healing_potion');
  await expect(page.getByLabel(/生命門檻/)).toHaveValue('50');
  await page.getByRole('button', { name: '派遣', exact: true }).click();
  await expect(page.getByTestId('gold')).toHaveText('1,968 金幣');
  await expect(page.getByTestId('combat-round')).toHaveText('第 1 輪');
  await expect(page.getByRole('progressbar', { name: '測試綠史萊姆生命' })).toBeVisible();
  await saved(page);

  await page.clock.setSystemTime(new Date('2027-01-01T02:00:00Z'));
  await page.reload();
  await expect(page.getByRole('heading', { name: '離線結算' })).toBeVisible();
  await expect(page.getByText(/戰鬥 \d+ 輪，通關 \d+/)).toBeVisible();
  await page.getByRole('button', { name: '關閉' }).click();

  await goTo(page, '戰鬥');
  await page.getByRole('button', { name: '本輪完成後停止' }).click();
  await page.clock.fastForward(180_000);
  await expect(page.getByTestId('last-stop')).toContainText('依設定停止');
  await expect(page.getByRole('button', { name: /格芮絲/ })).toHaveAttribute('aria-pressed', 'true'); // 保留上次配置

  await page.getByRole('button', { name: '派遣', exact: true }).click();
  await page.getByRole('button', { name: '撤退', exact: true }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(page.getByTestId('combat-round')).toBeVisible();
  await page.getByRole('button', { name: '撤退', exact: true }).click();
  await page.getByRole('button', { name: '確認撤退' }).click();
  await expect(page.getByTestId('last-stop')).toContainText('已撤退');
  await expect(page.getByTestId('combat-totals')).toContainText('撤退 1');
  await page.getByText('最近一輪').click();
  await expect(page.locator('.battle-log')).toContainText('測試綠史萊姆出現');
});

test('戰鬥：超時失敗停止循環；時間倒退不影響戰鬥', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') });
  await page.goto('/');
  await dispatchParty(page, 'demo_special_dungeon_b');
  await page.getByRole('button', { name: '派遣', exact: true }).click();
  await page.clock.runFor(3000);
  await saved(page);
  await page.clock.setSystemTime(new Date('2026-12-31T00:00:00Z'));
  await page.clock.runFor(2000);
  await expect(page.getByText('裝置時間倒退了')).toBeVisible();
  await page.getByRole('button', { name: '知道了' }).click();
  await expect(page.getByTestId('combat-round')).toBeVisible();
  await page.clock.fastForward(16_000);
  await expect(page.getByTestId('last-stop')).toContainText('超過時間上限');
});

test('滿倉時戰利品進入暫存，可入庫或捨棄', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') });
  await page.goto('/');
  await goTo(page, '測試');
  for (let i = 0; i < 20; i += 1) await page.getByRole('button', { name: '入庫一種新物品' }).click();
  await page.getByLabel('物品').selectOption('healing_potion');
  await page.getByLabel('數量').fill('1');
  await page.getByRole('button', { name: '扣除' }).click();
  await page.getByLabel('物品').selectOption('torch');
  await page.getByRole('button', { name: '入庫', exact: true }).click();
  await dispatchParty(page, 'demo_dungeon');
  await page.getByLabel(/通關輪數/).fill('1');
  await page.getByRole('button', { name: '派遣', exact: true }).click();
  await page.clock.fastForward(180_000);
  await expect(page.getByTestId('last-stop')).toContainText('已完成指定輪數');
  const buffer = page.getByTestId('loot-buffer');
  await expect(buffer).toContainText('治療藥水 ×5');
  await page.getByRole('button', { name: '入庫治療藥水' }).click();
  await expect(page.getByText('倉庫沒有空格可存放新種類')).toBeVisible();
  await page.getByRole('button', { name: '捨棄治療藥水' }).click();
  await page.getByRole('button', { name: '確認捨棄' }).click();
  await expect(buffer.getByText('治療藥水')).toHaveCount(0);
});
