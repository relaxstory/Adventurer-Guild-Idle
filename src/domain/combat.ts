import { grantExp, grantLoot, logOutcome, nextBattleTime, record, rewardBonus, rollDrops, startBattle, stepBattle } from './battle';
import { addToSums, deriveStats, effectivePoints, emptySums, partyBase, resolveMonster } from './battleStats';
import { recordDungeonClear } from './collection';
import { occupiedArtifacts } from './commercial';
import { applyPercent } from './effects';
import { earnGold, spendGold } from './gold';
import { meetsCondition } from './guild';
import type { GameConfig } from './params';
import { tierValue } from './tiers';
import { fail, ok } from './types';
import type {
  Attribute,
  BattleBase,
  BattleOutcome,
  BattleRun,
  BattleSkill,
  BattleStats,
  CombatEffect,
  CombatSetup,
  CombatSkill,
  CombatState,
  CombatStopReason,
  ContentPack,
  DungeonBattle,
  GameState,
  Result,
  Stage,
  Tx,
} from './types';
import { itemCount } from './warehouse';

export const combatPartyLimit = (state: GameState, config: GameConfig): number =>
  tierValue(config.combatPartySizes, state.upgrades.combatParty);
export const consumableSlotLimit = (state: GameState, config: GameConfig): number =>
  tierValue(config.consumableSlotCounts, state.upgrades.combatConsumables);

export interface PreparedParty {
  base: BattleBase;
  skills: BattleSkill[];
  crewStages: Record<string, Stage>;
  /** 全隊薪資合計，已計入常駐的薪資效果。 */
  wage: number;
}

/** 將依四維增加的數值換算為固定值，供本輪快照使用。 */
function resolveSkill(key: string, owner: string, skill: CombatSkill, attributes: Readonly<Record<Attribute, number>> | null): BattleSkill {
  return {
    key: `${key}:${skill.id}`,
    name: `${owner}・${skill.name}`,
    trigger: skill.trigger,
    durationMs: skill.durationMs,
    cooldownMs: skill.cooldownMs,
    effects: skill.effects.map(({ effect, scale }): CombatEffect =>
      scale && attributes && 'value' in effect
        ? { ...effect, value: effect.value + scale.perPoint * attributes[scale.attribute] }
        : effect,
    ),
    readyAt: 0,
  };
}

/** 以角色目前階段計算隊伍能力、技能與薪資；任一人的戰鬥資料尚未設計時為 null。 */
export function prepareParty(
  state: GameState,
  content: ContentPack,
  { adventurerIds, artifactIds }: Pick<CombatSetup, 'adventurerIds' | 'artifactIds'>,
): PreparedParty | null {
  const members = [];
  const skills: BattleSkill[] = [];
  const crewStages: Record<string, Stage> = {};
  let maxHp = 0;
  let wage = 0;
  for (const id of adventurerIds) {
    const def = content.adventurers.get(id);
    const stage = state.adventurers[id]?.stage;
    const profile = stage && def?.stages?.[stage];
    if (!stage || !def || !profile || profile.hp === null || profile.wage === null || profile.professionIds.length === 0) return null;
    const professions = profile.professionIds.flatMap((p) => content.professions.get(p) ?? []);
    if (professions.length !== profile.professionIds.length) return null;
    members.push({ attributes: profile.attributes, professions });
    skills.push(...profile.combatSkills.map((s) => resolveSkill(`adventurer:${id}`, def.name, s, profile.attributes)));
    crewStages[id] = stage;
    maxHp += profile.hp;
    wage += profile.wage;
  }
  for (const id of artifactIds) {
    const def = content.artifacts.get(id);
    if (def?.kind !== 'combat') return null;
    skills.push(...def.skills.map((s) => resolveSkill(`artifact:${id}`, def.name, s, null)));
  }
  const wagePercent = passives(skills).reduce((sum, e) => sum + (e.kind === 'wage' ? e.value : 0), 0);
  return {
    base: partyBase(effectivePoints(members), maxHp, content.config),
    skills,
    crewStages,
    wage: Math.ceil(applyPercent(wage, wagePercent)),
  };
}

