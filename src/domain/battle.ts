import { addToSums, deriveStats, emptySums, monsterBase, resolveMonster, strikeDamage } from './battleStats';
import { obtainArtifact } from './collection';
import { applyPercent, matchesFilter, randomRound, rollPercent } from './effects';
import { addExp } from './expPool';
import { storeLoot } from './loot';
import type { GameConfig } from './params';
import { nextFloat } from './rng';
import type {
  BattleBase,
  BattleConsumable,
  BattleLogEntry,
  BattleOutcome,
  BattleRun,
  BattleSide,
  BattleSkill,
  BattleTally,
  CombatEffect,
  CombatSkill,
  ContentPack,
  Fighter,
  ItemDef,
  ItemStack,
  RandomDrop,
  SkillTrigger,
  Stage,
  Tx,
} from './types';
import { withdrawItem } from './warehouse';

/** 差距在此範圍內視為同時；只用來吸收浮點誤差（毫秒）。 */
const SAME_TIME = 1e-6;

const opposite = (side: BattleSide): BattleSide => (side === 'party' ? 'monster' : 'party');

export const emptyTally = (): BattleTally => ({
  gold: 0,
  wages: 0,
  exp: 0,
  expWasted: 0,
  items: {},
  discarded: {},
  artifactIds: [],
  consumables: {},
});

/** 同時記入本輪與累積統計。 */
export function record(tx: Tx, run: BattleRun, write: (tally: BattleTally) => void): void {
  write(run.report.tally);
  write(tx.draft.combatRecord.total);
}

function log(run: BattleRun, entry: BattleLogEntry, config: GameConfig): void {
  const { report } = run;
  if (report.log.length >= config.battleLogLimit) {
    report.log.shift();
    report.omitted += 1;
  }
  report.log.push(entry);
}

export const logOutcome = (tx: Tx, run: BattleRun, outcome: BattleOutcome): void =>
  log(run, { at: run.clock, kind: 'end', outcome }, tx.content.config);

// ───────────── 能力與效果 ─────────────

/** 目前生效的所有效果：常駐技能與神器、魔物自身能力、尚未到期的暫時效果。 */
function eachEffect(run: BattleRun, visit: (side: BattleSide, effect: CombatEffect) => void): void {
  for (const skill of run.partySkills) if (skill.trigger === 'passive') for (const e of skill.effects) visit('party', e);
  for (const skill of run.monsterSkills) if (skill.trigger === 'passive') for (const e of skill.effects) visit('monster', e);
  for (const active of run.effects) visit(active.side, active.effect);
}

function updateFighter(run: BattleRun, fighter: Fighter, sums: ReturnType<typeof emptySums>, config: GameConfig): void {
  const before = fighter.stats.attackIntervalMs;
  fighter.stats = deriveStats(fighter.base, sums, config);
  const after = fighter.stats.attackIntervalMs;
  // 攻速改變時保留已累積的進度比例（F-2v）。
  if (after !== before) fighter.attackAt = run.clock + ((fighter.attackAt - run.clock) * after) / before;
  fighter.hp = Math.min(fighter.hp, fighter.stats.maxHp);
}

/** 效果增減後重新計算雙方能力。 */
function refreshStats(run: BattleRun, config: GameConfig): void {
  const sums = { party: emptySums(), monster: emptySums() };
  eachEffect(run, (side, effect) => {
    if ('target' in effect) addToSums(sums[effect.target === 'self' ? side : opposite(side)], effect);
  });
  updateFighter(run, run.party, sums.party, config);
  updateFighter(run, run.monster, sums.monster, config);
}

type BonusKind = 'dropChance' | 'dropQuantity' | 'goldGain' | 'expGain';

/** 隊伍目前的收益加成總和（%）；神器掉落只受不限物品的加成影響。 */
export function rewardBonus(run: BattleRun, kind: BonusKind, item: ItemDef | null = null): number {
  let total = 0;
  eachEffect(run, (side, effect) => {
    if (side !== 'party' || effect.kind !== kind) return;
    if ('filter' in effect && (item ? !matchesFilter(effect.filter, item) : effect.filter !== null)) return;
    total += effect.value;
  });
  return total;
}

function heal(run: BattleRun, side: BattleSide, amount: number, source: string | null, config: GameConfig): void {
  const fighter = run[side];
  const healed = Math.min(Math.round(amount), fighter.stats.maxHp - fighter.hp);
  if (healed <= 0) return;
  fighter.hp += healed;
  log(run, { at: run.clock, kind: 'heal', by: side, amount: healed, source }, config);
}

