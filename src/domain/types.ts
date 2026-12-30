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
  /** 獨立定義，不由四維換算；null = 尚未設計，不可參與戰鬥。 */
  hp: number | null;
  /** 每輪地牢薪資，各階段獨立設定，高階不必更貴（F-8）；null = 尚未設計。 */
  wage: number | null;
  /** 一個職業占 100%，兩個各占 50%；最多兩個（F-1）。 */
  professionIds: readonly string[];
  /** 僅在駐派商店且準備完成時生效（S-4）。 */
  shopSkills: readonly ShopSkill[];
  combatSkills: readonly CombatSkill[];
  /** 不影響規則的補充說明。 */
  abilityNotes: readonly string[];
}

/** 商店技能；百分比為整數。filter 為 null 時適用全部物品，否則符合任一物品或標籤即適用。 */
export interface ShopSkill {
  kind: 'sellBonus' | 'buyDiscount';
  percent: number;
  filter: ItemFilter;
}

export type CombatStat =
  | 'physicalDamage'
  | 'magicDamage'
  | 'physicalDefense'
  | 'magicDefense'
  | 'attackSpeed'
  | 'critRate'
  | 'regeneration';

/** 共用職業模板：每項四維轉為戰鬥能力的百分比，單項合計不超過 100（F-1）。 */
export interface ProfessionDef {
  id: string;
  name: string;
  conversionPercent: Readonly<Record<Attribute, Readonly<Partial<Record<CombatStat, number>>>>>;
}

// ── 效果（F-9）：技能、神器、消耗品與魔物能力共用 ──

export type DamageType = 'physical' | 'magic';

/** 可被百分比調整的戰鬥能力；critRate 與 critDamage 的數值為百分點。 */
export type CombatStatKey =
  | 'maxHp'
  | 'physicalDamage'
  | 'magicDamage'
  | 'physicalDefense'
  | 'magicDefense'
  | 'attackSpeed'
  | 'critRate'
  | 'critDamage'
  | 'regeneration';

/** null 代表全部適用；否則符合任一物品或標籤即適用。 */
export type ItemFilter = { itemIds: readonly string[]; tags: readonly ItemTag[] } | null;

/** value 皆為百分比或數值，可為負。同類效果一律相加（F-9b）。 */
export type CombatEffect =
  | { kind: 'stat'; target: 'self' | 'opponent'; stat: CombatStatKey; value: number }
  /** 直接指定爆擊率（%），取代一般計算。 */
  | { kind: 'fixedCritRate'; target: 'self' | 'opponent'; value: number }
  | { kind: 'immunity'; target: 'self' | 'opponent'; damage: DamageType }
  /** 立即回復固定生命，或最大生命的百分比。 */
  | { kind: 'heal' | 'healPercent'; value: number }
  /** 掉落機率為相對加成（F-9e）；數量的小數部分轉為額外 1 個的機率（F-9f）。 */
  | { kind: 'dropChance' | 'dropQuantity'; value: number; filter: ItemFilter }
  /** 地牢金幣、EXP 收益與薪資；薪資只計入常駐效果。 */
  | { kind: 'goldGain' | 'expGain' | 'wage'; value: number };

export type SkillTrigger = 'passive' | 'dungeonStart' | 'monsterStart' | 'attack' | 'crit' | 'kill';

export interface SkillEffect {
  effect: CombatEffect;
  /** 角色技能可依任一原始四維增加數值；吟遊詩人可用魅力（F-1）。 */
  scale?: { attribute: Attribute; perPoint: number };
}

export interface CombatSkill {
  id: string;
  name: string;
  trigger: SkillTrigger;
  /** 觸發後的持續時間；null 為持續到本輪結束。常駐效果固定為 null。 */
  durationMs: number | null;
  cooldownMs: number;
  effects: readonly SkillEffect[];
}

/** 商業型神器效果；speed 與屬性加成相加（B-2），output 的小數部分隨機取整（F-9f）。 */
export type CommercialEffect =
  | { kind: 'speed' | 'exp'; value: number }
  | { kind: 'output'; value: number; filter: ItemFilter };

export type ConsumableTrigger =
  | { type: 'dungeonStart' | 'monsterStart' }
  /** 生命百分比低於或等於門檻；玩家可在 min～max 間調整。 */
  | { type: 'hpBelow'; defaultPercent: number; minPercent: number; maxPercent: number }
  /** 冷卻完成即使用。 */
  | { type: 'ready' };

export interface ConsumableDef {
  trigger: ConsumableTrigger;
  /** 持續效果的時間；null 代表只有立即效果。 */
  durationMs: number | null;
  cooldownMs: number;
  effects: readonly CombatEffect[];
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
  /** 魔物專屬材料：只能由戰鬥取得，不可購買或由商業產出；玩家仍可出售（S-5、§6.2）。 */
  monsterOnly: boolean;
  /** null = 不可配置於戰鬥。 */
  consumable: ConsumableDef | null;
}

