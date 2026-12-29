import { itemNode } from '../domain/collection';
import { STAGES } from '../domain/types';
import type { GameState, UpgradeCounts } from '../domain/types';

type Obj = Record<string, unknown>;

const UPGRADE_KEYS: readonly (keyof UpgradeCounts)[] = [
  'warehouse',
  'expPool',
  'combatParty',
  'commercialSlots',
  'commercialCrew',
  'tavernOffers',
  'tavernDiscount',
  'shopStation',
];

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isPositive = (v: unknown): v is number => isCount(v) && v > 0;
const isUint32 = (v: unknown): boolean => isCount(v) && v <= 0xffff_ffff;
const NODE_PATTERN = /^(item:[^:]+|adventurer:[^:]+:[NEL]|artifact:[^:]+|dungeon:[^:]+)$/;

/**
 * 驗證目前 schema 版本的遊戲狀態，回傳問題清單（空陣列代表通過）。
 * 只檢查結構與不變量；不認得的內容 id 會被保留而非視為錯誤，
 * 避免內容改版時讓玩家的整份存檔失效。
 */
export function validateState(raw: unknown): string[] {
  if (!isObj(raw)) return ['存檔內容不是物件'];
  const problems: string[] = [];
  const check = (condition: boolean, message: string): void => {
    if (!condition) problems.push(message);
  };
  const checkRecord = (key: string, valid: (value: unknown) => boolean): Obj => {
    const record = raw[key];
    if (!isObj(record)) {
      problems.push(`${key} 格式錯誤`);
      return {};
    }
    for (const [id, value] of Object.entries(record)) check(valid(value), `${key}.${id} 數值不合法`);
    return record;
  };

  for (const key of ['createdAt', 'lastSimulatedAt', 'gold', 'expPool', 'guildGp']) {
    check(isCount(raw[key]), `${key} 必須是非負整數`);
  }

  const upgrades = raw.upgrades;
  check(isObj(upgrades) && UPGRADE_KEYS.every((k) => isCount(upgrades[k])), 'upgrades 格式錯誤');

  const warehouse = checkRecord('warehouse', isPositive);
  checkRecord('dungeonClears', isPositive);
  const collection = checkRecord('collection', (v) => isObj(v) && isCount(v.gp) && isCount(v.at));

  // schema v1 尚無派遣活動，因此只接受待命；M2 加入活動時必須提升 schemaVersion。
  const adventurers = checkRecord(
    'adventurers',
    (v) =>
      isObj(v) && (STAGES as readonly unknown[]).includes(v.stage) && isObj(v.assignment) && v.assignment.kind === 'idle',
  );

  const { artifacts, lootBuffer, rng } = raw;
  check(
    Array.isArray(artifacts) && artifacts.every((a) => typeof a === 'string') && new Set(artifacts).size === artifacts.length,
    'artifacts 格式錯誤或重複',
  );
  check(
    Array.isArray(lootBuffer) &&
      lootBuffer.every((s) => isObj(s) && typeof s.itemId === 'string' && isPositive(s.count)) &&
      new Set(lootBuffer.map((s: Obj) => s.itemId)).size === lootBuffer.length,
    'lootBuffer 格式錯誤或重複',
  );
  check(Array.isArray(rng) && rng.length === 4 && rng.every(isUint32), 'rng 格式錯誤');
  if (problems.length > 0) return problems;

  // ── 跨欄位不變量 ──
  const nodes = Object.keys(collection);
  check(nodes.every((n) => NODE_PATTERN.test(n)), '圖鑑含不合法的節點');
  const totalGp = Object.values(collection).reduce<number>((sum, e) => sum + (e as { gp: number }).gp, 0);
  check(totalGp === raw.guildGp, 'GP 與圖鑑登錄紀錄不一致');
  const requireNode = (node: string): void => check(Object.hasOwn(collection, node), `缺少圖鑑登錄 ${node}`);
  for (const id of Object.keys(warehouse)) requireNode(itemNode(id));
  for (const id of artifacts as string[]) requireNode(`artifact:${id}`);
  for (const [id, value] of Object.entries(adventurers)) {
    const reached = STAGES.slice(0, STAGES.indexOf((value as GameState['adventurers'][string]).stage) + 1);
    for (const stage of reached) requireNode(`adventurer:${id}:${stage}`);
  }
  return problems;
}