const passives = (skills: readonly BattleSkill[]): CombatEffect[] =>
  skills.filter((s) => s.trigger === 'passive').flatMap((s) => s.effects);

/** 派遣前公開的隊伍數值：含常駐效果，不含魔物與暫時效果（F-15）。 */
export function previewStats({ base, skills }: PreparedParty, config: GameConfig): BattleStats {
  const sums = emptySums();
  for (const effect of passives(skills)) if ('target' in effect && effect.target === 'self') addToSums(sums, effect);
  return deriveStats(base, sums, config);
}

/** 已配置但庫存為 0 的消耗品；「補足」以每種至少 1 個判定（實作預設）。 */
export const missingSupplies = (state: GameState, setup: CombatSetup): string[] =>
  setup.consumables.filter((c) => itemCount(state, c.itemId) === 0).map((c) => c.itemId);

const isUnique = (ids: readonly string[]): boolean => new Set(ids).size === ids.length;

/** 可挑戰的地牢內容；資料不存在、不完整或未達條件時為 null。 */
function playableBattle(state: GameState, content: ContentPack, dungeonId: string): DungeonBattle | null {
  const battle = content.dungeons.get(dungeonId)?.battle;
  if (!battle || !meetsCondition(state, battle.unlockCondition)) return null;
  return battle.monsterIds.every((id) => resolveMonster(content, id)) ? battle : null;
}

function validateSetup({ draft, content }: Tx, setup: CombatSetup): Result {
  const { config } = content;
  const { dungeonId, adventurerIds, artifactIds, consumables, rounds } = setup;
  const dungeon = content.dungeons.get(dungeonId);
  if (!dungeon) return fail('unknown_id');
  if (!dungeon.battle) return fail('not_configured');
  if (!meetsCondition(draft, dungeon.battle.unlockCondition)) return fail('locked');
  if (
    adventurerIds.length === 0 ||
    adventurerIds.length > combatPartyLimit(draft, config) ||
    !isUnique(adventurerIds) ||
    !adventurerIds.every((id) => Object.hasOwn(draft.adventurers, id))
  ) {
    return fail('invalid_crew');
  }
  if (adventurerIds.some((id) => draft.adventurers[id]!.assignment.kind !== 'idle')) return fail('adventurer_busy');
  if (
    artifactIds.length > config.artifactSlotsPerAction ||
    !isUnique(artifactIds) ||
    !artifactIds.every((id) => draft.artifacts.includes(id) && content.artifacts.get(id)?.kind === 'combat')
  ) {
    return fail('invalid_artifacts');
  }
  const occupied = draft.commercial.flatMap(occupiedArtifacts);
  if (artifactIds.some((id) => occupied.includes(id))) return fail('artifact_busy');
  if (consumables.length > consumableSlotLimit(draft, config) || !isUnique(consumables.map((c) => c.itemId))) {
    return fail('invalid_consumables');
  }
  for (const { itemId, thresholdPercent, maxUses } of consumables) {
    const when = content.items.get(itemId)?.consumable?.trigger;
    if (!when) return fail('invalid_consumables');
    if (maxUses !== null && !(Number.isSafeInteger(maxUses) && maxUses > 0)) return fail('invalid_settings');
    if (
      when.type === 'hpBelow'
        ? !Number.isInteger(thresholdPercent) || thresholdPercent! < when.minPercent || thresholdPercent! > when.maxPercent
        : thresholdPercent !== null
    ) {
      return fail('invalid_settings');
    }
  }
  if (rounds !== null && !(Number.isSafeInteger(rounds) && rounds > 0)) return fail('invalid_settings');
  if (!playableBattle(draft, content, dungeonId) || !prepareParty(draft, content, setup)) return fail('not_configured');
  return ok(undefined);
}

