import { describe, expect, it } from 'vitest';
import {
  collectionNodes,
  collectionProgress,
  joinAdventurer,
  obtainArtifact,
  recordDungeonClear,
  registerAdventurerStage,
} from '../src/domain/collection';
import { guildLevel, meetsCondition, nextLevelThreshold } from '../src/domain/guild';
import { depositItem, expandWarehouse, warehouseCapacity, warehouseExpansionCost, warehouseUsedSlots, withdrawItem } from '../src/domain/warehouse';
import { advanceTo } from '../src/simulation/advance';
import { createRng, nextFloat } from '../src/simulation/rng';
import { runCommand, transact } from '../src/state/commands';
import { createNewGame } from '../src/state/newGame';
import { ok } from '../src/domain/types';
import type { GameState } from '../src/domain/types';
import { SEED, T0, apply, demoContent, formalContent, newDemo, withConfig } from './helpers';

const itemIds = [...demoContent.items.keys()];

const filled = (): GameState => {
  let state = newDemo();
  for (const id of itemIds.slice(0, 20)) state = apply(state, (tx) => depositItem(tx, id, 1)).state;
  return state;
};

describe('新遊戲（§2.3）', () => {
  it.each([formalContent, demoContent])('$id：三位初始冒險者皆為 N、待命，合計 30 GP', (content) => {
    const state = createNewGame(content, T0, SEED);
    expect(Object.keys(state.adventurers).map((id) => content.adventurers.get(id)?.name)).toEqual([
      '格芮絲',
      '艾伯特．暗爐',
      '「飛毛腿」萊利',
    ]);
    expect(Object.values(state.adventurers).every((a) => a.stage === 'N' && a.assignment.kind === 'idle')).toBe(true);
    expect(state.guildGp).toBe(30);
  });
});

describe('正式倉庫（§9.1）', () => {
  it('依種類計格，同種類無限堆疊', () => {
    let state = apply(newDemo(), (tx) => depositItem(tx, 'iron_ore', 5)).state;
    state = apply(state, (tx) => depositItem(tx, 'iron_ore', 1_000_000)).state;
    expect(state.warehouse.iron_ore).toBe(1_000_005);
    expect(warehouseUsedSlots(state)).toBe(1);
  });

  it('多標籤物品只占一格', () => {
    expect(demoContent.items.get('herb')?.tags.length).toBeGreaterThan(1);
    expect(warehouseUsedSlots(apply(newDemo(), (tx) => depositItem(tx, 'herb', 1)).state)).toBe(1);
  });

  it('滿 20 格時拒收新種類，但既有種類仍可堆疊', () => {
    const state = filled();
    const rejected = transact(state, demoContent, (tx) => depositItem(tx, itemIds[20]!, 1));
    expect(rejected).toEqual({ ok: false, error: 'warehouse_full' });
    expect(apply(state, (tx) => depositItem(tx, itemIds[0]!, 9)).state.warehouse[itemIds[0]!]).toBe(10);
  });

  it('數量歸零釋出格數，圖鑑與 GP 不變', () => {
    const state = filled();
    const after = apply(state, (tx) => withdrawItem(tx, itemIds[0]!, 1)).state;
    expect(Object.hasOwn(after.warehouse, itemIds[0]!)).toBe(false);
    expect(after.guildGp).toBe(state.guildGp);
    expect(after.collection).toEqual(state.collection);
    expect(transact(after, demoContent, (tx) => depositItem(tx, itemIds[20]!, 1)).ok).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN, Infinity, 2 ** 53])('拒絕不合法數量 %s', (count) => {
    const state = apply(newDemo(), (tx) => depositItem(tx, 'iron_ore', 5)).state;
    expect(transact(state, demoContent, (tx) => depositItem(tx, 'iron_ore', count))).toMatchObject({ error: 'invalid_quantity' });
    expect(transact(state, demoContent, (tx) => withdrawItem(tx, 'iron_ore', count))).toMatchObject({ error: 'invalid_quantity' });
  });

  it('不可扣成負數，也不接受未知物品', () => {
    const state = apply(newDemo(), (tx) => depositItem(tx, 'iron_ore', 5)).state;
    expect(transact(state, demoContent, (tx) => withdrawItem(tx, 'iron_ore', 6))).toMatchObject({ error: 'insufficient_items' });
    expect(transact(state, demoContent, (tx) => depositItem(tx, 'nope', 1))).toMatchObject({ error: 'unknown_id' });
  });
});