/** 嚴格區分戰鬥型與商業型，沒有通用型（F-9g）。 */
export type ArtifactDef = {
  id: string;
  name: string;
  description: string;
  clue: string;
} & ({ kind: 'combat'; skills: readonly CombatSkill[] } | { kind: 'commercial'; effects: readonly CommercialEffect[] });

/** 每項獨立判定（F-12）；chancePercent 為 0～100，可含小數。 */
export type RandomDrop =
  | { itemId: string; count: number; chancePercent: number }
  | { artifactId: string; chancePercent: number };

/** 魔物直接定義戰鬥數值，不經四維或職業換算（F-2p）。 */
export interface MonsterProfile {
  hp: number;
  physicalDamage: number;
  magicDamage: number;
  physicalDefense: number;
  magicDefense: number;
  critRatePercent: number;
  regeneration: number;
  attackIntervalMs: number;
  /** 擊殺即得（F-7）。 */
  exp: number;
  skills: readonly CombatSkill[];
  drops: readonly RandomDrop[];
}

/** 種類模板：提供同種魔物的共用數值。 */
export interface MonsterSpeciesDef {
  id: string;
  name: string;
  base: Partial<MonsterProfile>;
}

/** 個別魔物；overrides 覆寫種類模板，兩者合併後必須完整。 */
export interface MonsterDef {
  id: string;
  name: string;
  speciesId: string | null;
  overrides: Partial<MonsterProfile>;
}

export interface FixedReward {
  gold: number;
  exp: number;
  items: readonly ItemStack[];
}

export interface DungeonBattle {
  /** 依序逐隻面對。 */
  monsterIds: readonly string[];
  /** 整輪時間上限，切換魔物不重置（F-2s）。 */
  timeLimitMs: number;
  unlockCondition: Condition | null;
  /** 每次通關；只有 drops 受掉落加成（F-13a）。 */
  clearReward: FixedReward & { drops: readonly RandomDrop[] };
  /** 首次通關一次，不受任何加成。 */
  firstClearReward: FixedReward & { artifactIds: readonly string[] };
}

