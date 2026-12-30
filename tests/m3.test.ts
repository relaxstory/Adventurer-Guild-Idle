import { describe, expect, it } from 'vitest';
import { buyPriceAt, sellPriceAt, shopPrices } from '../src/domain/shop';
import { recruitCandidates, tavernCapacity, tavernRefreshCost } from '../src/domain/tavern';
import { STAGES, ok } from '../src/domain/types';
import type { ContentPack, GameState } from '../src/domain/types';
import { upgradeEffects } from '../src/domain/upgrades';
import { validateState } from '../src/persistence/validateState';
import { advanceTo } from '../src/simulation/advance';
import { runCommand, transact } from '../src/state/commands';
import type { Command } from '../src/state/commands';
import { createNewGame } from '../src/state/newGame';
import { SEED, T0, apply, demoContent, formalContent, newDemo, withConfig } from './helpers';

const HOUR = 3_600_000;
const run = (state: GameState, command: Command, content: ContentPack = demoContent) =>
  transact(state, content, (tx) => runCommand(tx, command));
const must = (state: GameState, command: Command, content: ContentPack = demoContent): GameState => {
  const next = apply(state, (tx) => runCommand(tx, command), content).state;
  expect(validateState(next)).toEqual([]);
  return next;
};
const advance = (state: GameState, to: number): GameState =>
  apply(state, (tx) => {
    advanceTo(tx, to);
    return ok(undefined);
  }).state;
const give = (state: GameState, itemId: string, count: number) => must(state, { type: 'demo/depositItem', itemId, count });
const rich = (patch: Partial<GameState> = {}): GameState => ({ ...newDemo(), gold: 1_000_000, ...patch });
/** 透過實際取得圖鑑來提升等級，使存檔仍符合 GP 不變量。 */
const level6 = (): GameState => must(rich(), { type: 'demo/clearDungeon', dungeonId: 'demo_special_dungeon_b' });

describe('升階（§4.2）', () => {
  const promote = (to: 'E' | 'L', adventurerId = 'grace'): Command => ({ type: 'adventurer/promote', adventurerId, to });

  it('經驗不足不可執行；足夠時一次扣除並登錄 GP', () => {
    expect(run({ ...newDemo(), expPool: 99_999 }, promote('E'))).toMatchObject({ error: 'insufficient_exp' });
    let state = must({ ...newDemo(), expPool: 1_000_000 }, promote('E'));
    expect(state).toMatchObject({ expPool: 900_000, guildGp: 60, adventurers: { grace: { stage: 'E' } } });
    state = must(state, promote('L'));
    expect(state).toMatchObject({ expPool: 0, guildGp: 120, adventurers: { grace: { stage: 'L' } } });
    expect(run({ ...state, expPool: 1_000_000 }, promote('L'))).toMatchObject({ error: 'max_stage' });
  });

  it('重複送出同一請求不會連升或重複扣款，也不可跳階', () => {
    const state = must({ ...newDemo(), expPool: 1_000_000 }, promote('E'));
    expect(run(state, promote('E'))).toMatchObject({ error: 'stale_request' });
    expect(run({ ...newDemo(), expPool: 1_000_000 }, promote('L'))).toMatchObject({ error: 'stale_request' });
    expect(run(state, promote('E', 'ghost'))).toMatchObject({ error: 'unknown_id' });
  });

  it('商業進行中升階：圖鑑立即更新，本週期不變，下一週期採新能力', () => {
    let state: GameState = { ...newDemo(), expPool: 100_000 };
    state = must(state, { type: 'commercial/start', slot: 0, actionId: 'iron_mining', adventurerIds: ['albert_darkforge'], artifactIds: [] });
    const before = state.commercial[0]!.phase;
    state = must(state, promote('E', 'albert_darkforge'));
    expect(state.commercial[0]!.phase).toEqual(before);
    expect(state.guildGp).toBe(60);
    expect(advance(state, T0 + 13_333).commercial[0]!.phase).toMatchObject({ statTotal: 7 });
  });
});

