import { describe, expect, it } from 'vitest';
import { formalParams } from '../src/data/formal/params';
import { selectContent } from '../src/data';
import { overrideParams } from '../src/domain/params';
import type { ContentPack } from '../src/domain/types';
import { validateContent } from '../src/domain/validateContent';
import { demoContent, formalContent, withConfig } from './helpers';

describe('資料包', () => {
  it.each([formalContent, demoContent])('$id 通過一致性檢查', (content) => {
    expect(validateContent(content)).toEqual([]);
  });

  it('檢查能抓出錯誤資料', () => {
    const item = { ...demoContent.items.get('iron_ore')!, id: 'Bad Id', tags: [], baseSellPrice: -1 };
    const broken = { ...withConfig({ guildLevelBaseGp: 0 }), items: new Map([['x', item]]), initialAdventurerIds: ['ghost'] };
    expect(validateContent(broken).length).toBeGreaterThanOrEqual(6);
  });

  it('只有 formal 模式載入正式資料', () => {
    expect(selectContent('formal').id).toBe('formal');
    expect(selectContent('production').id).toBe('demo');
  });
});

describe('規格狀態邊界（§0.4、§14）', () => {
  it('正式資料不含測試內容：未議定的成本、能力與內容保持空白', () => {
    expect([...formalContent.guildUpgrades.values()].flatMap((u) => u.steps).every((step) => step.cost === null)).toBe(true);
    expect([...formalContent.adventurers.values()].every((a) => a.stages === null && a.recruit === null)).toBe(true);
    const { items, artifacts, dungeons, commercialActions, professions } = formalContent;
    expect([items, artifacts, dungeons, commercialActions, professions, formalContent.monsters].map((m) => m.size)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('只有初始金幣與買價倍率仍為暫定', () => {
    const byStatus = (status: string) => Object.entries(formalParams).filter(([, p]) => p.status === status).map(([k]) => k);
    expect(byStatus('provisional')).toEqual(['initialGold', 'buyPriceMultiplier', 'combatDefenseConstant']);
    expect(byStatus('engineering')).toEqual(['minSpeedPercent', 'battleLogLimit']);
    expect(byStatus('undecided')).toEqual([]);
  });

  it('測試資料沿用正式參數；覆寫值必定標記為 demo', () => {
    expect(demoContent.params).toBe(formalParams);
    const overridden = overrideParams(formalParams, { tavernRefreshCost: 1 });
    expect(overridden.tavernRefreshCost).toMatchObject({ value: 1, status: 'demo' });
    expect(validateContent({ ...formalContent, params: overridden })).toEqual(['正式資料不可含測試參數 tavernRefreshCost']);
  });

  it('擴建等級資格與議定表一致', () => {
    const levels = Object.fromEntries([...formalContent.guildUpgrades].map(([id, u]) => [id, u.steps.map((s) => s.requiredLevel)]));
    expect(levels).toEqual({
      combatParty: [2, 4, 6],
      commercialSlots: [2, 4],
      commercialCrew: [3, 5],
      tavernOffers: [2, 4],
      tavernDiscount: [3, 5, 7],
      expPool: [3, 5],
      shopStation: [2],
      combatConsumables: [3, 5],
    });
  });

  it('會擋下套利參數、超出範圍的四維、魔物材料販售與職業轉換超額', () => {
    const problems = (patch: Partial<ContentPack>) => validateContent({ ...demoContent, ...patch }).join();
    expect(problems(withConfig({ buyPriceMultiplier: 3 }))).toContain('套利');
    expect(problems(withConfig({ attributeMax: 9 }))).toContain('四維');
    const fang = demoContent.items.get('wolf_fang')!;
    expect(problems({ items: new Map([...demoContent.items, [fang.id, { ...fang, buyable: true }]]) })).toContain('魔物專屬材料不可購買');
    const mining = demoContent.commercialActions.get('iron_mining')!;
    const bad = { ...mining, outputs: [{ itemId: 'wolf_fang', count: 1 }] };
    expect(problems({ commercialActions: new Map([[bad.id, bad]]) })).toContain('不可產出魔物專屬材料');
    const conversionPercent = { strength: { physicalDamage: 60, physicalDefense: 60 }, intellect: {}, skill: {}, charm: {} };
    expect(problems({ professions: new Map([['x', { id: 'x', name: '測試', conversionPercent }]]) })).toContain('轉換比例');
  });

  it('已定案與暫定數值與規格一致', () => {
    const { config } = formalContent;
    expect(config).toMatchObject({
      initialGold: 1000,
      gpPerItem: 1,
      gpPerAdventurerStage: { N: 10, E: 30, L: 60 },
      gpPerArtifact: 100,
      promotionExpCost: { E: 100_000, L: 900_000 },
      expPoolCapacities: [1_000_000, 2_000_000, 5_000_000],
      warehouseInitialSlots: 20,
      lootBufferSlots: 5,
      combatPartySizes: [3, 4, 5, 6],
      commercialSlotCounts: [1, 2, 3],
      commercialCrewSizes: [1, 2, 3],
      artifactSlotsPerAction: 2,
      tavernOfferSizes: [3, 4, 5],
      shopPrepMs: 3_600_000,
      buyPriceMultiplier: 5,
      warehouseExpansionFirstCost: 500,
      warehouseExpansionCostStep: 100,
      commercialSpeedPerPoint: 0.1,
      attributeMax: 10,
      sellBonusCapPercent: 100,
      buyDiscountCapPercent: 50,
      tavernRefreshCost: 100,
      tavernDiscountPercents: [0, 20, 40, 60],
    });
  });
});
