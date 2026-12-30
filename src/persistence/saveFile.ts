import { splitRng } from '../domain/rng';
import type { ContentPack, GameState, RngState } from '../domain/types';
import { validateState } from './validateState';

export const SAVE_FORMAT = 'adventurer-guild-idle-save';
export const SCHEMA_VERSION = 4;

/** IndexedDB 與匯出檔共用同一種封裝，兩者走相同的遷移與驗證流程。 */
export interface SaveFile {
  format: typeof SAVE_FORMAT;
  schemaVersion: number;
  contentPack: ContentPack['id'];
  savedAt: number;
  state: GameState;
}

/** 索引 n 的函式將 schema n 的 state 轉為 n+1。新增版本時只追加，不修改既有項目。 */
export type Migrations = Readonly<Record<number, (state: unknown) => unknown>>;
/** 凍結的 v3 門檻：遷移結果不可受日後參數調整影響。 */
const V3_GUILD_THRESHOLDS = [100, 250, 475, 813, 1320, 2081];

export const migrations: Migrations = {
  // v2：加入進行中的商業行動。
  1: (state) => ({ ...(state as object), commercial: [] }),
  // v3：商業待生效配置、消耗品欄位擴建、商店駐派與酒館。免費名單於載入時補發。
  2: (state) => {
    const old = state as { upgrades: object; commercial: object[] };
    return {
      ...old,
      upgrades: { ...old.upgrades, combatConsumables: 0 },
      commercial: old.commercial.map((action) => ({ ...action, pending: null })),
      shop: null,
      tavern: { offers: [], initialized: false },
    };
  },
  // v4：戰鬥、公會歷史等級、三組獨立亂數、商業產量加成。
  3: (state) => {
    const old = state as { guildGp: number; rng: RngState; commercial: { phase: { kind: string } }[] };
    return {
      ...old,
      // v3 的 GP 不會下降，因此以當時的門檻換算即為歷史最高等級；更早的紀錄無從得知。
      guildLevel: 1 + V3_GUILD_THRESHOLDS.filter((needed) => old.guildGp >= needed).length,
      rng: splitRng(old.rng),
      commercial: old.commercial.map((action) =>
        action.phase.kind === 'producing' ? { ...action, phase: { ...action.phase, outputBonus: {} } } : action,
      ),
      combat: null,
      combatSetup: null,
      combatRecord: {
        attempts: 0,
        clears: 0,
        failures: 0,
        retreats: 0,
        total: { gold: 0, wages: 0, exp: 0, expWasted: 0, items: {}, discarded: {}, artifactIds: [], consumables: {} },
        lastRun: null,
        lastStop: null,
      },
    };
  },
};

export type SaveErrorCode = 'not_json' | 'not_a_save' | 'newer_version' | 'wrong_pack' | 'migration_failed' | 'invalid_state';

export class SaveError extends Error {
  override readonly name = 'SaveError';
  readonly code: SaveErrorCode;
  readonly details: readonly string[];
  constructor(code: SaveErrorCode, details: readonly string[] = []) {
    super(`${code}${details.length > 0 ? `: ${details.join('；')}` : ''}`);
    this.code = code;
    this.details = details;
  }
}

export function toSaveFile(state: GameState, contentPack: ContentPack['id'], savedAt: number): SaveFile {
  return { format: SAVE_FORMAT, schemaVersion: SCHEMA_VERSION, contentPack, savedAt, state };
}

/** 將未知資料轉為目前版本的遊戲狀態；任何問題都以 SaveError 拋出，不會修改輸入。 */
export function readSaveFile(
  raw: unknown,
  expectedPack: ContentPack['id'],
  options: { migrations: Migrations; targetVersion: number } = { migrations, targetVersion: SCHEMA_VERSION },
): { state: GameState; savedAt: number; migratedFrom: number | null } {
  if (typeof raw !== 'object' || raw === null) throw new SaveError('not_a_save');
  const file = raw as Partial<SaveFile>;
  const version = file.schemaVersion;
  if (file.format !== SAVE_FORMAT || !Number.isInteger(version) || version === undefined || version < 1) {
    throw new SaveError('not_a_save');
  }
  if (version > options.targetVersion) throw new SaveError('newer_version', [`v${version}`]);
  if (file.contentPack !== expectedPack) throw new SaveError('wrong_pack', [String(file.contentPack)]);

  let state: unknown = structuredClone(file.state);
  for (let v = version; v < options.targetVersion; v += 1) {
    const step = options.migrations[v];
    if (!step) throw new SaveError('migration_failed', [`缺少 v${v} → v${v + 1}`]);
    try {
      state = step(state);
    } catch (cause) {
      throw new SaveError('migration_failed', [`v${v} → v${v + 1}`, String(cause)]);
    }
  }

  const problems = validateState(state);
  if (problems.length > 0) throw new SaveError('invalid_state', problems);
  return {
    state: state as GameState,
    savedAt: typeof file.savedAt === 'number' ? file.savedAt : 0,
    migratedFrom: version < options.targetVersion ? version : null,
  };
}

export function parseSaveJson(json: string, expectedPack: ContentPack['id']): ReturnType<typeof readSaveFile> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new SaveError('not_json');
  }
  return readSaveFile(raw, expectedPack);
}