describe('公會擴建（G-4）', () => {
  const buy = (track: 'commercialCrew' | 'commercialSlots' | 'tavernDiscount' | 'expPool', targetTier = 1): Command => ({
    type: 'guild/upgrade',
    track,
    targetTier,
  });

  it('需達公會等級、支付金幣與材料，立即完成且不消耗 GP', () => {
    expect(run(rich(), buy('commercialCrew'))).toMatchObject({ error: 'guild_level_too_low' });
    let state = must(level6(), buy('commercialCrew'));
    expect(state).toMatchObject({ gold: 999_800, guildGp: 1530, upgrades: { commercialCrew: 1 } });
    expect(run(state, buy('commercialCrew', 2))).toMatchObject({ error: 'insufficient_items' });
    state = must(give(state, 'iron_ingot', 7), buy('commercialCrew', 2));
    expect(state).toMatchObject({ gold: 999_400, warehouse: { iron_ingot: 2 }, upgrades: { commercialCrew: 2 } });
    expect(run(state, buy('commercialCrew', 3))).toMatchObject({ error: 'max_tier' });
  });

  it('重複送出不會多買一階；金幣不足不成交', () => {
    const state = must(level6(), buy('expPool'));
    expect(run(state, buy('expPool'))).toMatchObject({ error: 'stale_request' });
    expect(run({ ...level6(), gold: 199 }, buy('expPool'))).toMatchObject({ error: 'insufficient_gold' });
  });

  it('Lv.6 仍不可購買 Lv.7 的減免', () => {
    const state = give(level6(), 'iron_ingot', 100);
    const twice = must(must(state, buy('tavernDiscount')), buy('tavernDiscount', 2));
    expect(run(twice, buy('tavernDiscount', 3))).toMatchObject({ error: 'guild_level_too_low' });
  });

  it('正式資料成本未議定，達等級仍不可購買', () => {
    const state = { ...createNewGame(formalContent, T0, SEED), guildLevel: 7 };
    for (const track of formalContent.guildUpgrades.keys()) {
      expect(run(state, { type: 'guild/upgrade', track, targetTier: 1 }, formalContent)).toMatchObject({ error: 'not_configured' });
    }
  });

  it('各擴建效果數值與議定表一致', () => {
    const effects = [...formalContent.guildUpgrades.keys()].map((t) => [t, upgradeEffects(formalContent.config, t)]);
    expect(Object.fromEntries(effects)).toEqual({
      combatParty: [3, 4, 5, 6],
      commercialSlots: [1, 2, 3],
      commercialCrew: [1, 2, 3],
      tavernOffers: [3, 4, 5],
      tavernDiscount: [0, 20, 40, 60],
      expPool: [1_000_000, 2_000_000, 5_000_000],
      shopStation: [0, 1],
      combatConsumables: [1, 2, 3],
    });
  });
});

describe('商店價格（S-1～S-3）', () => {
  const { config } = formalContent;

  it('單價先取整：賣價捨去、買價進位，加成封頂', () => {
    expect([sellPriceAt(3, 10, config), sellPriceAt(3, 999, config)]).toEqual([3, 6]);
    expect([buyPriceAt(3, 10, config), buyPriceAt(3, 999, config)]).toEqual([14, 8]);
    expect(sellPriceAt(100, 15, config)).toBe(115); // 浮點計算會得到 114
    expect(buyPriceAt(100, 0, config)).toBe(500);
  });

  it('任何加成組合下，最高賣價都低於最低買價', () => {
    for (let base = 1; base <= 2000; base += 1) {
      expect(sellPriceAt(base, 10_000, config)).toBeLessThan(buyPriceAt(base, 10_000, config));
    }
  });
});

