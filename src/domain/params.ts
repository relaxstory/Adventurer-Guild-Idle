/**
 * 可調整參數。每個參數都帶有規格狀態，讓「已定案／暫定／待決／測試值」在程式與 UI 中都看得出來。
 * 規則程式一律讀取 GameConfig，不得在規則內寫死數字。
 */
export type ParamStatus =
  | 'decided' // 規格已定案
  | 'provisional' // 規格暫定，可調整
  | 'engineering' // 規格未定的技術細節，採可測試的實作預設，待確認
  | 'undecided' // 規格待決：正式資料必須保持 null
  | 'demo'; // 測試資料覆寫，不是正式規則

export interface Param<T> {
  readonly value: T;
  readonly status: ParamStatus;
  /** V0.2 規格章節 */
  readonly spec: string;
  readonly label: string;
}

type Stage = 'N' | 'E' | 'L';

/** 遊戲規則使用的純數值設定。null 代表規格尚未定案，相關功能必須回報「尚未設定」而非自行假設。 */
export interface GameConfig {
  initialGold: number;
  /** Lv.1 → Lv.2 需新增的 GP；之後每級的新增需求 = ceil(上一級 × growth)。 */
  guildLevelBaseGp: number;
  guildLevelGrowth: number;
  guildMaxLevel: number;

  gpPerItem: number;
  gpPerAdventurerStage: Readonly<Record<Stage, number>>;
  gpPerArtifact: number;

  promotionExpCost: Readonly<Record<'E' | 'L', number>>;
  expPoolCapacities: readonly number[];

  warehouseInitialSlots: number;
  warehouseExpansionFirstCost: number;
  warehouseExpansionCostStep: number;
  lootBufferSlots: number;

  combatPartySizes: readonly number[];
  commercialSlotCounts: readonly number[];
  commercialCrewSizes: readonly number[];
  artifactSlotsPerAction: number;
  /** 對應屬性每 1 點提供的速度加成（0.1 = +10%）。 */
  commercialSpeedPerPoint: number;
  /** 各角色各階段單項原始四維的上限（整數）。 */
  attributeMax: number;
  /** 戰鬥消耗品種類欄位。 */
  consumableSlotCounts: readonly number[];
  tavernOfferSizes: readonly number[];

  shopPrepMs: number;
  buyPriceMultiplier: number;
  /** 以下百分比皆為整數（100 = 100%），避免浮點誤差影響取整。 */
  sellBonusCapPercent: number;
  buyDiscountCapPercent: number;

  tavernRefreshCost: number;
  /** 依減免擴建次數取值；直接以基礎費計算，不累乘。 */
  tavernDiscountPercents: readonly number[];
  tavernMinRefreshCost: number;

  /** 以下為每 1 點有效戰鬥能力（職業換算後）的效果（F-2）。 */
  combatDamagePerPoint: number;
  combatDefensePerPoint: number;
  combatSpeedPercentPerPoint: number;
  combatCritPercentPerPoint: number;
  combatRegenPerPoint: number;
  combatAttackIntervalMs: number;
  combatBaseCritPercent: number;
  combatCritDamagePercent: number;
  combatRegenIntervalMs: number;
  combatDefenseConstant: number;
  combatMinDamage: number;
  /** 戰鬥攻速與商業速度共用：減速後的最低速度（%），避免為零或負值。 */
  minSpeedPercent: number;
  /** 單輪戰鬥紀錄保留的事件數；超過時省略較早的事件。 */
  battleLogLimit: number;
}

export type ParamSet = { readonly [K in keyof GameConfig]: Param<GameConfig[K]> };

export function resolveConfig(params: ParamSet): GameConfig {
  return Object.fromEntries(
    Object.entries(params).map(([key, param]) => [key, param.value]),
  ) as unknown as GameConfig;
}

/** 以測試值覆寫參數；被覆寫者一律標記為 demo，避免被誤認為正式規則。 */
export function overrideParams(base: ParamSet, values: Partial<GameConfig>): ParamSet {
  const next: Record<string, Param<unknown>> = { ...base };
  for (const [key, value] of Object.entries(values)) {
    next[key] = { ...base[key as keyof GameConfig], value, status: 'demo' };
  }
  return next as unknown as ParamSet;
}
