/**
 * ⚠️ 測試資料（fixture）——不是正式遊戲內容。
 * 名稱、數值、價格、能力與門檻只用來驗證系統，正式設計時應另寫於 data/formal。
 */
import type {
  AdventurerDef,
  ArtifactDef,
  CommercialActionDef,
  CombatSkill,
  Condition,
  ConsumableDef,
  ContentPack,
  DungeonDef,
  ItemDef,
  ItemTag,
  MonsterDef,
  MonsterSpeciesDef,
  ProfessionDef,
  RecruitDef,
  ShopSkill,
  SkillEffect,
  Stage,
  StageProfile,
  UpgradeCost,
} from '../../domain/types';
import { formalContent } from '../formal';

interface Extra {
  shop?: ShopSkill[];
  professions?: string[];
  hp?: number;
  wage?: number;
  combat?: CombatSkill[];
}
const profile = (strength: number, intellect: number, skill: number, charm: number, extra: Extra = {}): StageProfile => ({
  attributes: { strength, intellect, skill, charm },
  hp: extra.hp ?? 100,
  wage: extra.wage ?? 10,
  professionIds: extra.professions ?? ['demo_fighter'],
  shopSkills: extra.shop ?? [],
  combatSkills: extra.combat ?? [],
  abilityNotes: [],
});
const passive = (id: string, name: string, effects: SkillEffect[]): CombatSkill => ({ id, name, trigger: 'passive', durationMs: null, cooldownMs: 0, effects });
const stages = (n: StageProfile, e: StageProfile, l: StageProfile): Record<Stage, StageProfile> => ({ N: n, E: e, L: l });
const sellSkill = (percent: number, tags?: ItemTag[]): ShopSkill => ({
  kind: 'sellBonus',
  percent,
  filter: tags ? { itemIds: [], tags } : null,
});
const buySkill = (percent: number): ShopSkill => ({ kind: 'buyDiscount', percent, filter: null });

/** 以魅力計算效果的技能，用來驗證技能與職業不綁定。 */
const ballad: CombatSkill = passive('ballad', '測試戰歌', [
  { effect: { kind: 'stat', target: 'self', stat: 'physicalDamage', value: 0 }, scale: { attribute: 'charm', perPoint: 5 } },
]);
const quickShot: CombatSkill = {
  id: 'quick_shot',
  name: '測試連射',
  trigger: 'crit',
  durationMs: 6000,
  cooldownMs: 12_000,
  effects: [{ effect: { kind: 'stat', target: 'self', stat: 'attackSpeed', value: 50 } }],
};

const profession = (id: string, name: string, conversion: Partial<ProfessionDef['conversionPercent']>): ProfessionDef => ({
  id,
  name,
  conversionPercent: { strength: {}, intellect: {}, skill: {}, charm: {}, ...conversion },
});
const professions: ProfessionDef[] = [
  profession('demo_fighter', '測試戰士', { strength: { physicalDamage: 100 }, skill: { attackSpeed: 50 } }),
  profession('demo_knight', '測試騎士', { strength: { physicalDefense: 100 }, intellect: { magicDefense: 100 } }),
  profession('demo_mage', '測試法師', { intellect: { magicDamage: 80, magicDefense: 20 } }),
  profession('demo_priest', '測試牧師', { intellect: { regeneration: 100 } }),
  profession('demo_ranger', '測試遊俠', { strength: { physicalDamage: 100 }, skill: { attackSpeed: 50, critRate: 50 } }),
];