describe('商店買賣', () => {
  const trade = (type: 'shop/buy' | 'shop/sell', itemId: string, count: number, unitPrice: number): Command => ({ type, itemId, count, unitPrice });

  it('出售：扣物品加金幣；數量、價格與可售性驗證', () => {
    const state = give(newDemo(), 'iron_ingot', 5); // 基礎 6
    expect(must(state, trade('shop/sell', 'iron_ingot', 5, 6))).toMatchObject({ gold: 1030, warehouse: {}, guildGp: state.guildGp });
    expect(run(state, trade('shop/sell', 'iron_ingot', 6, 6))).toMatchObject({ error: 'insufficient_items' });
    expect(run(state, trade('shop/sell', 'iron_ingot', 0, 6))).toMatchObject({ error: 'invalid_quantity' });
    expect(run(state, trade('shop/sell', 'iron_ingot', 1, 7))).toMatchObject({ error: 'price_changed' });
    expect(run(give(state, 'old_map', 1), trade('shop/sell', 'old_map', 1, 0))).toMatchObject({ error: 'not_sellable' });
  });

  it('購買：扣款與入庫一致，首次入庫登錄圖鑑', () => {
    expect(must(newDemo(), trade('shop/buy', 'iron_ore', 3, 10))).toMatchObject({ gold: 970, guildGp: 31, warehouse: { iron_ore: 3 } });
    expect(run(newDemo(), trade('shop/buy', 'iron_ore', 101, 10))).toMatchObject({ error: 'insufficient_gold' });
    for (const n of [0, -1, 1.5, Number.NaN]) {
      expect(run(newDemo(), trade('shop/buy', 'iron_ore', n, 10))).toMatchObject({ error: 'invalid_quantity' });
    }
    expect(run(newDemo(), trade('shop/buy', 'iron_sword', 1, 125))).toMatchObject({ error: 'not_buyable' });
    expect(run(newDemo(), trade('shop/buy', 'silver_ore', 1, 25))).toMatchObject({ error: 'locked' });
  });

  it('倉庫滿時不可買新種類且不扣款，既有種類可買', () => {
    let state = newDemo();
    for (const id of [...demoContent.items.keys()].filter((i) => i !== 'iron_ore').slice(0, 20)) state = give(state, id, 1);
    expect(run(state, trade('shop/buy', 'iron_ore', 1, 10))).toMatchObject({ error: 'warehouse_full' });
    expect(run(state, trade('shop/buy', 'copper_ore', 1, 10)).ok).toBe(true);
  });

  it('出售騰出空位後，等待入庫的行動自動恢復；購買材料可使缺料行動開始', () => {
    let state = must(newDemo(), { type: 'commercial/start', slot: 0, actionId: 'iron_mining', adventurerIds: ['albert_darkforge'], artifactIds: [] });
    for (const id of [...demoContent.items.keys()].filter((i) => i !== 'iron_ore').slice(0, 20)) state = give(state, id, 1);
    state = advance(state, T0 + 13_333);
    state = must(state, trade('shop/sell', 'copper_ore', 1, 2));
    expect(state).toMatchObject({ warehouse: { iron_ore: 2 }, commercial: [{ phase: { kind: 'producing' } }] });

    let short = give(newDemo(), 'iron_ore', 1);
    short = must(short, { type: 'commercial/start', slot: 0, actionId: 'iron_smelting', adventurerIds: ['grace'], artifactIds: [] });
    expect(short.commercial[0]!.phase.kind).toBe('waiting-start');
    expect(must(short, trade('shop/buy', 'iron_ore', 2, 10)).commercial[0]!.phase.kind).toBe('producing');
  });
});