describe('倉庫擴建（§9.5）', () => {
  it('費用線性遞增、每次 +1 格並精確扣款', () => {
    let state: GameState = { ...newDemo(), gold: 450 };
    const costs: (number | null)[] = [];
    for (let i = 0; i < 3; i += 1) {
      costs.push(warehouseExpansionCost(state, demoContent.config));
      state = apply(state, expandWarehouse).state;
    }
    expect(costs).toEqual([100, 150, 200]);
    expect(state.gold).toBe(0);
    expect(warehouseCapacity(state, demoContent.config)).toBe(23);
    expect(transact(state, demoContent, expandWarehouse)).toMatchObject({ error: 'insufficient_gold' });
  });

  it('費用未定案時回報未設定，不自行假設', () => {
    const state = createNewGame(formalContent, T0, SEED);
    expect(transact(state, formalContent, expandWarehouse)).toMatchObject({ error: 'not_configured' });
  });

  it('等級前置為可調整參數', () => {
    const content = withConfig({ warehouseExpansionRequiredLevel: 2 });
    const run = (s: GameState) => transact(s, content, expandWarehouse);
    expect(run(newDemo())).toMatchObject({ error: 'guild_level_too_low' });
    expect(run({ ...newDemo(), guildGp: 50 }).ok).toBe(true);
  });
});

describe('圖鑑與 GP（§7.1）', () => {
  it('物品只有首次入庫給 1 GP；用完再取得也不再給', () => {
    let result = apply(newDemo(), (tx) => depositItem(tx, 'iron_ore', 1));
    expect(result.state.guildGp).toBe(31);
    expect(result.events).toContainEqual({ type: 'collected', nodeId: 'item:iron_ore', gp: 1 });
    result = apply(result.state, (tx) => withdrawItem(tx, 'iron_ore', 1));
    result = apply(result.state, (tx) => depositItem(tx, 'iron_ore', 1));
    expect(result.state.guildGp).toBe(31);
    expect(result.events).toEqual([]);
  });

  it('入庫失敗不登錄也不給 GP', () => {
    const state = filled();
    transact(state, demoContent, (tx) => depositItem(tx, itemIds[20]!, 1));
    expect(state.guildGp).toBe(50);
    expect(state.collection[`item:${itemIds[20]}`]).toBeUndefined();
  });

  it('N／E／L 為獨立節點，合計 100 GP 且不重複', () => {
    const state = apply(newDemo(), (tx) => {
      for (const stage of ['N', 'E', 'E', 'L', 'L'] as const) registerAdventurerStage(tx, 'grace', stage);
      return ok(undefined);
    }).state;
    expect(state.guildGp).toBe(30 + 30 + 60);
  });

  it('冒險者與神器不可重複取得；神器不占倉庫', () => {
    let state = apply(newDemo(), (tx) => obtainArtifact(tx, 'demo_artifact_a')).state;
    expect(state.guildGp).toBe(130);
    expect(warehouseUsedSlots(state)).toBe(0);
    expect(transact(state, demoContent, (tx) => obtainArtifact(tx, 'demo_artifact_a'))).toMatchObject({ error: 'already_owned' });
    state = apply(state, (tx) => joinAdventurer(tx, 'demo_adventurer_a')).state;
    expect(state.guildGp).toBe(140);
    expect(transact(state, demoContent, (tx) => joinAdventurer(tx, 'demo_adventurer_a'))).toMatchObject({ error: 'already_owned' });
  });

  it('特殊地牢僅首次突破給 GP，一般地牢不登錄', () => {
    let state = newDemo();
    for (const id of ['demo_special_dungeon', 'demo_special_dungeon', 'demo_dungeon']) {
      state = apply(state, (tx) => recordDungeonClear(tx, id)).state;
    }
    expect(state.guildGp).toBe(80);
    expect(state.dungeonClears).toEqual({ demo_special_dungeon: 2, demo_dungeon: 1 });
    expect(collectionNodes(demoContent).dungeon).toEqual(['dungeon:demo_special_dungeon']);
  });

  it('調整 GP 參數不回溯已登錄的節點', () => {
    const state = newDemo();
    const content = withConfig({ gpPerAdventurerStage: { N: 99, E: 99, L: 99 } });
    expect(apply(state, (tx) => depositItem(tx, 'iron_ore', 1), content).state.guildGp).toBe(31);
  });

  it('完成度以節點計算', () => {
    expect(collectionProgress(newDemo(), demoContent, 'adventurer')).toEqual({ collected: 3, total: 15 });
  });
});

