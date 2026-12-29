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
  attributes: Readonly<Record<Attribute, number>>;
  /** 戰鬥數值與技能效果的型別待 M4 及正式設計，目前只保留說明文字。 */
  abilityNotes: readonly string[];
}

export interface AdventurerDef {
  id: string;
  name: string;
  description: string | null;
  clue: string;
  /** null = 正式數值尚未設計。 */
  stages: Readonly<Record<Stage, StageProfile>> | null;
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

export interface ContentPack {
  /** 同時作為存檔槽名稱，使測試存檔與正式存檔互不污染。 */
  id: 'formal' | 'demo';
  params: ParamSet;
  config: GameConfig;
  adventurers: ReadonlyMap<string, AdventurerDef>;
  items: ReadonlyMap<string, ItemDef>;
  artifacts: ReadonlyMap<string, ArtifactDef>;
  dungeons: ReadonlyMap<string, DungeonDef>;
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

export interface CommercialAction {
  /** 從 0 起算的欄位編號，同時是同時間事件的處理順序。 */
  slot: number;
  actionId: string;
  adventurerIds: string[];
  artifactIds: string[];
  phase: CommercialPhase;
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
  | 'refund_blocked';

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
