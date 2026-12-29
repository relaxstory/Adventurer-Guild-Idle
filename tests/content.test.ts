import { describe, expect, it } from 'vitest';
import { formalParams } from '../src/data/formal/params';
import { selectContent } from '../src/data';
import { validateContent } from '../src/domain/validateContent';
import { demoContent, formalContent, withConfig } from './helpers';

describe('資料包', () => {
  it.each([formalContent, demoContent])('$id 通過一致性檢查', (content) => {
    expect(validateContent(content)).toEqual([]);
  });

  it('檢查能抓出錯誤資料', () => {
    const item = { ...demoContent.items.get('iron_ore')!, id: 'Bad Id', tags: [], baseSellPrice: -1 };
    const broken = { ...withConfig({ guildLevelThresholds: [50, 50] }), items: new Map([['x', item]]), initialAdventurerIds: ['ghost'] };
    expect(validateContent(broken).length).toBeGreaterThanOrEqual(6);
  });

  it('只有 formal 模式載入正式資料', () => {
    expect(selectContent('formal').id).toBe('formal');
    expect(selectContent('production').id).toBe('demo');
  });
});

describe('規格狀態邊界（§0.4、§14）', () => {
  it('正式資料不含測試內容：待決參數為 null，角色能力未填', () => {
    const undecided = Object.entries(formalParams).filter(([, p]) => p.status === 'undecided');
    expect(undecided.map(([k]) => k).toSorted()).toEqual([
      'commercialSpeedPerPoint',
      'guildLevelThresholds',
      'initialGold',
      'warehouseExpansionCostStep',
      'warehouseExpansionFirstCost',
      'warehouseExpansionRequiredLevel',
    ]);
    expect(undecided.every(([, p]) => p.value === null)).toBe(true);
    expect([...formalContent.adventurers.values()].every((a) => a.stages === null)).toBe(true);
    expect(formalContent.items.size + formalContent.artifacts.size + formalContent.dungeons.size + formalContent.commercialActions.size).toBe(0);
  });

  it('測試資料只覆寫待決參數，且皆標記為 demo', () => {
    for (const [key, param] of Object.entries(demoContent.params)) {
      const formal = formalParams[key as keyof typeof formalParams];
      if (param.status === 'demo') expect(formal.status).toBe('undecided');
      else expect(param).toEqual(formal);
    }
  });

  it('已定案與暫定數值與規格一致', () => {
    const { config } = formalContent;
    expect(config).toMatchObject({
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
    });
  });
});