describe('商店駐派（§10.2、S-4、S-6）', () => {
  const assign = (adventurerId: string): Command => ({ type: 'shop/assign', adventurerId });
  const opened = (): GameState => must(level6(), { type: 'guild/upgrade', track: 'shopStation', targetTier: 1 });
  const sellOf = (state: GameState, id = 'iron_sword') => shopPrices(state, demoContent, demoContent.items.get(id)!).sell;
  const buyOf = (state: GameState, id = 'iron_ore') => shopPrices(state, demoContent, demoContent.items.get(id)!).buy;

  it('擴建前不可駐派；駐派者占用身分', () => {
    expect(run(newDemo(), assign('grace'))).toMatchObject({ error: 'not_unlocked' });
    const state = must(opened(), assign('grace'));
    expect(state.adventurers.grace?.assignment).toEqual({ kind: 'shop' });
    expect(run(state, { type: 'commercial/start', slot: 0, actionId: 'iron_mining', adventurerIds: ['grace'], artifactIds: [] })).toMatchObject({ error: 'adventurer_busy' });
    expect(run(state, assign('grace'))).toMatchObject({ error: 'adventurer_busy' });
  });

  it('滿 1 小時才生效，準備期間以原價交易；離線同樣計時', () => {
    const state = must(opened(), assign('grace')); // 售價 +10%，鐵劍 25
    expect(sellOf(advance(state, T0 + HOUR - 1))).toBe(25);
    expect(sellOf(advance(state, T0 + HOUR))).toBe(27);
  });

  it('更換人員重新計時並釋放原角色；離開後不再享有加成', () => {
    let state = advance(must(opened(), assign('grace')), T0 + HOUR);
    state = must(state, assign('riley_swiftfoot'));
    expect(state.adventurers.grace?.assignment).toEqual({ kind: 'idle' });
    expect([sellOf(state), buyOf(state)]).toEqual([25, 10]);
    state = advance(state, T0 + 2 * HOUR);
    expect([sellOf(state), buyOf(state)]).toEqual([25, 9]);
    state = must(state, { type: 'shop/unassign' });
    expect([buyOf(state), state.shop]).toEqual([10, null]);
  });

  it('準備中升階不重置計時；準備完成後升階立即更新', () => {
    const promote: Command = { type: 'adventurer/promote', adventurerId: 'grace', to: 'E' };
    const preparing = advance(must({ ...opened(), expPool: 1_000_000 }, assign('grace')), T0 + HOUR / 2);
    const early = must(preparing, promote);
    expect(early.shop).toEqual(preparing.shop);
    expect(sellOf(early)).toBe(25);
    expect(sellOf(advance(early, T0 + HOUR))).toBe(30);
    const ready = advance(preparing, T0 + HOUR);
    expect([sellOf(ready), sellOf(must(ready, promote))]).toEqual([27, 30]);
  });

  it('技能依標籤限定，總加成封頂；跨角色買賣仍無法獲利', () => {
    const prices: { sell: number; buy: number }[] = [];
    for (const [id, def] of demoContent.adventurers) {
      for (const stage of STAGES) {
        if (!def.stages) continue;
        const state = newDemo();
        state.adventurers[id] = { stage, assignment: { kind: 'shop' } };
        state.shop = { adventurerId: id, assignedAt: T0 - HOUR, readyAt: T0 };
        for (const item of demoContent.items.values()) {
          const { sell, buy } = shopPrices(state, demoContent, { ...item, sellable: true, buyable: true });
          if (item.baseSellPrice) prices.push({ sell: sell! / item.baseSellPrice, buy: buy! / item.baseSellPrice });
        }
        if (id === 'demo_adventurer_b' && stage === 'L') {
          expect([sellOf(state), sellOf(state, 'iron_ore'), buyOf(state)]).toEqual([50, 2, 5]); // 上限 +100%／−50%；鐵礦不是商品
        }
      }
    }
    expect(Math.max(...prices.map((p) => p.sell))).toBeLessThan(Math.min(...prices.map((p) => p.buy)));
  });
});

