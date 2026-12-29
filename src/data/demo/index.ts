/**
 * ⚠️ 測試資料（fixture）——不是正式遊戲內容。
 * 名稱、數值、價格、能力與門檻只用來驗證系統，正式設計時應另寫於 data/formal。
 */
import { overrideParams, resolveConfig } from '../../domain/params';
import type {
  AdventurerDef,
  ArtifactDef,
  CommercialActionDef,
  ContentPack,
  DungeonDef,
  ItemDef,
  ItemTag,
  Stage,
  StageProfile,
} from '../../domain/types';
import { formalContent } from '../formal';

const params = overrideParams(formalContent.params, {
  initialGold: 1000,
  guildLevelThresholds: [50, 120, 250, 500],
  warehouseExpansionFirstCost: 100,
  warehouseExpansionCostStep: 50,
  commercialSpeedPerPoint: 0.1,
});

const profile = (strength: number, intellect: number, skill: number, charm: number): StageProfile => ({
  attributes: { strength, intellect, skill, charm },
  abilityNotes: ['測試能力：無實際效果'],
});
const stages = (n: StageProfile, e: StageProfile, l: StageProfile): Record<Stage, StageProfile> => ({ N: n, E: e, L: l });

const demoStages: Record<string, Record<Stage, StageProfile>> = {
  grace: stages(profile(2, 2, 2, 2), profile(4, 4, 4, 4), profile(8, 8, 8, 8)),
  albert_darkforge: stages(profile(5, 1, 3, 1), profile(10, 2, 6, 2), profile(20, 4, 12, 4)),
  riley_swiftfoot: stages(profile(1, 1, 5, 3), profile(2, 2, 10, 6), profile(4, 4, 20, 12)),
};

const adventurers: AdventurerDef[] = [
  ...[...formalContent.adventurers.values()].map((a) => ({ ...a, stages: demoStages[a.id] ?? null })),
  {
    id: 'demo_adventurer_a',
    name: '測試冒險者甲',
    description: '測試用角色',
    clue: '測試工具頁可加入',
    stages: stages(profile(3, 3, 1, 1), profile(6, 6, 2, 2), profile(12, 12, 4, 4)),
  },
  {
    id: 'demo_adventurer_b',
    name: '測試冒險者乙',
    description: '測試用角色',
    clue: '測試工具頁可加入',
    stages: stages(profile(1, 3, 1, 4), profile(2, 6, 2, 8), profile(4, 12, 4, 16)),
  },
];

// 共 24 種，刻意多於初始 20 格，以便測試滿倉。
const itemRows: [id: string, name: string, tags: ItemTag[], price: number][] = [
  ['iron_ore', '鐵礦', ['material'], 2],
  ['copper_ore', '銅礦', ['material'], 2],
  ['silver_ore', '銀礦', ['material', 'product'], 5],
  ['iron_ingot', '鐵錠', ['material', 'product'], 6],
  ['copper_ingot', '銅錠', ['material', 'product'], 6],
  ['silver_ingot', '銀錠', ['material', 'product'], 15],
  ['oak_log', '橡木原木', ['material'], 2],
  ['oak_plank', '橡木板', ['material', 'product'], 5],
  ['charcoal', '木炭', ['material'], 1],
  ['hemp', '麻草', ['material'], 1],
  ['hemp_cloth', '麻布', ['material', 'product'], 4],
  ['leather', '皮革', ['material', 'product'], 4],
  ['herb', '藥草', ['material', 'consumable'], 2],
  ['mushroom', '洞窟菇', ['material', 'consumable'], 2],
  ['slime_gel', '史萊姆凝膠', ['material'], 1],
  ['wolf_fang', '狼牙', ['material', 'product'], 3],
  ['bone_shard', '碎骨', ['material'], 1],
  ['mana_dust', '魔力粉塵', ['material', 'special'], 8],
  ['healing_potion', '治療藥水', ['consumable', 'product'], 10],
  ['attack_scroll', '攻擊卷軸', ['consumable', 'product'], 12],
  ['torch', '火把', ['consumable'], 1],
  ['iron_sword', '鐵劍', ['product'], 25],
  ['silver_ring', '銀戒指', ['product'], 40],
  ['old_map', '破舊地圖', ['special'], 0],
];