/** 套用一個來源的所有效果；同一來源重複觸發時更新時間而不疊加（實作預設）。 */
function applyEffects(
  run: BattleRun,
  side: BattleSide,
  source: { key: string; name: string; durationMs: number | null; effects: readonly CombatEffect[] },
  config: GameConfig,
): void {
  const lasting = source.effects.filter((e) => e.kind !== 'heal' && e.kind !== 'healPercent');
  if (lasting.length > 0) {
    const until = source.durationMs === null ? null : run.clock + source.durationMs;
    run.effects = run.effects.filter((e) => e.key !== source.key);
    for (const effect of lasting) run.effects.push({ key: source.key, side, effect, until });
    refreshStats(run, config);
  }
  for (const effect of source.effects) {
    if (effect.kind === 'heal') heal(run, side, effect.value, source.name, config);
    else if (effect.kind === 'healPercent') heal(run, side, (run[side].stats.maxHp * effect.value) / 100, source.name, config);
  }
}

/** 觸發技能；技能造成的結果不會再觸發其他技能，因此不會遞迴。 */
function trigger(run: BattleRun, side: BattleSide, when: SkillTrigger, config: GameConfig): void {
  for (const skill of side === 'party' ? run.partySkills : run.monsterSkills) {
    if (skill.trigger !== when || skill.readyAt > run.clock + SAME_TIME) continue;
    skill.readyAt = run.clock + skill.cooldownMs;
    log(run, { at: run.clock, kind: 'skill', by: side, name: skill.name }, config);
    applyEffects(run, side, skill, config);
  }
}

// ───────────── 消耗品 ─────────────

/** 是否隨時可能觸發，需要在冷卻完成時重新檢查。 */
const isStanding = (type: string): boolean => type === 'hpBelow' || type === 'ready';

/**
 * 依欄位順序逐一判斷並使用，每次使用後先更新狀態再判斷下一格（F-10c）。
 * 每次檢查每格最多使用一次，因此必定結束。回傳是否有使用。
 */
function useConsumables(tx: Tx, run: BattleRun, moments: readonly ('dungeonStart' | 'monsterStart')[]): boolean {
  const { content } = tx;
  let used = false;
  for (const slot of run.consumables) {
    const def = content.items.get(slot.itemId);
    if (!def?.consumable || slot.readyAt > run.clock + SAME_TIME) continue;
    if (slot.maxUses !== null && slot.uses >= slot.maxUses) continue;
    const { trigger: when, durationMs, cooldownMs, effects } = def.consumable;
    if (when.type === 'hpBelow') {
      const threshold = slot.thresholdPercent ?? when.defaultPercent;
      if (run.party.hp * 100 > threshold * run.party.stats.maxHp) continue;
    } else if (when.type !== 'ready' && !moments.includes(when.type)) continue;
    if (!withdrawItem(tx, slot.itemId, 1).ok) continue;
    used = true;
    slot.uses += 1;
    slot.readyAt = run.clock + Math.max(cooldownMs, durationMs ?? 0);
    record(tx, run, (t) => (t.consumables[slot.itemId] = (t.consumables[slot.itemId] ?? 0) + 1));
    log(run, { at: run.clock, kind: 'item', itemId: slot.itemId }, content.config);
    applyEffects(run, 'party', { key: `item:${slot.itemId}`, name: def.name, durationMs, effects }, content.config);
  }
  return used;
}

// ───────────── 收益 ─────────────

export function grantExp(tx: Tx, run: BattleRun, amount: number): number {
  const { gained, wasted } = addExp(tx, amount);
  record(tx, run, (t) => {
    t.exp += gained;
    t.expWasted += wasted;
  });
  return gained;
}

export function grantLoot(tx: Tx, run: BattleRun, stacks: readonly ItemStack[], artifactIds: readonly string[]): void {
  const obtained = artifactIds.filter((id) => obtainArtifact(tx, id).ok);
  const { stored, discarded } = storeLoot(tx, stacks);
  if (obtained.length + stored.length + discarded.length === 0) return;
  record(tx, run, (t) => {
    for (const s of stored) t.items[s.itemId] = (t.items[s.itemId] ?? 0) + s.count;
    for (const s of discarded) t.discarded[s.itemId] = (t.discarded[s.itemId] ?? 0) + s.count;
    t.artifactIds.push(...obtained);
  });
  log(run, { at: run.clock, kind: 'loot', items: stored, discarded, artifactIds: obtained }, tx.content.config);
}