describe('公會等級（§7.2）', () => {
  it('依累積總量換算，門檻值當下即升級', () => {
    const { config } = demoContent; // 50, 120, 250, 500
    expect([0, 49, 50, 119, 120, 9999].map((gp) => guildLevel(gp, config))).toEqual([1, 1, 2, 2, 3, 5]);
    expect([0, 50, 500].map((gp) => nextLevelThreshold(gp, config))).toEqual([50, 120, null]);
  });

  it('一次跨越多個門檻會直接到位，且 GP 保留', () => {
    const { state, events } = apply(newDemo(), (tx) => obtainArtifact(tx, 'demo_artifact_a'));
    expect(events).toContainEqual({ type: 'guildLevelUp', from: 1, to: 3 });
    expect(state.guildGp).toBe(130);
  });

  it('門檻未定案時維持 Lv.1 且沒有下一級', () => {
    expect(guildLevel(9999, formalContent.config)).toBe(1);
    expect(nextLevelThreshold(0, formalContent.config)).toBeNull();
  });
});

describe('條件判斷（§6.2、§8.1）', () => {
  it('支援各類條件與組合', () => {
    const state = apply(newDemo(), (tx) => recordDungeonClear(tx, 'demo_dungeon')).state;
    const meets = (c: Parameters<typeof meetsCondition>[2]) => meetsCondition(state, demoContent.config, c);
    const yes = { type: 'hasAdventurer', adventurerId: 'grace' } as const;
    const no = { type: 'guildLevel', level: 2 } as const;
    expect(meets(null)).toBe(true);
    expect(meets(yes)).toBe(true);
    expect(meets(no)).toBe(false);
    expect(meets({ type: 'dungeonCleared', dungeonId: 'demo_dungeon' })).toBe(true);
    expect(meets({ type: 'collected', nodeId: 'item:iron_ore' })).toBe(false);
    expect(meets({ type: 'all', conditions: [yes, no] })).toBe(false);
    expect(meets({ type: 'any', conditions: [yes, no] })).toBe(true);
  });
});

describe('交易與指令', () => {
  it('中途失敗時原狀態完全不變', () => {
    const state = newDemo();
    const before = structuredClone(state);
    const result = transact(state, demoContent, (tx) => {
      depositItem(tx, 'iron_ore', 5);
      return withdrawItem(tx, 'iron_ore', 6);
    });
    expect(result.ok).toBe(false);
    expect(state).toEqual(before);
  });

  it('正式資料包拒絕所有測試指令', () => {
    const state = createNewGame(formalContent, T0, SEED);
    expect(transact(state, formalContent, (tx) => runCommand(tx, { type: 'demo/grantGold', amount: 1 }))).toMatchObject({
      error: 'demo_only',
    });
  });
});

describe('時間與亂數（§12.3）', () => {
  it('時間只前進；回撥視為 0 且不倒退', () => {
    const { state } = apply(newDemo(), (tx) => {
      expect(advanceTo(tx, T0 + 5000)).toEqual({ elapsedMs: 5000, clockBehindMs: 0 });
      expect(advanceTo(tx, T0 + 1000)).toEqual({ elapsedMs: 0, clockBehindMs: 4000 });
      return ok(undefined);
    });
    expect(state.lastSimulatedAt).toBe(T0 + 5000);
  });

  it('長時間離線不截斷', () => {
    const tenYears = 10 * 365 * 86_400_000;
    apply(newDemo(), (tx) => {
      expect(advanceTo(tx, T0 + tenYears).elapsedMs).toBe(tenYears);
      return ok(undefined);
    });
  });

  it('亂數狀態經 JSON 還原後接續同一序列', () => {
    const rng = createRng(SEED);
    for (let i = 0; i < 10; i += 1) nextFloat(rng);
    const restored = JSON.parse(JSON.stringify(rng));
    const draw = (r: typeof rng) => Array.from({ length: 50 }, () => nextFloat(r));
    const expected = draw(rng);
    expect(draw(restored)).toEqual(expected);
    expect(expected.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set(expected).size).toBe(50);
  });
});
