import { occupiedArtifacts, occupiedCrew } from '../domain/commercial';
import { itemNode } from '../domain/collection';
import { STAGES } from '../domain/types';
import type { CommercialAction, GameState, UpgradeCounts } from '../domain/types';

type Obj = Record<string, unknown>;

const UPGRADE_KEYS: readonly (keyof UpgradeCounts)[] = [
  'warehouse',
  'expPool',
  'combatParty',
  'combatConsumables',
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
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isStacks = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every((s) => isObj(s) && typeof s.itemId === 'string' && isPositive(s.count)) &&
  new Set(v.map((s: Obj) => s.itemId)).size === v.length;

function isCommercialPhase(p: unknown): boolean {
  if (!isObj(p)) return false;
  switch (p.kind) {
    case 'producing':
      return (
        isCount(p.startedAt) &&
        isCount(p.endsAt) &&
        p.endsAt > p.startedAt &&
        isStacks(p.reserved) &&
        isStacks(p.outputs) &&
        isCount(p.exp) &&
        typeof p.statTotal === 'number' &&
        isObj(p.crewStages)
      );
    case 'waiting-space':
      return isCount(p.since) && isStacks(p.outputs) && isCount(p.exp);
    case 'waiting-start':
      return isCount(p.since) && (p.reason === 'materials' || p.reason === 'unavailable');
    default:
      return false;
  }
}

const isCrew = (c: unknown): boolean =>
  isObj(c) && isStrings(c.adventurerIds) && c.adventurerIds.length > 0 && isStrings(c.artifactIds);

const isCommercialAction = (a: unknown): boolean =>
  isObj(a) &&
  isCount(a.slot) &&
  typeof a.actionId === 'string' &&
  isCrew(a) &&
  (a.pending === null || isCrew(a.pending)) &&
  isCommercialPhase(a.phase);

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

  // schema v3 沒有戰鬥派遣；M4 加入時必須提升 schemaVersion。
  const adventurers = checkRecord(
    'adventurers',
    (v) =>
      isObj(v) &&
      (STAGES as readonly unknown[]).includes(v.stage) &&
      isObj(v.assignment) &&
      ['idle', 'commercial', 'shop'].includes(v.assignment.kind as string),
  );

  const { artifacts, commercial, lootBuffer, rng, shop, tavern } = raw;
  check(
    shop === null || (isObj(shop) && typeof shop.adventurerId === 'string' && isCount(shop.assignedAt) && isCount(shop.readyAt)),
    'shop 格式錯誤',
  );
  check(
    isObj(tavern) &&
      typeof tavern.initialized === 'boolean' &&
      Array.isArray(tavern.offers) &&
      tavern.offers.every((o) => o === null || typeof o === 'string') &&
      new Set(tavern.offers.filter((o) => o !== null)).size === tavern.offers.filter((o) => o !== null).length,
    'tavern 格式錯誤',
  );
  check(Array.isArray(commercial) && commercial.every(isCommercialAction), 'commercial 格式錯誤');
  check(
    Array.isArray(artifacts) && artifacts.every((a) => typeof a === 'string') && new Set(artifacts).size === artifacts.length,
    'artifacts 格式錯誤或重複',
  );
  check(isStacks(lootBuffer), 'lootBuffer 格式錯誤或重複');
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

  // ── 派遣一致性：行動名單與冒險者狀態必須互相對應，且人員、神器、種類、欄位皆不重複 ──
  const actions = commercial as CommercialAction[];
  const unique = (values: unknown[]): boolean => new Set(values).size === values.length;
  check(unique(actions.map((a) => a.slot)) && unique(actions.map((a) => a.actionId)), '商業行動欄位或種類重複');
  check(unique(actions.flatMap(occupiedArtifacts)), '神器重複配置');
  check(actions.flatMap(occupiedArtifacts).every((id) => (artifacts as string[]).includes(id)), '配置了未持有的神器');
  const assigned = actions.flatMap((a) => occupiedCrew(a).map((id) => `${id}@${a.slot}`));
  const claimed = Object.entries(adventurers as GameState['adventurers']).flatMap(([id, a]) =>
    a.assignment.kind === 'commercial' ? [`${id}@${a.assignment.slot}`] : [],
  );
  check(unique(assigned) && assigned.toSorted().join() === claimed.toSorted().join(), '派遣名單與冒險者狀態不一致');
  const stationed = Object.entries(adventurers as GameState['adventurers']).flatMap(([id, a]) =>
    a.assignment.kind === 'shop' ? [id] : [],
  );
  check(stationed.join() === (shop === null ? '' : (shop as { adventurerId: string }).adventurerId), '商店駐派與冒險者狀態不一致');
  check(
    (tavern as GameState['tavern']).offers.every((id) => id === null || !Object.hasOwn(adventurers, id)),
    '酒館名單含已加入的冒險者',
  );
  check(
    actions.every((a) => a.phase.kind !== 'producing' || a.phase.endsAt > (raw.lastSimulatedAt as number)),
    '生產週期早於已結算時間',
  );
  return problems;
}