/** 派遣隊伍。首輪條件不足時，依設定拒絕派遣或直接進入等待。 */
export function startCombat(tx: Tx, request: CombatSetup): Result {
  const { draft } = tx;
  if (draft.combat) return fail('combat_running');
  const valid = validateSetup(tx, request);
  if (!valid.ok) return valid;
  const setup = structuredClone(request);
  const combat: CombatState = {
    setup,
    round: 0,
    stopAfterRound: false,
    phase: { kind: 'waiting', since: draft.lastSimulatedAt, reason: 'gold' },
  };
  draft.combat = combat;
  draft.combatSetup = structuredClone(setup);
  for (const id of setup.adventurerIds) draft.adventurers[id]!.assignment = { kind: 'combat' };
  const blocked = beginRound(tx, combat);
  if (blocked === null) return ok(undefined);
  return fail(blocked === 'gold' ? 'insufficient_gold' : blocked === 'supplies' ? 'supplies_short' : 'not_configured');
}

/**
 * 重新驗證條件、支付薪資並建立新快照（§3）。
 * 條件不足且設定為等待時轉為等待；需要停止時回傳原因，由呼叫端處理。
 */
function beginRound(tx: Tx, combat: CombatState): 'gold' | 'supplies' | 'unavailable' | null {
  const { draft, content } = tx;
  const { setup } = combat;
  const battle = playableBattle(draft, content, setup.dungeonId);
  const party = battle && prepareParty(draft, content, setup);
  if (!battle || !party) return 'unavailable';
  const wait = (reason: 'gold' | 'supplies'): null => {
    if (combat.phase.kind !== 'waiting' || combat.phase.reason !== reason) {
      combat.phase = { kind: 'waiting', since: draft.lastSimulatedAt, reason };
    }
    return null;
  };
  if (setup.onSupplyShort !== 'continue' && missingSupplies(draft, setup).length > 0) {
    return setup.onSupplyShort === 'wait' ? wait('supplies') : 'supplies';
  }
  if (!spendGold(tx, party.wage).ok) return setup.onGoldShort === 'wait' ? wait('gold') : 'gold';

  const run = startBattle(tx, {
    dungeonId: setup.dungeonId,
    monsterIds: battle.monsterIds,
    timeLimitMs: battle.timeLimitMs,
    base: party.base,
    skills: party.skills,
    crewStages: party.crewStages,
    consumables: setup.consumables.map((c) => ({ ...c, uses: 0, readyAt: 0 })),
  });
  if (!run) return 'unavailable'; // playableBattle 已確認魔物完整，理論上不會發生
  combat.phase = { kind: 'fighting', run };
  combat.round += 1;
  draft.combatRecord.attempts += 1;
  record(tx, run, (t) => (t.wages += party.wage));
  return null;
}

/** 結束派遣並釋放人員與神器；設定保留於 combatSetup。 */
function stopCombat(tx: Tx, reason: CombatStopReason): void {
  const { draft, events } = tx;
  const { combat } = draft;
  if (!combat) return;
  const { dungeonId, adventurerIds } = combat.setup;
  for (const id of adventurerIds) {
    const adventurer = draft.adventurers[id];
    if (adventurer) adventurer.assignment = { kind: 'idle' };
  }
  draft.combat = null;
  draft.combatRecord.lastStop = { reason, dungeonId, at: draft.lastSimulatedAt };
  events.push({ type: 'combatStopped', dungeonId, reason });
}

