import type { ParamSet } from '../../domain/params';

const HOUR_MS = 3_600_000;

/** V0.2 規格參數。待決項目一律為 null，請勿在此填入測試值（測試值放 data/demo）。 */
export const formalParams: ParamSet = {
  initialGold: { value: null, status: 'undecided', spec: '§14', label: '初始金幣' },
  guildLevelThresholds: { value: null, status: 'undecided', spec: '§7.2', label: '公會等級累積 GP 門檻' },

  gpPerItem: { value: 1, status: 'decided', spec: '§7.1', label: '一般物品首次入庫 GP' },
  gpPerAdventurerStage: { value: { N: 10, E: 30, L: 60 }, status: 'provisional', spec: '§7.1', label: '冒險者 N／E／L GP' },
  gpPerArtifact: { value: 100, status: 'provisional', spec: '§7.1', label: '神器首次取得 GP' },

  promotionExpCost: { value: { E: 100_000, L: 900_000 }, status: 'decided', spec: '§4.1', label: '升階 EXP 消耗' },
  expPoolCapacities: { value: [1_000_000, 2_000_000, 5_000_000], status: 'provisional', spec: '§4.3', label: '經驗池容量' },

  warehouseInitialSlots: { value: 20, status: 'provisional', spec: '§9.1', label: '倉庫初始格數' },
  warehouseExpansionFirstCost: { value: null, status: 'undecided', spec: '§9.5', label: '倉庫首次擴建費用' },
  warehouseExpansionCostStep: { value: null, status: 'undecided', spec: '§9.5', label: '倉庫擴建固定增額' },
  warehouseExpansionRequiredLevel: { value: null, status: 'undecided', spec: '§7.4', label: '倉庫擴建公會等級前置' },
  lootBufferSlots: { value: 5, status: 'decided', spec: '§9.3', label: '戰利品暫存區格數' },

  combatPartySizes: { value: [3, 4, 5, 6], status: 'decided', spec: '§2.2', label: '戰鬥隊伍人數' },
  commercialSlotCounts: { value: [1, 2, 3], status: 'decided', spec: '§2.2', label: '商業行動欄位' },
  commercialCrewSizes: { value: [1, 2, 3], status: 'decided', spec: '§2.2', label: '每項商業行動人數（共用）' },
  artifactSlotsPerAction: { value: 2, status: 'decided', spec: '§5.1', label: '每項行動神器上限' },
  commercialSpeedPerPoint: { value: null, status: 'undecided', spec: '§6.5', label: '每點屬性的生產速度加成' },
  tavernOfferSizes: { value: [3, 4, 5], status: 'decided', spec: '§8.2', label: '酒館名單容量' },

  shopPrepMs: { value: HOUR_MS, status: 'decided', spec: '§10.2', label: '商店駐派準備時間（毫秒）' },
  buyPriceMultiplier: { value: 5, status: 'provisional', spec: '§10.1', label: '統一購入倍率' },
};