const demoStages: Record<string, Record<Stage, StageProfile>> = {
  grace: stages(
    profile(2, 2, 2, 2, { shop: [sellSkill(10)], professions: ['demo_priest'], combat: [ballad] }),
    profile(3, 3, 3, 3, { shop: [sellSkill(20)], professions: ['demo_priest'], hp: 160, wage: 18, combat: [ballad] }),
    profile(5, 5, 5, 5, { shop: [sellSkill(40)], professions: ['demo_priest', 'demo_mage'], hp: 240, wage: 15, combat: [ballad] }), // 高階薪資刻意較低
  ),
  albert_darkforge: stages(
    profile(5, 1, 3, 1, { hp: 150, wage: 12 }),
    profile(7, 2, 5, 1, { hp: 220, wage: 20 }),
    profile(10, 2, 8, 2, { hp: 320, wage: 35, professions: ['demo_fighter', 'demo_knight'] }),
  ),
  riley_swiftfoot: stages(
    profile(1, 1, 5, 3, { shop: [buySkill(10)], professions: ['demo_ranger'], combat: [quickShot] }),
    profile(2, 2, 7, 5, { shop: [buySkill(20)], professions: ['demo_ranger'], hp: 140, wage: 16, combat: [quickShot] }),
    profile(3, 3, 10, 8, { shop: [buySkill(30)], professions: ['demo_ranger'], hp: 200, wage: 28, combat: [quickShot] }),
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
      profile(1, 3, 1, 4, { shop: [sellSkill(60, ['product'])], professions: ['demo_mage'] }),
      profile(2, 5, 2, 6, { shop: [sellSkill(90, ['product'])], professions: ['demo_mage'], hp: 150 }),
      profile(3, 8, 3, 10, { shop: [sellSkill(150, ['product']), buySkill(80)], professions: ['demo_mage'], hp: 220 }), // 刻意超過上限，用來驗證封頂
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

const consumables: Record<string, ConsumableDef> = {
  healing_potion: {
    trigger: { type: 'hpBelow', defaultPercent: 50, minPercent: 10, maxPercent: 90 },
    durationMs: null,
    cooldownMs: 10_000,
    effects: [{ kind: 'healPercent', value: 30 }],
  },
  attack_scroll: {
    trigger: { type: 'dungeonStart' },
    durationMs: 20_000,
    cooldownMs: 0,
    effects: [
      { kind: 'stat', target: 'self', stat: 'physicalDamage', value: 50 },
      { kind: 'stat', target: 'self', stat: 'magicDamage', value: 50 },
    ],
  },
  mushroom: {
    trigger: { type: 'ready' },
    durationMs: 10_000,
    cooldownMs: 15_000,
    effects: [{ kind: 'stat', target: 'self', stat: 'attackSpeed', value: 25 }],
  },
};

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
  consumable: consumables[id] ?? null,
}));

const artifacts: ArtifactDef[] = [
  {
    id: 'demo_artifact_a',
    name: '測試神器甲',
    description: '測試用商業型神器。',
    clue: '測試工具頁可取得',
    kind: 'commercial',
    effects: [{ kind: 'output', value: 25, filter: { itemIds: [], tags: ['material'] } }],
  },
  {
    id: 'demo_artifact_b',
    name: '測試神器乙',
    description: '測試用商業型神器，提高速度但減少經驗。',
    clue: '測試工具頁可取得',
    kind: 'commercial',
    effects: [{ kind: 'speed', value: 50 }, { kind: 'exp', value: -20 }],
  },
  {
    id: 'demo_artifact_c',
    name: '測試神器丙',
    description: '測試用戰鬥型神器。',
    clue: '測試地牢首次通關獎勵',
    kind: 'combat',
    skills: [
      {
        id: 'opening',
        name: '開場強化',
        trigger: 'dungeonStart',
        durationMs: 20_000,
        cooldownMs: 0,
        effects: [{ effect: { kind: 'stat', target: 'self', stat: 'physicalDamage', value: 100 } }],
      },
    ],
  },
  {
    id: 'demo_artifact_d',
    name: '測試神器丁',
    description: '測試用戰鬥型神器，掉落增加但防禦降低。',
    clue: '測試特殊地牢的魔物可能掉落',
    kind: 'combat',
    skills: [
      passive('greed', '貪婪', [
        { effect: { kind: 'dropChance', value: 50, filter: null } },
        { effect: { kind: 'dropQuantity', value: 50, filter: { itemIds: [], tags: ['material'] } } },
        { effect: { kind: 'stat', target: 'self', stat: 'physicalDefense', value: -50 } },
      ]),
    ],
  },
];