export interface DungeonDef {
  id: string;
  name: string;
  kind: 'normal' | 'special';
  /** 只有指定的特殊地牢會登錄圖鑑並提供 GP；null = 不提供。 */
  collectionGp: number | null;
  description: string;
  clue: string;
  /** null = 挑戰內容尚未設計。 */
  battle: DungeonBattle | null;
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
  monsterSpecies: ReadonlyMap<string, MonsterSpeciesDef>;
  monsters: ReadonlyMap<string, MonsterDef>;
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
      /** 物品 id → 產量加成百分比；完成時才以商業亂數取整一次（F-9f）。 */
      outputBonus: Record<string, number>;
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

/** gp 為該節點目前的點數；載入時依最新資料更新（X-2）。 */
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

/** 各系統使用獨立亂數，互不影響後續結果（X-6）。 */
export interface RngStates {
  combat: RngState;
  commercial: RngState;
  tavern: RngState;
}

// ── 戰鬥 ──

export interface ConsumableSetting {
  itemId: string;
  /** hpBelow 類的觸發門檻；其他類型為 null。 */
  thresholdPercent: number | null;
  /** 每輪最多使用次數；null 為不限。 */
  maxUses: number | null;
}

/** 派遣設定；停止後仍保留，供下次及其他地牢使用（F-3、F-5）。 */
export interface CombatSetup {
  dungeonId: string;
  adventurerIds: string[];
  artifactIds: string[];
  /** 依欄位順序判斷。 */
  consumables: ConsumableSetting[];
  /** 要通關的輪數；null 為無限重複，1 為只挑戰一次。 */
  rounds: number | null;
  onGoldShort: 'stop' | 'wait';
  onSupplyShort: 'continue' | 'stop' | 'wait';
}

export type BattleSide = 'party' | 'monster';

/** 未計入技能、神器與暫時效果的基礎值。 */
export interface BattleBase {
  maxHp: number;
  physicalDamage: number;
  magicDamage: number;
  physicalDefense: number;
  magicDefense: number;
  critRate: number;
  critDamage: number;
  regeneration: number;
  attackIntervalMs: number;
  /** 基礎攻速加成（%），與其他攻速效果相加。 */
  attackSpeed: number;
}

/** 計入所有效果後的實際數值。 */
export interface BattleStats extends Omit<BattleBase, 'attackSpeed'> {
  immune: DamageType[];
}

/** 時間皆為本輪開始後的毫秒數，保留小數。 */
export interface Fighter {
  hp: number;
  base: BattleBase;
  stats: BattleStats;
  attackAt: number;
  regenAt: number;
}

export interface BattleSkill {
  key: string;
  name: string;
  trigger: SkillTrigger;
  durationMs: number | null;
  cooldownMs: number;
  effects: CombatEffect[];
  readyAt: number;
}

export interface ActiveEffect {
  /** 來源；同一來源再次觸發時更新時間而不疊加。 */
  key: string;
  side: BattleSide;
  effect: CombatEffect;
  until: number | null;
}

export interface BattleConsumable extends ConsumableSetting {
  uses: number;
  /** 冷卻完成且持續效果結束的時間。 */
  readyAt: number;
}

export type BattleOutcome = 'cleared' | 'defeated' | 'timeout' | 'retreated' | 'unavailable';

export type BattleLogEntry = { at: number } & (
  | { kind: 'monster'; monsterId: string }
  | { kind: 'attack'; by: BattleSide; damage: number; crit: boolean; hp: number }
  | { kind: 'heal'; by: BattleSide; amount: number; source: string | null }
  | { kind: 'skill'; by: BattleSide; name: string }
  | { kind: 'item'; itemId: string }
  | { kind: 'kill'; monsterId: string; exp: number }
  | { kind: 'loot'; items: ItemStack[]; discarded: ItemStack[]; artifactIds: string[] }
  | { kind: 'end'; outcome: BattleOutcome }
);

/** 實際收支；EXP 為真正入池的數量。 */
export interface BattleTally {
  gold: number;
  wages: number;
  exp: number;
  expWasted: number;
  items: Record<string, number>;
  /** 倉庫與暫存皆放不下而捨棄的數量。 */
  discarded: Record<string, number>;
  artifactIds: string[];
  consumables: Record<string, number>;
}

export interface BattleReport {
  dungeonId: string;
  startedAt: number;
  crewStages: Record<string, Stage>;
  tally: BattleTally;
  log: BattleLogEntry[];
  /** 超過紀錄上限而省略的較早事件數。 */
  omitted: number;
}

/** 一輪地牢；能力、技能與消耗品配置在開始時鎖定。 */
export interface BattleRun {
  /** 本輪開始的絕對時間；其他時間皆相對於此。 */
  startedAt: number;
  clock: number;
  timeLimitMs: number;
  monsterIndex: number;
  party: Fighter;
  monster: Fighter;
  partySkills: BattleSkill[];
  monsterSkills: BattleSkill[];
  effects: ActiveEffect[];
  consumables: BattleConsumable[];
  report: BattleReport;
}

export interface CombatState {
  setup: CombatSetup;
  /** 本次派遣已開始的輪數，含進行中的一輪。 */
  round: number;
  stopAfterRound: boolean;
  phase: { kind: 'fighting'; run: BattleRun } | { kind: 'waiting'; since: number; reason: 'gold' | 'supplies' };
}

export type CombatStopReason = 'completed' | 'requested' | 'defeated' | 'timeout' | 'retreated' | 'gold' | 'supplies' | 'unavailable';

/** 累積統計與最近一輪紀錄；大小不隨輪數增加（F-16）。 */
export interface CombatRecord {
  attempts: number;
  clears: number;
  failures: number;
  retreats: number;
  total: BattleTally;
  lastRun: (BattleReport & { endedAt: number; outcome: BattleOutcome }) | null;
  lastStop: { reason: CombatStopReason; dungeonId: string; at: number } | null;
}

export interface GameState {
  createdAt: number;
  /** 邏輯上已結算到的時間；裝置時間倒退時連同各行動一起平移（X-5）。 */
  lastSimulatedAt: number;
  gold: number;
  expPool: number;
  guildGp: number;
  /** 曾達到的最高等級；GP 重新計算後下降也不降級（X-3）。 */
  guildLevel: number;
  upgrades: UpgradeCounts;
  adventurers: Record<string, AdventurerState>;
  /** 正式倉庫：物品 id → 數量（必為正整數，歸零即移除鍵值以釋出格數）。 */
  warehouse: Record<string, number>;
  /** 戰利品暫存區；不屬於正式持有，不可使用或出售。 */
  lootBuffer: ItemStack[];
  artifacts: string[];
  /** 進行中的商業行動，依 slot 遞增排序。 */
  commercial: CommercialAction[];
  shop: ShopStation | null;
  tavern: TavernState;
  dungeonClears: Record<string, number>;
  collection: Record<string, CollectionEntry>;
  rng: RngStates;
  combat: CombatState | null;
  /** 上次使用的派遣設定。 */
  combatSetup: CombatSetup | null;
  combatRecord: CombatRecord;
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
  | 'not_offered'
  | 'invalid_consumables'
  | 'invalid_settings'
  | 'supplies_short'
  | 'combat_running'
  | 'no_combat';

export type Result<T = void> =
  | { ok: true; value: T }
  | { ok: false; error: RuleErrorCode };

export const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
export const fail = (error: RuleErrorCode): { ok: false; error: RuleErrorCode } => ({ ok: false, error });

export type GameEvent =
  | { type: 'collected'; nodeId: NodeId; gp: number }
  | { type: 'guildLevelUp'; from: number; to: number }
  | { type: 'combatStopped'; dungeonId: string; reason: CombatStopReason }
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
