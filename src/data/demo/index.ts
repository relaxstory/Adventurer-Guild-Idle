/**
 * ⚠️ 測試資料（fixture）——不是正式遊戲內容。
 * 名稱、數值、價格、能力與門檻只用來驗證系統，正式設計時應另寫於 data/formal。
 */
import type {
  AdventurerDef,
  ArtifactDef,
  CommercialActionDef,
  Condition,
  ContentPack,
  DungeonDef,
  ItemDef,
  ItemTag,
  RecruitDef,
  ShopSkill,
  Stage,
  StageProfile,
  UpgradeCost,
} from '../../domain/types';
import { formalContent } from '../formal';

const profile = (strength: number, intellect: number, skill: number, charm: number, shopSkills: ShopSkill[] = []): StageProfile => ({
  attributes: { strength, intellect, skill, charm },
  hp: null,
  professionIds: [],
  shopSkills,
  abilityNotes: ['測試能力'],
});
const stages = (n: StageProfile, e: StageProfile, l: StageProfile): Record<Stage, StageProfile> => ({ N: n, E: e, L: l });
const sellSkill = (percent: number, tags?: ItemTag[]): ShopSkill => ({
  kind: 'sellBonus',
  percent,
  filter: tags ? { itemIds: [], tags } : null,
});
const buySkill = (percent: number): ShopSkill => ({ kind: 'buyDiscount', percent, filter: null });

const demoStages: Record<string, Record<Stage, StageProfile>> = {
  grace: stages(profile(2, 2, 2, 2, [sellSkill(10)]), profile(3, 3, 3, 3, [sellSkill(20)]), profile(5, 5, 5, 5, [sellSkill(40)])),
  albert_darkforge: stages(profile(5, 1, 3, 1), profile(7, 2, 5, 1), profile(10, 2, 8, 2)),
  riley_swiftfoot: stages(
    profile(1, 1, 5, 3, [buySkill(10)]),
    profile(2, 2, 7, 5, [buySkill(20)]),
    profile(3, 3, 10, 8, [buySkill(30)]),
  ),
};

const recruitable = (
  id: string,
  name: string,
  recruit: RecruitDef,
  clue: string,
  byStage: Record<Stage, StageProfile>,
): AdventurerDef => ({ id, name, description: '測試用角色', clue, stages: byStage, recruit });
const tavern = (cost: number, weight: number, condition: Condition | null = null): RecruitDef => ({ via: 'tavern', cost, weight, condition });

const adventurers: AdventurerDef[] = [
  ...[...formalContent.adventurers.values()].map((a) => ({ ...a, stages: demoStages[a.id] ?? null })),
  recruitable('demo_adventurer_a', '測試冒險者甲', tavern(100, 30), '酒館招募', stages(profile(3, 3, 1, 1), profile(5, 5, 2, 2), profile(8, 8, 3, 3))),
  recruitable(
    'demo_adventurer_b',
    '測試冒險者乙',
    tavern(300, 10),
    '酒館招募',
    stages(
      profile(1, 3, 1, 4, [sellSkill(60, ['product'])]),
      profile(2, 5, 2, 6, [sellSkill(90, ['product'])]),
      profile(3, 8, 3, 10, [sellSkill(150, ['product']), buySkill(80)]), // 刻意超過上限，用來驗證封頂
    ),
  ),
  recruitable('demo_adventurer_c', '測試冒險者丙', tavern(150, 20), '酒館招募', stages(profile(4, 1, 2, 1), profile(6, 2, 3, 1), profile(9, 3, 4, 2))),
  recruitable('demo_adventurer_d', '測試冒險者丁', tavern(150, 20), '酒館招募', stages(profile(1, 1, 4, 2), profile(2, 2, 6, 3), profile(3, 3, 9, 4))),
  recruitable('demo_adventurer_e', '測試冒險者戊', tavern(500, 5, { type: 'guildLevel', level: 2 }), '公會 Lv.2 後於酒館招募', stages(profile(5, 5, 5, 5), profile(7, 7, 7, 7), profile(9, 9, 9, 9))),
  recruitable(
    'demo_adventurer_f',
    '測試冒險者己',
    { via: 'direct', cost: 0, weight: 0, condition: { type: 'dungeonCleared', dungeonId: 'demo_special_dungeon' } },
    '突破測試特殊地牢後直接加入',
    stages(profile(2, 4, 2, 2), profile(3, 6, 3, 3), profile(5, 9, 5, 5)),
  ),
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

const buyLevels = new Map([['iron_ore', 1], ['copper_ore', 1], ['oak_log', 1], ['oak_plank', 1], ['herb', 1], ['torch', 1], ['silver_ore', 2], ['healing_potion', 2]]);
const monsterItems = new Set(['slime_gel', 'wolf_fang', 'bone_shard']);

const items: ItemDef[] = itemRows.map(([id, name, tags, price]) => ({
  id,
  name,
  tags,
  description: `測試物品「${name}」，用途尚未定案。`,
  clue: '測試工具頁可入庫',
  baseSellPrice: price,
  sellable: price > 0,
  buyable: buyLevels.has(id),
  buyCondition: buyLevels.has(id) ? { type: 'guildLevel', level: buyLevels.get(id)! } : null,
  monsterOnly: monsterItems.has(id),
}));

const artifacts: ArtifactDef[] = [
  { id: 'demo_artifact_a', name: '測試神器甲', description: '測試用神器，無實際效果。', clue: '測試工具頁可取得' },
  { id: 'demo_artifact_b', name: '測試神器乙', description: '測試用神器，無實際效果。', clue: '測試工具頁可取得' },
];

const dungeons: DungeonDef[] = [
  { id: 'demo_dungeon', name: '測試地牢', kind: 'normal', collectionGp: null, description: '測試用一般地牢。', clue: '測試工具頁' },
  { id: 'demo_special_dungeon', name: '測試特殊地牢', kind: 'special', collectionGp: 50, description: '測試用特殊地牢。', clue: '測試工具頁可標記突破' },
  // GP 刻意設高，方便測試高等級擴建。
  { id: 'demo_special_dungeon_b', name: '測試特殊地牢乙', kind: 'special', collectionGp: 1500, description: '測試用特殊地牢。', clue: '測試工具頁可標記突破' },
];

// 擴建成本尚未議定：前幾級只用金幣，之後加上材料，以便兩種成本都測得到。
const demoCost = (tier: number): UpgradeCost => ({
  gold: 200 * (tier + 1),
  items: tier === 0 ? [] : [{ itemId: 'iron_ingot', count: 5 * tier }],
});
const guildUpgrades = new Map(
  [...formalContent.guildUpgrades].map(([id, def]) => [
    id,
    { ...def, steps: def.steps.map((step, tier) => ({ ...step, cost: demoCost(tier) })) },
  ]),
);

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
  // 目前沒有待決的全域參數需要覆寫；日後如需測試值，請使用 overrideParams。
  params: formalContent.params,
  config: formalContent.config,
  adventurers: byId(adventurers),
  items: byId(items),
  artifacts: byId(artifacts),
  dungeons: byId(dungeons),
  professions: new Map(),
  guildUpgrades,
  commercialActions: byId(commercialActions),
  initialAdventurerIds: formalContent.initialAdventurerIds,
};
