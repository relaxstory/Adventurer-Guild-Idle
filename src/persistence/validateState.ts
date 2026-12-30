import { occupiedArtifacts, occupiedCrew } from '../domain/commercial';
import { itemNode } from '../domain/collection';
import { STAGES } from '../domain/types';
import type { CombatState, CommercialAction, GameState, UpgradeCounts } from '../domain/types';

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
/** 戰鬥事件的時間含小數，因此時間不要求整數。 */
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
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
        isTime(p.startedAt) &&
        isTime(p.endsAt) &&
        p.endsAt > p.startedAt &&
        isStacks(p.reserved) &&
        isStacks(p.outputs) &&
        isNumbers(p.outputBonus) &&
        isCount(p.exp) &&
        typeof p.statTotal === 'number' &&
        isObj(p.crewStages)
      );
    case 'waiting-space':
      return isTime(p.since) && isStacks(p.outputs) && isCount(p.exp);
    case 'waiting-start':
      return isTime(p.since) && (p.reason === 'materials' || p.reason === 'unavailable');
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

const isRng = (v: unknown): boolean => Array.isArray(v) && v.length === 4 && v.every(isUint32);
const isNumbers = (v: unknown): boolean => isObj(v) && Object.values(v).every((n) => typeof n === 'number' && Number.isFinite(n));
const isCounts = (v: unknown): boolean => isObj(v) && Object.values(v).every(isCount);
const isNullable = (v: unknown, valid: (v: unknown) => boolean): boolean => v === null || valid(v);

const isSetup = (s: unknown): boolean =>
  isCrew(s) &&
  isObj(s) &&
  typeof s.dungeonId === 'string' &&
  isNullable(s.rounds, isPositive) &&
  ['stop', 'wait'].includes(s.onGoldShort as string) &&
  ['continue', 'stop', 'wait'].includes(s.onSupplyShort as string) &&
  Array.isArray(s.consumables) &&
  s.consumables.every(isConsumableSetting);

const isConsumableSetting = (c: unknown): boolean =>
  isObj(c) && typeof c.itemId === 'string' && isNullable(c.thresholdPercent, isCount) && isNullable(c.maxUses, isPositive);

function isFighter(f: unknown): boolean {
  if (!isObj(f) || !isNumbers(f.base) || !isObj(f.stats) || !Array.isArray(f.stats.immune)) return false;
  const { immune: _immune, ...stats } = f.stats;
  return isPositive(f.hp) && isNumbers(stats) && (stats.attackIntervalMs as number) > 0 && isTime(f.attackAt) && isTime(f.regenAt);
}

const isSkills = (v: unknown): boolean =>
  Array.isArray(v) && v.every((s) => isObj(s) && typeof s.key === 'string' && Array.isArray(s.effects) && isTime(s.readyAt));

const isTally = (t: unknown): boolean =>
  isObj(t) &&
  [t.gold, t.wages, t.exp, t.expWasted].every(isCount) &&
  [t.items, t.discarded, t.consumables].every(isCounts) &&
  isStrings(t.artifactIds);

const isReport = (r: unknown): boolean =>
  isObj(r) &&
  typeof r.dungeonId === 'string' &&
  isTime(r.startedAt) &&
  isObj(r.crewStages) &&
  isTally(r.tally) &&
  isCount(r.omitted) &&
  Array.isArray(r.log) &&
  r.log.every((e) => isObj(e) && isTime(e.at) && typeof e.kind === 'string');

const isRun = (r: unknown): boolean =>
  isObj(r) &&
  [r.startedAt, r.clock, r.timeLimitMs].every(isTime) &&
  isCount(r.monsterIndex) &&
  isFighter(r.party) &&
  isFighter(r.monster) &&
  isSkills(r.partySkills) &&
  isSkills(r.monsterSkills) &&
  Array.isArray(r.effects) &&
  r.effects.every((e) => isObj(e) && isObj(e.effect) && isNullable(e.until, isTime)) &&
  Array.isArray(r.consumables) &&
  r.consumables.every((c) => isConsumableSetting(c) && isCount(c.uses) && isTime(c.readyAt)) &&
  isReport(r.report);

