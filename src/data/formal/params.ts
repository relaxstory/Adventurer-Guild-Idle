import type { ParamSet } from '../../domain/params';

const HOUR_MS = 3_600_000;

/**
 * 規格 V0.2 與「M2 規則修正暨 M3 開發交接」、「M4 戰鬥系統開發規格」（spec 欄的 G／S／T／B／F 編號）的參數。
 * 待決項目一律為 null，請勿在此填入測試值（測試值放 data/demo）。
 */
export const formalParams: ParamSet = {
  initialGold: { value: 1000, status: 'provisional', spec: 'G-1', label: '初始金幣' },
  guildLevelBaseGp: { value: 100, status: 'decided', spec: 'G-2', label: '首次升級新增 GP' },
  guildLevelGrowth: { value: 1.5, status: 'decided', spec: 'G-2', label: '每級新增 GP 倍率' },
  guildMaxLevel: { value: 7, status: 'decided', spec: 'G-2', label: '公會最高等級' },

  gpPerItem: { value: 1, status: 'decided', spec: '§7.1', label: '一般物品首次入庫 GP' },
  gpPerAdventurerStage: { value: { N: 10, E: 30, L: 60 }, status: 'decided', spec: 'G-3', label: '冒險者 N／E／L GP' },
  gpPerArtifact: { value: 100, status: 'decided', spec: 'G-3', label: '神器首次取得 GP' },

  promotionExpCost: { value: { E: 100_000, L: 900_000 }, status: 'decided', spec: '§4.1', label: '升階 EXP 消耗' },
  expPoolCapacities: { value: [1_000_000, 2_000_000, 5_000_000], status: 'decided', spec: 'G-5', label: '經驗池容量' },

  warehouseInitialSlots: { value: 20, status: 'decided', spec: 'G-6', label: '倉庫初始格數' },
  warehouseExpansionFirstCost: { value: 500, status: 'decided', spec: 'G-6', label: '倉庫首次擴建費用' },
  warehouseExpansionCostStep: { value: 100, status: 'decided', spec: 'G-6', label: '倉庫擴建固定增額' },
  lootBufferSlots: { value: 5, status: 'decided', spec: '§9.3', label: '戰利品暫存區格數' },

  combatPartySizes: { value: [3, 4, 5, 6], status: 'decided', spec: '§2.2', label: '戰鬥隊伍人數' },
  commercialSlotCounts: { value: [1, 2, 3], status: 'decided', spec: '§2.2', label: '商業行動欄位' },
  commercialCrewSizes: { value: [1, 2, 3], status: 'decided', spec: '§2.2', label: '每項商業行動人數（共用）' },
  artifactSlotsPerAction: { value: 2, status: 'decided', spec: '§5.1', label: '每項行動神器上限' },
  commercialSpeedPerPoint: { value: 0.1, status: 'decided', spec: 'B-1', label: '每點屬性的生產速度加成' },
  attributeMax: { value: 10, status: 'decided', spec: 'B-1', label: '單項四維上限' },
  consumableSlotCounts: { value: [1, 2, 3], status: 'decided', spec: 'G-4', label: '戰鬥消耗品種類欄位' },
  tavernOfferSizes: { value: [3, 4, 5], status: 'decided', spec: '§8.2', label: '酒館名單容量' },

  shopPrepMs: { value: HOUR_MS, status: 'decided', spec: '§10.2', label: '商店駐派準備時間（毫秒）' },
  buyPriceMultiplier: { value: 5, status: 'provisional', spec: 'S-1', label: '統一購入倍率' },
  sellBonusCapPercent: { value: 100, status: 'decided', spec: 'S-2', label: '售價加成上限（%）' },
  buyDiscountCapPercent: { value: 50, status: 'decided', spec: 'S-2', label: '買價減免上限（%）' },

  tavernRefreshCost: { value: 100, status: 'decided', spec: 'T-1', label: '酒館刷新基礎費' },
  tavernDiscountPercents: { value: [0, 20, 40, 60], status: 'decided', spec: 'T-2', label: '酒館刷新減免（%）' },
  tavernMinRefreshCost: { value: 1, status: 'decided', spec: 'T-2', label: '酒館刷新最低費用' },

  combatDamagePerPoint: { value: 10, status: 'decided', spec: 'F-2', label: '每點傷害能力的傷害' },
  combatDefensePerPoint: { value: 2, status: 'decided', spec: 'F-2', label: '每點防禦能力的防禦' },
  combatSpeedPercentPerPoint: { value: 5, status: 'decided', spec: 'F-2', label: '每點攻速能力的加成（%）' },
  combatCritPercentPerPoint: { value: 0.5, status: 'decided', spec: 'F-2', label: '每點爆擊能力的爆擊率（%）' },
  combatRegenPerPoint: { value: 10, status: 'decided', spec: 'F-2', label: '每點回復能力的回復量' },
  combatAttackIntervalMs: { value: 5000, status: 'decided', spec: 'F-2', label: '隊伍基礎攻擊間隔（毫秒）' },
  combatBaseCritPercent: { value: 5, status: 'decided', spec: 'F-2', label: '基礎爆擊率（%）' },
  combatCritDamagePercent: { value: 200, status: 'decided', spec: 'F-2', label: '基礎爆擊傷害（%）' },
  combatRegenIntervalMs: { value: 5000, status: 'decided', spec: 'F-2', label: '生命回復間隔（毫秒）' },
  combatDefenseConstant: { value: 100, status: 'provisional', spec: 'F-2i', label: '防禦常數 K' },
  combatMinDamage: { value: 1, status: 'decided', spec: 'F-2r', label: '最低傷害' },
  minSpeedPercent: { value: 10, status: 'engineering', spec: 'M4 §10', label: '減速後的最低速度（%）' },
  battleLogLimit: { value: 1000, status: 'engineering', spec: 'M4 §10', label: '單輪戰鬥紀錄事件上限' },
};