function grantClearRewards(tx: Tx, run: BattleRun): void {
  const { draft, content } = tx;
  const { dungeonId } = run.report;
  const battle = content.dungeons.get(dungeonId)?.battle;
  if (!battle) return;
  const first = (draft.dungeonClears[dungeonId] ?? 0) === 0;
  recordDungeonClear(tx, dungeonId);
  const pay = (gold: number): void => {
    if (earnGold(tx, gold).ok) record(tx, run, (t) => (t.gold += gold));
  };
  const { clearReward, firstClearReward } = battle;
  pay(Math.round(applyPercent(clearReward.gold, rewardBonus(run, 'goldGain'))));
  grantExp(tx, run, Math.round(applyPercent(clearReward.exp, rewardBonus(run, 'expGain'))));
  grantLoot(tx, run, clearReward.items, []);
  rollDrops(tx, run, clearReward.drops);
  if (!first) return;
  // 首次獎勵固定發放，不受任何加成（F-13a）。
  pay(firstClearReward.gold);
  grantExp(tx, run, firstClearReward.exp);
  grantLoot(tx, run, firstClearReward.items, firstClearReward.artifactIds);
}

/** 結算一輪並決定下一步；獎勵、統計與後續派遣在同一交易內完成。 */
function finishRound(tx: Tx, combat: CombatState, run: BattleRun, outcome: BattleOutcome): void {
  const { combatRecord, lastSimulatedAt } = tx.draft;
  if (outcome === 'cleared') {
    combatRecord.clears += 1;
    grantClearRewards(tx, run);
  } else if (outcome === 'retreated') combatRecord.retreats += 1;
  else if (outcome !== 'unavailable') combatRecord.failures += 1;
  logOutcome(tx, run, outcome);
  combatRecord.lastRun = { ...run.report, endedAt: lastSimulatedAt, outcome };

  if (outcome !== 'cleared') stopCombat(tx, outcome);
  else if (combat.setup.rounds !== null && combat.round >= combat.setup.rounds) stopCombat(tx, 'completed');
  else if (combat.stopAfterRound) stopCombat(tx, 'requested');
  else {
    const blocked = beginRound(tx, combat);
    if (blocked) stopCombat(tx, blocked);
  }
}

/** 戰鬥下一個事件的絕對時間；沒有進行中的戰鬥時為 null。 */
export function nextCombatTime(tx: Pick<Tx, 'draft' | 'content'>): number | null {
  const phase = tx.draft.combat?.phase;
  return phase?.kind === 'fighting' ? phase.run.startedAt + nextBattleTime(tx.content, phase.run) : null;
}

/** 處理一個戰鬥事件；回傳資源是否可能改變。 */
export function stepCombat(tx: Tx): boolean {
  const { combat } = tx.draft;
  if (combat?.phase.kind !== 'fighting') return false;
  const { run } = combat.phase;
  const { outcome, touched } = stepBattle(tx, run);
  if (outcome) finishRound(tx, combat, run, outcome);
  return touched;
}

/** 等待薪資或消耗品時，條件滿足即開始下一輪；回傳狀態是否改變。 */
export function resumeCombat(tx: Tx): boolean {
  const { combat } = tx.draft;
  if (combat?.phase.kind !== 'waiting') return false;
  const blocked = beginRound(tx, combat);
  if (blocked) stopCombat(tx, blocked);
  return tx.draft.combat?.phase.kind !== 'waiting';
}

/** 設定本輪完成後停止；等待中沒有進行的輪次，因此立即停止。 */
export function requestStop(tx: Tx, stop: boolean): Result {
  const { combat } = tx.draft;
  if (!combat) return fail('no_combat');
  if (stop && combat.phase.kind === 'waiting') stopCombat(tx, 'requested');
  else combat.stopAfterRound = stop;
  return ok(undefined);
}

/** 立即撤退（F-6）。round 為玩家確認時的輪次，若已進入下一輪則要求重新確認。 */
export function retreat(tx: Tx, round: number): Result {
  const { combat } = tx.draft;
  if (combat?.phase.kind !== 'fighting') return fail('no_combat');
  if (combat.round !== round) return fail('stale_request');
  const { run } = combat.phase;
  run.clock = Math.max(run.clock, tx.draft.lastSimulatedAt - run.startedAt);
  finishRound(tx, combat, run, 'retreated');
  return ok(undefined);
}