/** 每項獨立判定；已持有的神器不參與，也不影響其他項目（F-9h、F-12）。 */
export function rollDrops(tx: Tx, run: BattleRun, drops: readonly RandomDrop[]): void {
  const { draft, content } = tx;
  const rng = draft.rng.combat;
  const stacks: ItemStack[] = [];
  const artifactIds: string[] = [];
  for (const drop of drops) {
    if ('artifactId' in drop) {
      if (draft.artifacts.includes(drop.artifactId) || artifactIds.includes(drop.artifactId)) continue;
      if (rollPercent(applyPercent(drop.chancePercent, rewardBonus(run, 'dropChance')), rng)) artifactIds.push(drop.artifactId);
      continue;
    }
    const item = content.items.get(drop.itemId);
    if (!item || !rollPercent(applyPercent(drop.chancePercent, rewardBonus(run, 'dropChance', item)), rng)) continue;
    const count = randomRound(applyPercent(drop.count, rewardBonus(run, 'dropQuantity', item)), rng);
    if (count > 0) stacks.push({ itemId: drop.itemId, count });
  }
  grantLoot(tx, run, stacks, artifactIds);
}

// ───────────── 一輪流程 ─────────────

const toBattleSkill = (key: string, skill: CombatSkill): BattleSkill => ({
  key: `${key}:${skill.id}`,
  name: skill.name,
  trigger: skill.trigger,
  durationMs: skill.durationMs,
  cooldownMs: skill.cooldownMs,
  effects: skill.effects.map((e) => e.effect),
  readyAt: 0,
});

/** 換上下一隻魔物：隊伍的攻擊與回復計時延續（F-2m），魔物首擊需等待完整間隔（F-2u）。 */
function spawnMonster(tx: Tx, run: BattleRun, monsterId: string): boolean {
  const { content } = tx;
  const { config } = content;
  const profile = resolveMonster(content, monsterId);
  if (!profile) return false;
  run.effects = run.effects.filter(
    (e) => !('target' in e.effect) || (e.effect.target === 'self' ? e.side : opposite(e.side)) === 'party',
  );
  run.monsterSkills = profile.skills.map((s) => toBattleSkill(`monster:${monsterId}`, s));
  const base = monsterBase(profile, config);
  run.monster = {
    hp: Number.POSITIVE_INFINITY,
    base,
    stats: deriveStats(base, emptySums(), config),
    attackAt: run.clock + base.attackIntervalMs,
    regenAt: run.clock + config.combatRegenIntervalMs,
  };
  refreshStats(run, config);
  run.monster.hp = run.monster.stats.maxHp;
  log(run, { at: run.clock, kind: 'monster', monsterId }, config);
  return true;
}

export interface BattleStart {
  dungeonId: string;
  monsterIds: readonly string[];
  timeLimitMs: number;
  base: BattleBase;
  skills: BattleSkill[];
  consumables: BattleConsumable[];
  crewStages: Record<string, Stage>;
}

/** 開始新的一輪；HP、計時、冷卻、使用次數與暫時效果全部重置（F-10j）。 */
export function startBattle(tx: Tx, start: BattleStart): BattleRun | null {
  const { draft, content } = tx;
  const { config } = content;
  const stats = deriveStats(start.base, emptySums(), config);
  const party: Fighter = {
    hp: Number.POSITIVE_INFINITY,
    base: start.base,
    stats,
    attackAt: stats.attackIntervalMs,
    regenAt: config.combatRegenIntervalMs,
  };
  const run: BattleRun = {
    startedAt: draft.lastSimulatedAt,
    clock: 0,
    timeLimitMs: start.timeLimitMs,
    monsterIndex: 0,
    party,
    monster: party, // 立即由 spawnMonster 取代
    partySkills: start.skills,
    monsterSkills: [],
    effects: [],
    consumables: start.consumables,
    report: {
      dungeonId: start.dungeonId,
      startedAt: draft.lastSimulatedAt,
      crewStages: start.crewStages,
      tally: emptyTally(),
      log: [],
      omitted: 0,
    },
  };
  const first = start.monsterIds[0];
  if (first === undefined || !spawnMonster(tx, run, first)) return null;
  party.hp = party.stats.maxHp;
  trigger(run, 'party', 'dungeonStart', config);
  trigger(run, 'party', 'monsterStart', config);
  trigger(run, 'monster', 'monsterStart', config);
  useConsumables(tx, run, ['dungeonStart', 'monsterStart']);
  return run;
}

/** 最早的效果到期或消耗品可再次使用的時間；沒有時為 Infinity。 */
function nextEffectTime(content: ContentPack, run: BattleRun): number {
  let at = Number.POSITIVE_INFINITY;
  for (const e of run.effects) if (e.until !== null && e.until < at) at = e.until;
  for (const slot of run.consumables) {
    if (slot.readyAt <= run.clock + SAME_TIME || slot.readyAt >= at) continue;
    if (isStanding(content.items.get(slot.itemId)?.consumable?.trigger.type ?? '')) at = slot.readyAt;
  }
  return at;
}

