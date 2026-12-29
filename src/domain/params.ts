/**
 * 可調整參數。每個參數都帶有規格狀態，讓「已定案／暫定／待決／測試值」在程式與 UI 中都看得出來。
 * 規則程式一律讀取 GameConfig，不得在規則內寫死數字。
 */
export type ParamStatus =
  | 'decided' // 規格已定案
  | 'provisional' // 規格暫定，可調整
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
  initialGold: number | null;
  /** 第 n 個元素為升至 Lv.(n+2) 所需的累積 GP；必須嚴格遞增。 */
  guildLevelThresholds: readonly number[] | null;

  gpPerItem: number;
  gpPerAdventurerStage: Readonly<Record<Stage, number>>;
  gpPerArtifact: number;

  promotionExpCost: Readonly<Record<'E' | 'L', number>>;
  expPoolCapacities: readonly number[];

  warehouseInitialSlots: number;
  warehouseExpansionFirstCost: number | null;
  warehouseExpansionCostStep: number | null;
  /** null = 是否設等級前置仍待確認，目前不設限。 */
  warehouseExpansionRequiredLevel: number | null;
  lootBufferSlots: number;

  combatPartySizes: readonly number[];
  commercialSlotCounts: readonly number[];
  commercialCrewSizes: readonly number[];
  artifactSlotsPerAction: number;
  /** 對應屬性每 1 點提供的速度加成（0.1 = +10%）。 */
  commercialSpeedPerPoint: number | null;
  tavernOfferSizes: readonly number[];

  shopPrepMs: number;
  buyPriceMultiplier: number;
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
