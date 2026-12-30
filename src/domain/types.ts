import type { GameConfig, ParamSet } from './params';

// ───────────── 資料定義（靜態內容） ─────────────

export const STAGES = ['N', 'E', 'L'] as const;
export type Stage = (typeof STAGES)[number];

export const ATTRIBUTES = ['strength', 'intellect', 'skill', 'charm'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

/** 用明確型別描述條件，資料檔不得夾帶可執行文字（§12.2）。 */
export type Condition =
  | { type: 'guildLevel'; level: number }
  | { type: 'hasAdventurer'; adventurerId: string }
  | { type: 'dungeonCleared'; dungeonId: string }
  | { type: 'collected'; nodeId: NodeId }
  | { type: 'all'; conditions: readonly Condition[] }
  | { type: 'any'; conditions: readonly Condition[] };

export interface StageProfile {
  /** 原始四維，各為 0～attributeMax 的整數；商業直接使用，不經職業轉換（F-1）。 */
  attributes: Readonly<Record<Attribute, number>>;
  /** 獨立定義，不由四維換算；null = 尚未設計（M4 使用）。 */
  hp: number | null;
  /** 一個職業占 100%，兩個各占 50%；最多兩個（M4 使用）。 */
  professionIds: readonly string[];
  /** 僅在駐派商店且準備完成時生效（S-4）。 */
  shopSkills: readonly ShopSkill[];
  /** 尚未資料化的技能說明；戰鬥技能的型別待 M4。 */
  abilityNotes: readonly string[];
}

/** 商店技能；百分比為整數。filter 為 null 時適用全部物品，否則符合任一物品或標籤即適用。 */
export interface ShopSkill {
  kind: 'sellBonus' | 'buyDiscount';
  percent: number;
  filter: { itemIds: readonly string[]; tags: readonly ItemTag[] } | null;
}

export type CombatStat =
  | 'physicalDamage'
  | 'magicDamage'
  | 'physicalDefense'
  | 'magicDefense'
  | 'attackSpeed'
  | 'critRate'
  | 'regeneration';

/** 共用職業模板：每項四維轉為戰鬥能力的百分比，單項合計不超過 100（F-1；M4 使用）。 */
export interface ProfessionDef {
  id: string;
  name: string;
  conversionPercent: Readonly<Record<Attribute, Readonly<Partial<Record<CombatStat, number>>>>>;
}

export interface RecruitDef {
  /** tavern：進入酒館抽選；direct：達成條件後可直接加入。 */
  via: 'tavern' | 'direct';
  cost: number;
  /** 抽選權重，僅酒館使用。 */
  weight: number;
  condition: Condition | null;
}

export interface AdventurerDef {
  id: string;
  name: string;
  description: string | null;
  clue: string;
  /** null = 正式數值尚未設計。 */
  stages: Readonly<Record<Stage, StageProfile>> | null;
  /** null = 不透過招募取得（例如開場加入）。 */
  recruit: RecruitDef | null;
}

export type ItemTag = 'material' | 'product' | 'consumable' | 'special';

export interface ItemDef {
  id: string;
  name: string;
  tags: readonly ItemTag[];
  description: string;
  clue: string;
  baseSellPrice: number | null;
  sellable: boolean;
  buyable: boolean;
  buyCondition: Condition | null;
  /** 魔物專屬材料：只能由戰鬥取得，不可購買或由商業產出（S-5）。 */
  monsterOnly: boolean;
}

export interface ArtifactDef {
  id: string;
  name: string;
  description: string;
  clue: string;
}

export interface DungeonDef {
  id: string;
  name: string;
  kind: 'normal' | 'special';
  /** 僅特殊地牢會登錄圖鑑並提供 GP，各地牢個別設定。 */
  collectionGp: number | null;
  description: string;
  clue: string;
}

export type CommercialType = 'mining' | 'gathering' | 'smithing';

/** 商業行動的「種類」；type 為其所屬「類型」（§6.1）。 */
export interface CommercialActionDef {
  id: string;
  type: CommercialType;
  name: string;
  primaryStat: Attribute;
  baseDurationMs: number;
  /** 可為空；同一物品不可重複列出。 */
  inputs: readonly ItemStack[];
  outputs: readonly ItemStack[];
  exp: number;
  unlockCondition: Condition | null;
}

/** 除倉庫外的公會擴建；倉庫另採無限線性擴建（G-6）。 */
export type GuildUpgradeTrack = Exclude<keyof UpgradeCounts, 'warehouse'>;

export interface UpgradeCost {
  gold: number;
  items: readonly ItemStack[];
}

export interface GuildUpgradeDef {
  id: GuildUpgradeTrack;
  name: string;
  /** 依序購買；cost 為 null 代表成本尚未議定，不可購買。 */
  steps: readonly { requiredLevel: number; cost: UpgradeCost | null }[];
}

export interface ContentPack {
  /** 同時作為存檔槽名稱，使測試存檔與正式存檔互不污染。 */
  id: 'formal' | 'demo';
  params: ParamSet;
  config: GameConfig;
  adventurers: ReadonlyMap<string, AdventurerDef>;
  items: ReadonlyMap<string, ItemDef>;
  artifacts: ReadonlyMap<string, ArtifactDef>;
  dungeons: ReadonlyMap<string, DungeonDef>;
  professions: ReadonlyMap<string, ProfessionDef>;
  guildUpgrades: ReadonlyMap<GuildUpgradeTrack, GuildUpgradeDef>;
  commercialActions: ReadonlyMap<string, CommercialActionDef>;
  initialAdventurerIds: readonly string[];
}

// ───────────── 遊戲狀態（會存檔） ─────────────

/** 單一欄位的聯集型別，從結構上保證同一人不會同時參與兩項活動（§2.1）。 */
export type Assignment =
  | { kind: 'idle' }
  | { kind: 'combat' }
  | { kind: 'commercial'; slot: number }
  | { kind: 'shop' };

export interface AdventurerState {
  stage: Stage;
  assignment: Assignment;
}

export interface ItemStack {
  itemId: string;
  count: number;
}

export type CommercialPhase =
  | {
      kind: 'producing';
      startedAt: number;
      endsAt: number;
      /** 本週期已扣除的材料；中止時全額退還。 */
      reserved: ItemStack[];
      /** 開始當下鎖定的產出與能力，升階或資料調整不影響本週期（§4.2、§6.5）。 */
      outputs: ItemStack[];
      exp: number;
      statTotal: number;
      crewStages: Record<string, Stage>;
    }
  | { kind: 'waiting-space'; since: number; outputs: ItemStack[]; exp: number }
  /** unavailable：行動資料或必要參數不存在，無法開始新週期。 */
  | { kind: 'waiting-start'; since: number; reason: 'materials' | 'unavailable' };

export interface CommercialCrew {
  adventurerIds: string[];
  artifactIds: string[];
}

export interface CommercialAction extends CommercialCrew {
  /** 從 0 起算的欄位編號，同時是同時間事件的處理順序。 */
  slot: number;
  actionId: string;
  phase: CommercialPhase;
  /** 下一週期起採用的新配置；沒有變更時為 null（B-3f）。 */
  pending: CommercialCrew | null;
}

/** 商店駐派；readyAt 之前角色技能不生效，但仍可正常買賣。 */
export interface ShopStation {
  adventurerId: string;
  assignedAt: number;
  readyAt: number;
}

export interface TavernState {
  /** 欄位內容；null 為空位。長度可小於名單容量，不足的部分視為空位（T-5）。 */
  offers: (string | null)[];
  /** 開局的一次免費名單是否已產生（T-3）。 */
  initialized: boolean;
}

export type NodeId =
  | `item:${string}`
  | `adventurer:${string}:${Stage}`
  | `artifact:${string}`
  | `dungeon:${string}`;

/** 登錄當下的 GP 一併記錄，之後調整暫定點數不會回溯改動玩家已取得的 GP。 */
export interface CollectionEntry {
  gp: number;
  at: number;
}

/** 已完成的擴建次數；實際效果由 GameConfig 換算。 */
export interface UpgradeCounts {
  warehouse: number;
  expPool: number;
  combatParty: number;
  combatConsumables: number;
  commercialSlots: number;
  commercialCrew: number;
  tavernOffers: number;
  tavernDiscount: number;
  shopStation: number;
}

export type RngState = [number, number, number, number];

export interface GameState {
  createdAt: number;
  /** 邏輯上已結算到的時間；只會前進，不會倒退。 */
  lastSimulatedAt: number;
  gold: number;
  expPool: number;
  guildGp: number;
  upgrades: UpgradeCounts;
  adventurers: Record<string, AdventurerState>;
  /** 正式倉庫：物品 id → 數量（必為正整數，歸零即移除鍵值以釋出格數）。 */
  warehouse: Record<string, number>;
  /** 戰利品暫存區（M4 啟用）；不屬於正式持有。 */
  lootBuffer: ItemStack[];
  artifacts: string[];
  /** 進行中的商業行動，依 slot 遞增排序。 */
  commercial: CommercialAction[];
  shop: ShopStation | null;
  tavern: TavernState;
  dungeonClears: Record<string, number>;
  collection: Record<string, CollectionEntry>;
  rng: RngState;
}

// ───────────── 指令結果 ─────────────

export type RuleErrorCode =
  | 'invalid_quantity'
  | 'unknown_id'
  | 'warehouse_full'
  | 'insufficient_items'
  | 'insufficient_gold'
  | 'already_owned'
  | 'not_configured'
  | 'guild_level_too_low'
  | 'demo_only'
  | 'not_ready'
  | 'slot_unavailable'
  | 'slot_busy'
  | 'slot_empty'
  | 'action_running'
  | 'locked'
  | 'invalid_crew'
  | 'adventurer_busy'
  | 'invalid_artifacts'
  | 'artifact_busy'
  | 'pending_output'
  | 'refund_blocked'
  | 'stale_request'
  | 'insufficient_exp'
  | 'max_stage'
  | 'max_tier'
  | 'not_unlocked'
  | 'not_sellable'
  | 'not_buyable'
  | 'price_changed'
  | 'no_candidates'
  | 'not_offered';

export type Result<T = void> =
  | { ok: true; value: T }
  | { ok: false; error: RuleErrorCode };

export const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
export const fail = (error: RuleErrorCode): { ok: false; error: RuleErrorCode } => ({ ok: false, error });

export type GameEvent =
  | { type: 'collected'; nodeId: NodeId; gp: number }
  | { type: 'guildLevelUp'; from: number; to: number }
  | { type: 'commercialSettled'; actionId: string; expGained: number; expWasted: number };

/**
 * 一次原子交易的上下文。規則函式直接修改 draft；
 * 失敗時整份 draft 會被丟棄（見 state/commands.ts），因此不會留下半套結果。
 */
export interface Tx {
  draft: GameState;
  content: ContentPack;
  events: GameEvent[];
}