const items: ItemDef[] = itemRows.map(([id, name, tags, price]) => ({
  id,
  name,
  tags,
  description: `測試物品「${name}」，用途尚未定案。`,
  clue: '測試工具頁可入庫',
  baseSellPrice: price,
  sellable: price > 0,
  buyable: false,
  buyCondition: null,
}));

const artifacts: ArtifactDef[] = [
  { id: 'demo_artifact_a', name: '測試神器甲', description: '測試用神器，無實際效果。', clue: '測試工具頁可取得' },
  { id: 'demo_artifact_b', name: '測試神器乙', description: '測試用神器，無實際效果。', clue: '測試工具頁可取得' },
];

const dungeons: DungeonDef[] = [
  { id: 'demo_dungeon', name: '測試地牢', kind: 'normal', collectionGp: null, description: '測試用一般地牢。', clue: '測試工具頁' },
  { id: 'demo_special_dungeon', name: '測試特殊地牢', kind: 'special', collectionGp: 50, description: '測試用特殊地牢。', clue: '測試工具頁可標記突破' },
];

// 週期刻意設短，方便在畫面上觀察；正式週期、配方與 EXP 待決。
const commercialActions: CommercialActionDef[] = [
  { id: 'iron_mining', type: 'mining', name: '鐵礦開採', primaryStat: 'strength', baseDurationMs: 20_000, inputs: [], outputs: [{ itemId: 'iron_ore', count: 2 }], exp: 20, unlockCondition: null },
  { id: 'copper_mining', type: 'mining', name: '銅礦開採', primaryStat: 'strength', baseDurationMs: 20_000, inputs: [], outputs: [{ itemId: 'copper_ore', count: 2 }], exp: 20, unlockCondition: null },
  { id: 'silver_mining', type: 'mining', name: '銀礦開採', primaryStat: 'strength', baseDurationMs: 45_000, inputs: [], outputs: [{ itemId: 'silver_ore', count: 1 }], exp: 50, unlockCondition: { type: 'guildLevel', level: 2 } },
  { id: 'herb_gathering', type: 'gathering', name: '林地採集', primaryStat: 'intellect', baseDurationMs: 30_000, inputs: [], outputs: [{ itemId: 'herb', count: 2 }, { itemId: 'mushroom', count: 1 }], exp: 30, unlockCondition: null },
  { id: 'iron_smelting', type: 'smithing', name: '鐵錠冶煉', primaryStat: 'skill', baseDurationMs: 30_000, inputs: [{ itemId: 'iron_ore', count: 3 }], outputs: [{ itemId: 'iron_ingot', count: 1 }], exp: 40, unlockCondition: { type: 'collected', nodeId: 'item:iron_ore' } },
  { id: 'sword_forging', type: 'smithing', name: '鐵劍鍛造', primaryStat: 'skill', baseDurationMs: 60_000, inputs: [{ itemId: 'iron_ingot', count: 2 }, { itemId: 'oak_plank', count: 1 }], outputs: [{ itemId: 'iron_sword', count: 1 }], exp: 100, unlockCondition: { type: 'hasAdventurer', adventurerId: 'albert_darkforge' } },
];

const byId = <T extends { id: string }>(defs: T[]): Map<string, T> => new Map(defs.map((d) => [d.id, d]));

export const demoContent: ContentPack = {
  id: 'demo',
  params,
  config: resolveConfig(params),
  adventurers: byId(adventurers),
  items: byId(items),
  artifacts: byId(artifacts),
  dungeons: byId(dungeons),
  commercialActions: byId(commercialActions),
  initialAdventurerIds: formalContent.initialAdventurerIds,
};