const monsterSpecies: MonsterSpeciesDef[] = [
  {
    id: 'demo_slime',
    name: '測試史萊姆',
    base: { hp: 120, physicalDamage: 12, magicDamage: 0, physicalDefense: 5, magicDefense: 0, critRatePercent: 0, regeneration: 0, attackIntervalMs: 4000, exp: 15, drops: [{ itemId: 'slime_gel', count: 1, chancePercent: 60 }] },
  },
  {
    id: 'demo_beast',
    name: '測試野獸',
    base: { physicalDamage: 20, magicDamage: 0, physicalDefense: 10, magicDefense: 10, critRatePercent: 10, regeneration: 0, attackIntervalMs: 3000, drops: [{ itemId: 'wolf_fang', count: 1, chancePercent: 50 }, { itemId: 'leather', count: 1, chancePercent: 40 }] },
  },
];
const monsters: MonsterDef[] = [
  { id: 'demo_slime_green', name: '測試綠史萊姆', speciesId: 'demo_slime', overrides: {} },
  { id: 'demo_slime_blue', name: '測試藍史萊姆', speciesId: 'demo_slime', overrides: { hp: 160, magicDamage: 8, exp: 20 } },
  { id: 'demo_wolf', name: '測試狼', speciesId: 'demo_beast', overrides: { hp: 220, exp: 40 } },
  {
    id: 'demo_skeleton_king',
    name: '測試骷髏王',
    speciesId: null,
    overrides: {
      hp: 700,
      physicalDamage: 30,
      magicDamage: 15,
      physicalDefense: 20,
      magicDefense: 20,
      critRatePercent: 15,
      regeneration: 5,
      attackIntervalMs: 5000,
      exp: 200,
      skills: [
        { id: 'fury', name: '狂怒', trigger: 'crit', durationMs: 8000, cooldownMs: 20_000, effects: [{ effect: { kind: 'stat', target: 'self', stat: 'attackSpeed', value: 50 } }] },
      ],
      drops: [{ itemId: 'bone_shard', count: 3, chancePercent: 100 }, { artifactId: 'demo_artifact_d', chancePercent: 10 }],
    },
  },
];

const noReward = { gold: 0, exp: 0, items: [] };
const dungeons: DungeonDef[] = [
  {
    id: 'demo_dungeon',
    name: '測試地牢',
    kind: 'normal',
    collectionGp: null,
    description: '測試用一般地牢。',
    clue: '測試工具頁',
    battle: {
      monsterIds: ['demo_slime_green', 'demo_slime_blue', 'demo_wolf'],
      timeLimitMs: 180_000,
      unlockCondition: null,
      clearReward: { gold: 60, exp: 50, items: [], drops: [{ itemId: 'herb', count: 1, chancePercent: 30 }] },
      firstClearReward: { gold: 200, exp: 0, items: [{ itemId: 'healing_potion', count: 5 }], artifactIds: ['demo_artifact_c'] },
    },
  },
  {
    id: 'demo_special_dungeon',
    name: '測試特殊地牢',
    kind: 'special',
    collectionGp: 50,
    description: '測試用特殊地牢。',
    clue: '在戰鬥頁通關',
    battle: {
      monsterIds: ['demo_wolf', 'demo_skeleton_king'],
      timeLimitMs: 300_000,
      unlockCondition: { type: 'dungeonCleared', dungeonId: 'demo_dungeon' },
      clearReward: { gold: 120, exp: 100, items: [{ itemId: 'attack_scroll', count: 1 }], drops: [] },
      firstClearReward: { gold: 500, exp: 0, items: [], artifactIds: [] },
    },
  },
  // GP 刻意設高，方便測試高等級擴建。
  {
    id: 'demo_special_dungeon_b',
    name: '測試特殊地牢乙',
    kind: 'special',
    collectionGp: 1500,
    description: '測試用特殊地牢，時限極短，用來驗證超時失敗。',
    clue: '測試工具頁可標記突破',
    battle: {
      monsterIds: ['demo_skeleton_king'],
      timeLimitMs: 15_000,
      unlockCondition: null,
      clearReward: { ...noReward, drops: [] },
      firstClearReward: { ...noReward, artifactIds: [] },
    },
  },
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
  monsterSpecies: byId(monsterSpecies),
  monsters: byId(monsters),
  professions: byId(professions),
  guildUpgrades,
  commercialActions: byId(commercialActions),
  initialAdventurerIds: formalContent.initialAdventurerIds,
};