describe('酒館（T 系列）', () => {
  const refresh: Command = { type: 'tavern/refresh' };
  const offersOf = (state: GameState) => state.tavern.offers.filter((o) => o !== null);

  it('開局免費產生 3 名不重複且符合條件的角色', () => {
    const state = newDemo();
    expect(state.gold).toBe(1000);
    expect(new Set(offersOf(state)).size).toBe(3);
    const eligible = recruitCandidates(state, demoContent, 'tavern').map((a) => a.id);
    expect(eligible).not.toContain('demo_adventurer_e'); // 需 Lv.2
    expect(offersOf(state).every((id) => eligible.includes(id))).toBe(true);
  });

  it('刷新費 100／80／60／40，無條件進位且最低 1', () => {
    const cost = (tier: number, content = demoContent) => {
      const state = newDemo();
      state.upgrades.tavernDiscount = tier;
      return tavernRefreshCost(state, content.config);
    };
    expect([0, 1, 2, 3].map((t) => cost(t))).toEqual([100, 80, 60, 40]);
    expect(cost(3, withConfig({ tavernRefreshCost: 3 }))).toBe(2);
    expect(cost(3, withConfig({ tavernRefreshCost: 0 }))).toBe(1);
  });

  it('付費刷新不限次數，同批不重複；金幣不足不成交', () => {
    let state = rich();
    for (let i = 1; i <= 50; i += 1) {
      state = must(state, refresh);
      expect(state.gold).toBe(1_000_000 - 100 * i);
      expect(new Set(offersOf(state)).size).toBe(3);
    }
    expect(run({ ...state, gold: 99 }, refresh)).toMatchObject({ error: 'insufficient_gold' });
  });

  it('時間經過不會自動刷新', () => {
    const state = newDemo();
    expect(advance(state, T0 + 1000 * HOUR).tavern).toEqual(state.tavern);
  });

  it('招募：扣費、從 N 開始、欄位留空、其他欄位不變、不再出現', () => {
    const state = rich();
    const [first, ...others] = state.tavern.offers as string[];
    let after = must(state, { type: 'tavern/recruit', adventurerId: first! });
    expect(after.tavern.offers).toEqual([null, ...others]);
    expect(after.adventurers[first!]).toEqual({ stage: 'N', assignment: { kind: 'idle' } });
    expect(after.gold).toBe(1_000_000 - demoContent.adventurers.get(first!)!.recruit!.cost);
    expect(after.guildGp).toBe(40);
    expect(run(after, { type: 'tavern/recruit', adventurerId: first! })).toMatchObject({ error: 'not_offered' });
    for (let i = 0; i < 20; i += 1) {
      after = must(after, refresh);
      expect(after.tavern.offers).not.toContain(first);
    }
  });

  it('名單擴建後新格保持空白，下次刷新才填入；角色不足時留空', () => {
    let state = level6();
    const { offers } = state.tavern;
    state = must(state, { type: 'guild/upgrade', track: 'tavernOffers', targetTier: 1 });
    expect(tavernCapacity(state, demoContent.config)).toBe(4);
    expect(state.tavern.offers).toEqual(offers);
    state = must(state, refresh);
    expect(offersOf(state)).toHaveLength(4);
    while (recruitCandidates(state, demoContent, 'tavern').length > 1) {
      const id = offersOf(state)[0];
      state = must(state, id ? { type: 'tavern/recruit', adventurerId: id } : refresh);
    }
    state = must(state, refresh);
    expect(state.tavern.offers).toHaveLength(4);
    expect(offersOf(state)).toHaveLength(1);
  });

  it('沒有可招募角色時禁止刷新且不扣費', () => {
    const state = createNewGame(formalContent, T0, SEED);
    expect(state.tavern).toEqual({ offers: [null, null, null], initialized: true });
    expect(run(state, refresh, formalContent)).toMatchObject({ error: 'no_candidates' });
  });

  it('抽選結果由存檔亂數決定，且依權重分布', () => {
    const state = rich();
    expect(must(state, refresh).tavern).toEqual(must(JSON.parse(JSON.stringify(state)), refresh).tavern);
    const first: Record<string, number> = {};
    let rolling = state;
    for (let i = 0; i < 4000; i += 1) {
      rolling = apply({ ...rolling, gold: 100 }, (tx) => runCommand(tx, refresh)).state;
      const id = rolling.tavern.offers[0]!;
      first[id] = (first[id] ?? 0) + 1;
    }
    // Lv.1 時權重 a30、b10、c20、d20，首格機率應為 37.5%／12.5%／25%／25%
    expect(first.demo_adventurer_a! / 4000).toBeCloseTo(0.375, 1);
    expect(first.demo_adventurer_b! / 4000).toBeCloseTo(0.125, 1);
  });

  it('以其他途徑加入時，名單上的同一人改為空位，存檔仍有效', () => {
    const id = newDemo().tavern.offers[1]!;
    const state = must(newDemo(), { type: 'demo/joinAdventurer', adventurerId: id });
    expect(state.tavern.offers[1]).toBeNull();
  });

  it('特殊冒險者達成條件後可直接加入，不進酒館', () => {
    const join: Command = { type: 'tavern/recruitDirect', adventurerId: 'demo_adventurer_f' };
    expect(run(newDemo(), join)).toMatchObject({ error: 'locked' });
    let state = must(newDemo(), { type: 'demo/clearDungeon', dungeonId: 'demo_special_dungeon' });
    expect(recruitCandidates(state, demoContent, 'tavern').map((a) => a.id)).not.toContain('demo_adventurer_f');
    state = must(state, join);
    expect(state.gold).toBe(1000);
    expect(run(state, join)).toMatchObject({ error: 'already_owned' });
  });
});