const isCombat = (c: unknown): boolean =>
  isObj(c) &&
  isSetup(c.setup) &&
  isCount(c.round) &&
  typeof c.stopAfterRound === 'boolean' &&
  isObj(c.phase) &&
  (c.phase.kind === 'fighting'
    ? isRun(c.phase.run)
    : c.phase.kind === 'waiting' && isTime(c.phase.since) && ['gold', 'supplies'].includes(c.phase.reason as string));

const isRecord = (r: unknown): boolean =>
  isObj(r) &&
  [r.attempts, r.clears, r.failures, r.retreats].every(isCount) &&
  isTally(r.total) &&
  isNullable(r.lastRun, (l) => isReport(l) && isObj(l) && isTime(l.endedAt) && typeof l.outcome === 'string') &&
  isNullable(r.lastStop, (l) => isObj(l) && typeof l.reason === 'string' && typeof l.dungeonId === 'string' && isTime(l.at));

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

  check(isTime(raw.createdAt) && isTime(raw.lastSimulatedAt), '時間格式錯誤');
  for (const key of ['gold', 'expPool', 'guildGp']) {
    check(isCount(raw[key]), `${key} 必須是非負整數`);
  }

  const upgrades = raw.upgrades;
  check(isObj(upgrades) && UPGRADE_KEYS.every((k) => isCount(upgrades[k])), 'upgrades 格式錯誤');

  const warehouse = checkRecord('warehouse', isPositive);
  checkRecord('dungeonClears', isPositive);
  const collection = checkRecord('collection', (v) => isObj(v) && isCount(v.gp) && isTime(v.at));

  const adventurers = checkRecord(
    'adventurers',
    (v) =>
      isObj(v) &&
      (STAGES as readonly unknown[]).includes(v.stage) &&
      isObj(v.assignment) &&
      ['idle', 'combat', 'commercial', 'shop'].includes(v.assignment.kind as string),
  );

  const { artifacts, commercial, lootBuffer, rng, shop, tavern } = raw;
  check(
    shop === null || (isObj(shop) && typeof shop.adventurerId === 'string' && isTime(shop.assignedAt) && isTime(shop.readyAt)),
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
  check(isObj(rng) && [rng.combat, rng.commercial, rng.tavern].every(isRng), 'rng 格式錯誤');
  check(isPositive(raw.guildLevel), 'guildLevel 必須是正整數');
  check(raw.combat === null || isCombat(raw.combat), 'combat 格式錯誤');
  check(raw.combatSetup === null || isSetup(raw.combatSetup), 'combatSetup 格式錯誤');
  check(isRecord(raw.combatRecord), 'combatRecord 格式錯誤');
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
  const setup = (raw.combat as CombatState | null)?.setup;
  const usedArtifacts = [...actions.flatMap(occupiedArtifacts), ...(setup?.artifactIds ?? [])];
  check(unique(usedArtifacts), '神器重複配置');
  check(usedArtifacts.every((id) => (artifacts as string[]).includes(id)), '配置了未持有的神器');
  const assigned = actions.flatMap((a) => occupiedCrew(a).map((id) => `${id}@${a.slot}`));
  const claimed = Object.entries(adventurers as GameState['adventurers']).flatMap(([id, a]) =>
    a.assignment.kind === 'commercial' ? [`${id}@${a.assignment.slot}`] : [],
  );
  check(unique(assigned) && assigned.toSorted().join() === claimed.toSorted().join(), '派遣名單與冒險者狀態不一致');
  const fighting = Object.entries(adventurers as GameState['adventurers']).flatMap(([id, a]) =>
    a.assignment.kind === 'combat' ? [id] : [],
  );
  check(fighting.toSorted().join() === (setup?.adventurerIds ?? []).toSorted().join(), '戰鬥隊伍與冒險者狀態不一致');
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