/** 本輪下一個事件的時間（本輪開始後的毫秒數）。 */
export const nextBattleTime = (content: ContentPack, run: BattleRun): number =>
  Math.min(
    run.timeLimitMs,
    run.party.attackAt,
    regenTime(run.party),
    run.monster.attackAt,
    regenTime(run.monster),
    nextEffectTime(content, run),
  );

/** 沒有回復能力的一方不產生回復事件。 */
const regenTime = (fighter: Fighter): number => (fighter.base.regeneration > 0 ? fighter.regenAt : Number.POSITIVE_INFINITY);

function strike(tx: Tx, run: BattleRun, by: BattleSide): void {
  const { config } = tx.content;
  const attacker = run[by];
  const target = run[opposite(by)];
  const crit = nextFloat(tx.draft.rng.combat) * 100 < attacker.stats.critRate;
  const damage = strikeDamage(attacker.stats, target.stats, crit, config);
  target.hp = Math.max(0, target.hp - damage);
  attacker.attackAt = run.clock + attacker.stats.attackIntervalMs;
  log(run, { at: run.clock, kind: 'attack', by, damage, crit, hp: target.hp }, config);
  // 隊伍的致命一擊仍算攻擊與爆擊，照常觸發技能；隊伍倒下則本輪已結束。
  if (by === 'monster' && target.hp === 0) return;
  trigger(run, by, 'attack', config);
  if (crit) trigger(run, by, 'crit', config);
}

/** 結算擊殺並換上下一隻；全部擊敗時回傳 cleared。 */
function defeatMonster(tx: Tx, run: BattleRun): BattleOutcome | null {
  const { content } = tx;
  const monsterIds = content.dungeons.get(run.report.dungeonId)?.battle?.monsterIds;
  const monsterId = monsterIds?.[run.monsterIndex];
  const profile = monsterId === undefined ? null : resolveMonster(content, monsterId);
  if (!monsterIds || monsterId === undefined || !profile) return 'unavailable';
  const exp = grantExp(tx, run, Math.round(applyPercent(profile.exp, rewardBonus(run, 'expGain'))));
  log(run, { at: run.clock, kind: 'kill', monsterId, exp }, content.config);
  rollDrops(tx, run, profile.drops);
  const next = monsterIds[run.monsterIndex + 1];
  if (next === undefined) return 'cleared';
  run.monsterIndex += 1;
  if (!spawnMonster(tx, run, next)) return 'unavailable';
  trigger(run, 'party', 'kill', content.config);
  trigger(run, 'party', 'monsterStart', content.config);
  trigger(run, 'monster', 'monsterStart', content.config);
  return null;
}

/**
 * 處理一個事件。同時間的順序（F-2n、F-2o、F-2w）：
 * 效果到期 → 隊伍攻擊 → 隊伍回復 → 魔物攻擊 → 魔物回復 → 超時。
 * 擊殺後新魔物有自己的計時，因此死亡魔物的同時攻擊自然取消。
 * touched 表示倉庫、金幣或 EXP 可能改變，需檢查等待中的行動。
 */
export function stepBattle(tx: Tx, run: BattleRun): { outcome: BattleOutcome | null; touched: boolean } {
  const { content } = tx;
  const { config } = content;
  const { party, monster } = run;
  const at = nextBattleTime(content, run);
  const effectAt = nextEffectTime(content, run); // 需在移動時鐘前判定
  const due = at + SAME_TIME;
  run.clock = Math.max(run.clock, at);
  let spawned = false;

  if (effectAt <= due) {
    const remaining = run.effects.filter((e) => e.until === null || e.until > due);
    if (remaining.length < run.effects.length) {
      run.effects = remaining;
      refreshStats(run, config);
    }
  } else if (party.attackAt <= due) {
    strike(tx, run, 'party');
    if (run.monster.hp === 0) {
      const outcome = defeatMonster(tx, run);
      if (outcome) return { outcome, touched: true };
      spawned = true;
    }
  } else if (regenTime(party) <= due) {
    party.regenAt += config.combatRegenIntervalMs;
    heal(run, 'party', party.stats.regeneration, null, config);
  } else if (monster.attackAt <= due) {
    strike(tx, run, 'monster');
    if (party.hp === 0) return { outcome: 'defeated', touched: true };
  } else if (regenTime(monster) <= due) {
    monster.regenAt += config.combatRegenIntervalMs;
    heal(run, 'monster', monster.stats.regeneration, null, config);
  } else {
    return { outcome: 'timeout', touched: true };
  }
  const used = useConsumables(tx, run, spawned ? ['monsterStart'] : []);
  return { outcome: null, touched: spawned || used };
}
