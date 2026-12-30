import { describe, expect, it } from 'vitest';
import { addToSums, deriveStats, effectivePoints, emptySums, partyBase, strikeDamage } from '../src/domain/battleStats';
import { prepareParty } from '../src/domain/combat';
import { applyPercent, randomRound, rollPercent } from '../src/domain/effects';
import { createRng } from '../src/domain/rng';
import { ok } from '../src/domain/types';
import type {
  BattleLogEntry,
  BattleStats,
  CombatEffect,
  CombatSetup,
  CombatSkill,
  ConsumableDef,
  ContentPack,
  DungeonBattle,
  GameState,
  MonsterProfile,
  StageProfile,
} from '../src/domain/types';
import { validateContent } from '../src/domain/validateContent';
import { validateState } from '../src/persistence/validateState';
import { advanceTo } from '../src/simulation/advance';
import { runCommand, transact } from '../src/state/commands';
import type { Command } from '../src/state/commands';
import { SEED, T0, apply, demoContent, formalContent, newDemo, withConfig } from './helpers';

// ───────────── 可控的戰鬥場景 ─────────────

const HERO = 'grace';
const ALLY = 'albert_darkforge';

interface Arena {
  hero?: Partial<StageProfile>;
  monsters?: (Partial<MonsterProfile> & { hp: number })[];
  battle?: Partial<DungeonBattle>;
  artifactSkills?: Omit<CombatSkill, 'id' | 'name'>[];
  consumables?: Record<string, ConsumableDef>;
  baseCrit?: number;
}

const heroProfile: StageProfile = {
  attributes: { strength: 5, intellect: 0, skill: 0, charm: 0 },
  hp: 100,
  wage: 10,
  professionIds: ['p_attack'],
  shopSkills: [],
  combatSkills: [],
  abilityNotes: [],
};
const convert = (id: string, stat: string) => ({
  id,
  name: id,
  conversionPercent: { strength: { physicalDamage: 100 }, intellect: { [stat]: 100 }, skill: { attackSpeed: 100 }, charm: {} },
});

/** 預設：每 5 秒造成 50 物理傷害、不爆擊；魔物不會造成傷害。 */
function arena({ hero, monsters = [{ hp: 100 }], battle, artifactSkills = [], consumables = {}, baseCrit = 0 }: Arena = {}): ContentPack {
  const profile = { ...heroProfile, ...hero };
  const content: ContentPack = {
    ...withConfig({ combatBaseCritPercent: baseCrit }),
    professions: new Map([convert('p_attack', 'magicDamage'), convert('p_heal', 'regeneration')].map((p) => [p.id, p])),
    adventurers: new Map(
      [...demoContent.adventurers].map(([id, def]) => [
        id,
        id === HERO ? { ...def, stages: { N: profile, E: { ...profile, hp: 300, wage: 25 }, L: profile } } : { ...def, stages: { N: heroProfile, E: heroProfile, L: heroProfile } },
      ]),
    ),
    monsterSpecies: new Map([
      [
        'dummy',
        {
          id: 'dummy',
          name: '假人',
          base: { physicalDamage: 0, magicDamage: 0, physicalDefense: 0, magicDefense: 0, critRatePercent: 0, regeneration: 0, attackIntervalMs: 5000, exp: 0 },
        },
      ],
    ]),
    monsters: new Map(monsters.map((overrides, i) => [`m${i}`, { id: `m${i}`, name: `魔物${i}`, speciesId: 'dummy', overrides }])),
    dungeons: new Map([
      ...demoContent.dungeons,
      [
        'arena',
        {
          id: 'arena',
          name: '測試場',
          kind: 'normal',
          collectionGp: null,
          description: '',
          clue: 'x',
          battle: {
            monsterIds: monsters.map((_, i) => `m${i}`),
            timeLimitMs: 600_000,
            unlockCondition: null,
            clearReward: { gold: 0, exp: 0, items: [], drops: [] },
            firstClearReward: { gold: 0, exp: 0, items: [], artifactIds: [] },
            ...battle,
          },
        },
      ],
    ]),
    artifacts: new Map([
      ...demoContent.artifacts,
      ...artifactSkills.map(
        (skill, i) =>
          [`relic${i}`, { id: `relic${i}`, name: `遺物${i}`, description: '', clue: 'x', kind: 'combat', skills: [{ ...skill, id: 's', name: `技能${i}` }] }] as const,
      ),
    ]),
    items: new Map([...demoContent.items].map(([id, item]) => [id, consumables[id] ? { ...item, consumable: consumables[id] } : item])),
  };
  // demo 地牢的魔物不在此場景內，只檢查測試場本身。
  expect(validateContent(content).filter((p) => p.includes('arena') || p.includes('relic') || p.startsWith('monster:') || p.startsWith('item:'))).toEqual([]);
  return content;
}

const setup = (patch: Partial<CombatSetup> = {}): CombatSetup => ({
  dungeonId: 'arena',
  adventurerIds: [HERO],
  artifactIds: [],
  consumables: [],
  rounds: 1,
  onGoldShort: 'stop',
  onSupplyShort: 'continue',
  ...patch,
});
const start = (patch: Partial<CombatSetup> = {}): Command => ({ type: 'combat/start', setup: setup(patch) });
const run = (state: GameState, command: Command, content: ContentPack) => transact(state, content, (tx) => runCommand(tx, command));
const must = (state: GameState, command: Command, content: ContentPack): GameState => {
  const next = apply(state, (tx) => runCommand(tx, command), content).state;
  expect(validateState(next)).toEqual([]);
  return next;
};
const advance = (state: GameState, ms: number, content: ContentPack): GameState => {
  const next = apply(
    state,
    (tx) => {
      advanceTo(tx, T0 + ms);
      return ok(undefined);
    },
    content,
  ).state;
  expect(validateState(next)).toEqual([]);
  return next;
};
const give = (state: GameState, itemId: string, count: number, content: ContentPack) => must(state, { type: 'demo/depositItem', itemId, count }, content);
const equip = (content: ContentPack, count: number): GameState => {
  let state = newDemo();
  for (let i = 0; i < count; i += 1) state = must(state, { type: 'demo/obtainArtifact', artifactId: `relic${i}` }, content);
  return state;
};
const runOf = (state: GameState) => {
  if (state.combat?.phase.kind !== 'fighting') throw new Error('沒有進行中的戰鬥');
  return state.combat.phase.run;
};
const logOf = (state: GameState): BattleLogEntry[] => (state.combat?.phase.kind === 'fighting' ? runOf(state).report.log : (state.combatRecord.lastRun?.log ?? []));
const timesOf = (state: GameState, kind: BattleLogEntry['kind'], by?: string): number[] =>
  logOf(state)
    .filter((e) => e.kind === kind && (by === undefined || ('by' in e && e.by === by)))
    .map((e) => Math.round(e.at * 1000) / 1000);
const stat = (key: Extract<CombatEffect, { kind: 'stat' }>['stat'], value: number, target: 'self' | 'opponent' = 'self'): CombatEffect => ({
  kind: 'stat',
  target,
  stat: key,
  value,
});
const potion = (patch: Partial<ConsumableDef> = {}): ConsumableDef => ({
  trigger: { type: 'hpBelow', defaultPercent: 50, minPercent: 10, maxPercent: 90 },
  durationMs: null,
  cooldownMs: 0,
  effects: [{ kind: 'heal', value: 30 }],
  ...patch,
});
const use = (itemId: string, thresholdPercent: number | null = null, maxUses: number | null = null) => ({ itemId, thresholdPercent, maxUses });

// ───────────── 純公式 ─────────────

describe('職業轉換與能力（F-1、F-2）', () => {
  const { config } = formalContent;
  const profession = (id: string, conversionPercent: object) => ({
    id,
    name: id,
    conversionPercent: { strength: {}, intellect: {}, skill: {}, charm: {}, ...conversionPercent },
  });
  const berserker = profession('b', { strength: { physicalDamage: 100 } });
  const knight = profession('k', { strength: { physicalDefense: 100 } });
  const attributes = (strength: number, intellect = 0, skill = 0) => ({ strength, intellect, skill, charm: 10 });

  it('單職 100%、雙職各 50%；多人加總（規格範例）', () => {
    expect(effectivePoints([{ attributes: attributes(5), professions: [berserker] }])).toMatchObject({ physicalDamage: 5, physicalDefense: 0 });
    const dual = { attributes: attributes(10), professions: [berserker, knight] };
    expect(effectivePoints([dual])).toMatchObject({ physicalDamage: 5, physicalDefense: 5 });
    expect(effectivePoints([dual, { attributes: attributes(5), professions: [berserker] }]).physicalDamage).toBe(10);
  });

  it('可部分轉換或零轉換，中途不取整', () => {
    const partial = profession('p', { strength: { physicalDamage: 30, physicalDefense: 25 } });
    expect(effectivePoints([{ attributes: attributes(5), professions: [partial, knight] }])).toMatchObject({ physicalDamage: 0.75, physicalDefense: 3.125 });
    expect(Object.values(effectivePoints([{ attributes: attributes(10, 10, 10), professions: [profession('z', {})] }])).every((v) => v === 0)).toBe(true);
  });

  it('滿編 6 人攻速極值為 1.25 秒，爆擊極值為 35%', () => {
    const party = (key: string) =>
      deriveStats(
        partyBase(effectivePoints(Array.from({ length: 6 }, () => ({ attributes: attributes(0, 0, 10), professions: [profession('s', { skill: { [key]: 100 } })] }))), 1, config),
        emptySums(),
        config,
      );
    expect(party('attackSpeed')).toMatchObject({ attackIntervalMs: 1250, critRate: 5 });
    expect(party('critRate')).toMatchObject({ attackIntervalMs: 5000, critRate: 35 });
  });

  const stats = (patch: Partial<BattleStats>): BattleStats => ({
    maxHp: 100,
    physicalDamage: 0,
    magicDamage: 0,
    physicalDefense: 0,
    magicDefense: 0,
    critRate: 0,
    critDamage: 200,
    regeneration: 0,
    attackIntervalMs: 5000,
    immune: [],
    ...patch,
  });

  it('物理與魔法各自減傷，共用一次爆擊，最後才四捨五入（規格範例 92／183）', () => {
    const attacker = stats({ physicalDamage: 100, magicDamage: 50 });
    const target = stats({ physicalDefense: 50, magicDefense: 100 });
    expect(strikeDamage(attacker, target, false, config)).toBe(92);
    expect(strikeDamage(attacker, target, true, config)).toBe(183);
  });

  it('最低傷害 1；免疫只擋對應傷害；無傷害能力為 0', () => {
    const wall = stats({ physicalDefense: 1e6, magicDefense: 1e6 });
    expect(strikeDamage(stats({ physicalDamage: 1, magicDamage: 1 }), wall, false, config)).toBe(1);
    expect(strikeDamage(stats({ physicalDamage: 40, magicDamage: 10 }), stats({ immune: ['physical'] }), false, config)).toBe(10);
    expect(strikeDamage(stats({ physicalDamage: 40 }), stats({ immune: ['physical'] }), true, config)).toBe(0);
    expect(strikeDamage(stats({}), stats({}), true, config)).toBe(0);
  });

  it('同類加算、爆擊率限制 0～100%、攻速有下限', () => {
    const base = partyBase(effectivePoints([{ attributes: attributes(10), professions: [berserker] }]), 100, config);
    const derive = (...effects: CombatEffect[]) => {
      const sums = emptySums();
      for (const e of effects) addToSums(sums, e);
      return deriveStats(base, sums, config);
    };
    expect(derive(stat('physicalDamage', 20), stat('physicalDamage', 50), stat('physicalDamage', 100)).physicalDamage).toBe(270);
    expect(derive(stat('physicalDamage', 50), stat('physicalDamage', -80)).physicalDamage).toBe(70);
    expect(derive(stat('physicalDamage', -300)).physicalDamage).toBe(0);
    expect(derive(stat('critRate', 500)).critRate).toBe(100);
    expect(derive(stat('critRate', -50)).critRate).toBe(0);
    expect(derive(stat('critRate', -50), { kind: 'fixedCritRate', target: 'self', value: 100 }).critRate).toBe(100);
    expect(derive(stat('attackSpeed', -500)).attackIntervalMs).toBe(50_000);
  });

  it('掉落機率為相對加成；數量小數轉為機率，整數不消耗亂數（F-9e、F-9f）', () => {
    expect(applyPercent(1, 50 + 50)).toBe(2);
    const rng = createRng(SEED);
    const before = [...rng];
    expect([randomRound(3, rng), rollPercent(100, rng), rollPercent(0, rng)]).toEqual([3, true, false]);
    expect(rng).toEqual(before);
    const total = Array.from({ length: 20_000 }, () => randomRound(2.8, rng));
    expect(new Set(total)).toEqual(new Set([2, 3]));
    expect(total.reduce((a, b) => a + b, 0) / total.length).toBeCloseTo(2.8, 1);
  });
});

// ───────────── 時序 ─────────────

describe('戰鬥時序（F-2）', () => {
  it('首擊等待完整間隔；擊殺後立即換下一隻，隊伍計時延續', () => {
    const content = arena({ monsters: [{ hp: 100 }, { hp: 60, attackIntervalMs: 3000 }] });
    const state = advance(must(newDemo(), start(), content), 60_000, content);
    expect(timesOf(state, 'attack', 'party')).toEqual([5000, 10_000, 15_000, 20_000]);
    // 第一隻：5 秒攻擊一次後於 10 秒死亡，同時的攻擊取消；第二隻自 10 秒起算 3 秒間隔。
    expect(timesOf(state, 'attack', 'monster')).toEqual([5000, 13_000, 16_000, 19_000]);
    expect(timesOf(state, 'monster')).toEqual([0, 10_000]);
    expect(state.combatRecord).toMatchObject({ attempts: 1, clears: 1, lastRun: { outcome: 'cleared' }, lastStop: { reason: 'completed' } });
    expect(state.combatRecord.lastRun!.endedAt).toBe(T0 + 20_000);
  });

  it('同時間：隊伍攻擊 → 隊伍回復 → 魔物攻擊；回復不超過上限', () => {
    const content = arena({
      hero: { attributes: { strength: 5, intellect: 2, skill: 0, charm: 0 }, professionIds: ['p_heal'] },
      monsters: [{ hp: 1000, physicalDamage: 30 }],
    });
    const state = advance(must(newDemo(), start(), content), 10_000, content);
    expect(logOf(state).map((e) => [e.at, e.kind, 'by' in e ? e.by : null])).toEqual([
      [0, 'monster', null],
      [5000, 'attack', 'party'],
      [5000, 'attack', 'monster'], // 滿血時回復不產生紀錄
      [10_000, 'attack', 'party'],
      [10_000, 'heal', 'party'],
      [10_000, 'attack', 'monster'],
    ]);
    expect(runOf(state).party.hp).toBe(100 - 30 + 20 - 30);
  });

  it('攻速改變時保留已累積的進度比例（規格範例 2 秒 40% → 剩 1.5 秒）', () => {
    // 消耗品於 2 秒時使攻速加倍，持續 60 秒。
    const content = arena({
      monsters: [{ hp: 1000, physicalDamage: 60, attackIntervalMs: 2000 }],
      hero: { hp: 100 },
      consumables: { torch: potion({ durationMs: 60_000, effects: [stat('attackSpeed', 100), { kind: 'immunity', target: 'self', damage: 'physical' }] }) },
    });
    const state = advance(must(give(newDemo(), 'torch', 1, content), start({ consumables: [use('torch', 50)] }), content), 8000, content);
    expect(timesOf(state, 'item')).toEqual([2000]);
    expect(timesOf(state, 'attack', 'party')).toEqual([3500, 6000]);
  });

  it('加速到期時同樣按比例恢復，離線也不遺漏', () => {
    const content = arena({
      monsters: [{ hp: 1000 }],
      artifactSkills: [{ trigger: 'dungeonStart', durationMs: 4000, cooldownMs: 0, effects: [{ effect: stat('attackSpeed', 100) }] }],
    });
    const state = advance(must(equip(content, 1), start({ artifactIds: ['relic0'] }), content), 12_000, content);
    // 2500 第一擊；4000 時累積 60%，剩餘 40% 以 5 秒週期計 2 秒。
    expect(timesOf(state, 'attack', 'party')).toEqual([2500, 6000, 11_000]);
  });

  it('限時最後一刻擊殺算通關；時限已到則失敗，切換魔物不重置時限', () => {
    const at = (timeLimitMs: number) => {
      const content = arena({ monsters: [{ hp: 100 }, { hp: 100 }], battle: { timeLimitMs } });
      return advance(must(newDemo(), start({ rounds: null }), content), 20_000, content).combatRecord;
    };
    expect(at(20_000)).toMatchObject({ clears: 1, failures: 0 });
    expect(at(19_999)).toMatchObject({ clears: 0, failures: 1, lastRun: { outcome: 'timeout' }, lastStop: { reason: 'timeout' } });
  });

  it('爆擊每次攻擊獨立判定', () => {
    const content = arena({ monsters: [{ hp: 1e7 }], battle: { timeLimitMs: 1e9 }, baseCrit: 30, hero: { attributes: { strength: 10, intellect: 0, skill: 10, charm: 0 } } });
    const loose = { ...content, config: { ...content.config, battleLogLimit: 1e6 } };
    const attacks = logOf(advance(must(newDemo(), start(), loose), 40_000_000, loose)).filter((e) => e.kind === 'attack' && e.by === 'party');
    expect(attacks.length).toBeGreaterThan(8000);
    expect(attacks.filter((e) => e.kind === 'attack' && e.crit).length / attacks.length).toBeCloseTo(0.3, 1);
    expect(new Set(attacks.map((e) => (e.kind === 'attack' ? e.damage : 0)))).toEqual(new Set([100, 200]));
  });
});

// ───────────── 循環、薪資、停止 ─────────────

describe('派遣與循環（F-3～F-8、F-14）', () => {
  const quick = arena({ monsters: [{ hp: 50, exp: 7 }], battle: { clearReward: { gold: 4, exp: 3, items: [], drops: [] } } });

  it('每輪付薪一次；指定輪數完成後停止並釋放人員，設定保留', () => {
    const state = advance(must(newDemo(), start({ rounds: 3 }), quick), 60_000, quick);
    expect(state).toMatchObject({ gold: 1000 - 30 + 12, expPool: 30, combat: null, combatSetup: { rounds: 3, adventurerIds: [HERO] } });
    expect(state.combatRecord).toMatchObject({ attempts: 3, clears: 3, total: { wages: 30, gold: 12, exp: 30 }, lastStop: { reason: 'completed' } });
    expect(state.adventurers[HERO]?.assignment).toEqual({ kind: 'idle' });
  });

  it('無限重複；要求本輪後停止可取消', () => {
    let state = must(newDemo(), start({ rounds: null }), quick);
    state = must(advance(state, 52_000, quick), { type: 'combat/stopAfterRound', stop: true }, quick);
    state = must(state, { type: 'combat/stopAfterRound', stop: false }, quick);
    expect(state.combat?.round).toBe(11);
    state = must(state, { type: 'combat/stopAfterRound', stop: true }, quick);
    const stopped = advance(state, 100_000, quick);
    expect(stopped.combatRecord).toMatchObject({ clears: 11, lastStop: { reason: 'requested' } });
    expect(run(stopped, { type: 'combat/stopAfterRound', stop: true }, quick)).toMatchObject({ error: 'no_combat' });
  });

  it('金幣不足：停止，或等待並於金幣足夠時自動恢復，不重複計費', () => {
    const poor = { ...newDemo(), gold: 15 };
    expect(run({ ...poor, gold: 9 }, start(), quick)).toMatchObject({ error: 'insufficient_gold' });
    expect(advance(must(poor, start({ rounds: null }), quick), 60_000, quick)).toMatchObject({ gold: 9, combat: null, combatRecord: { lastStop: { reason: 'gold' } } });

    let state = advance(must(poor, start({ rounds: null, onGoldShort: 'wait' }), quick), 60_000, quick);
    expect(state).toMatchObject({ gold: 9, combat: { round: 1, phase: { kind: 'waiting', reason: 'gold', since: T0 + 5000 } } });
    expect(state.adventurers[HERO]?.assignment).toEqual({ kind: 'combat' });
    state = must(state, { type: 'demo/grantGold', amount: 1 }, quick);
    expect(state).toMatchObject({ gold: 0, combat: { round: 2, phase: { kind: 'fighting' } } });
    expect(runOf(state).startedAt).toBe(T0 + 60_000);
  });

  it('等待中要求停止會立即釋放，不扣費', () => {
    const waiting = must({ ...newDemo(), gold: 3 }, start({ onGoldShort: 'wait' }), quick);
    expect(waiting.combat?.phase.kind).toBe('waiting');
    expect(must(waiting, { type: 'combat/stopAfterRound', stop: true }, quick)).toMatchObject({ gold: 3, combat: null, combatRecord: { attempts: 0 } });
  });

  it('戰敗：停止循環、薪資不退、保留已得 EXP 與掉落、不給通關獎勵', () => {
    const content = arena({
      monsters: [{ hp: 50, exp: 9, drops: [{ itemId: 'slime_gel', count: 2, chancePercent: 100 }] }, { hp: 1e6, physicalDamage: 60 }],
      battle: { clearReward: { gold: 100, exp: 100, items: [], drops: [] } },
    });
    const state = advance(must(newDemo(), start({ rounds: null }), content), 600_000, content);
    expect(state).toMatchObject({ gold: 990, expPool: 9, warehouse: { slime_gel: 2 }, combat: null, dungeonClears: {} });
    expect(state.combatRecord).toMatchObject({ failures: 1, clears: 0, lastRun: { outcome: 'defeated' }, lastStop: { reason: 'defeated' } });
    expect(must(state, start(), content).combat).toMatchObject({ round: 1, phase: { run: { party: { hp: 100 } } } });
  });

  it('立即撤退：保留已得、不退薪資；已進入下一輪時需重新確認', () => {
    let state = advance(must(newDemo(), start({ rounds: null }), quick), 12_000, quick);
    expect(run(state, { type: 'combat/retreat', round: 2 }, quick)).toMatchObject({ error: 'stale_request' });
    state = must(state, { type: 'combat/retreat', round: 3 }, quick);
    expect(state).toMatchObject({ gold: 1000 - 30 + 8, expPool: 20, combat: null });
    expect(state.combatRecord).toMatchObject({ attempts: 3, clears: 2, retreats: 1, failures: 0, lastRun: { outcome: 'retreated' } });
  });

  it('戰鬥中升階：圖鑑立即更新，本輪快照不變，下一輪採新能力與新薪資', () => {
    let state = must({ ...newDemo(), expPool: 100_000 }, start({ rounds: 2 }), quick);
    const before = runOf(state);
    state = must(state, { type: 'adventurer/promote', adventurerId: HERO, to: 'E' }, quick);
    expect(runOf(state)).toEqual(before);
    expect(state).toMatchObject({ guildGp: 60, gold: 990 });
    state = advance(state, 5000, quick);
    expect(state.gold).toBe(990 + 4 - 25);
    expect(runOf(state)).toMatchObject({ party: { hp: 300 }, report: { crewStages: { [HERO]: 'E' } } });
  });

  it('薪資為成員合計，並套用常駐減免', () => {
    expect(prepareParty(newDemo(), quick, { adventurerIds: [HERO, ALLY], artifactIds: [] })?.wage).toBe(20);
    const content = arena({ artifactSkills: [{ trigger: 'passive', durationMs: null, cooldownMs: 0, effects: [{ effect: { kind: 'wage', value: -25 } }] }] });
    expect(prepareParty(newDemo(), content, { adventurerIds: [HERO], artifactIds: ['relic0'] })?.wage).toBe(8);
  });

  it('派遣限制：人數、占用、單一隊伍、解鎖與設定值', () => {
    const content = arena({ battle: { unlockCondition: { type: 'guildLevel', level: 2 } } });
    expect(run(newDemo(), start(), content)).toMatchObject({ error: 'locked' });
    const fail = (patch: Partial<CombatSetup>, state = newDemo()) => {
      const result = run(state, start(patch), quick);
      return result.ok ? 'ok' : result.error;
    };
    expect(fail({ adventurerIds: [] })).toBe('invalid_crew');
    expect(fail({ adventurerIds: [HERO, HERO] })).toBe('invalid_crew');
    let crowd = newDemo();
    crowd = must(crowd, { type: 'demo/joinAdventurer', adventurerId: 'demo_adventurer_a' }, quick);
    const four = Object.keys(crowd.adventurers);
    expect(fail({ adventurerIds: four }, crowd)).toBe('invalid_crew');
    crowd.upgrades.combatParty = 1;
    expect(fail({ adventurerIds: four }, crowd)).toBe('ok');
    for (const rounds of [0, -1, 1.5]) expect(fail({ rounds })).toBe('invalid_settings');
    expect(fail({ dungeonId: 'nope' })).toBe('unknown_id');

    const fighting = must(newDemo(), start({ rounds: null }), quick);
    expect(fail({ adventurerIds: [ALLY] }, fighting)).toBe('combat_running');
    expect(run(fighting, { type: 'commercial/start', slot: 0, actionId: 'iron_mining', adventurerIds: [HERO], artifactIds: [] }, quick)).toMatchObject({ error: 'adventurer_busy' });
  });

  it('正式角色尚無戰鬥資料時回報未設定', () => {
    const content = { ...quick, adventurers: formalContent.adventurers };
    expect(run(newDemo(), start(), content)).toMatchObject({ error: 'not_configured' });
  });

  it('更新後地牢內容消失時安全結束並釋放人員', () => {
    const state = must(newDemo(), start({ rounds: null }), quick);
    const removed = { ...quick, dungeons: demoContent.dungeons };
    expect(advance(state, 60_000, removed)).toMatchObject({ combat: null, combatRecord: { clears: 0, lastStop: { reason: 'unavailable' } } });
  });
});

// ───────────── 神器與技能 ─────────────

describe('神器與技能（F-9）', () => {
  const passive = (...effects: CombatEffect[]) => ({ trigger: 'passive' as const, durationMs: null, cooldownMs: 0, effects: effects.map((effect) => ({ effect })) });

  it('戰鬥型與商業型不可混用；同一件不可同時配置兩處；最多 2 件', () => {
    const content = arena({ artifactSkills: [passive(), passive(), passive()] });
    const state = must(equip(content, 3), { type: 'demo/obtainArtifact', artifactId: 'demo_artifact_a' }, content);
    expect(run(state, start({ artifactIds: ['demo_artifact_a'] }), content)).toMatchObject({ error: 'invalid_artifacts' });
    expect(run(state, start({ artifactIds: ['relic0', 'relic1', 'relic2'] }), content)).toMatchObject({ error: 'invalid_artifacts' });
    expect(run(state, { type: 'commercial/start', slot: 0, actionId: 'iron_mining', adventurerIds: [ALLY], artifactIds: ['relic0'] }, content)).toMatchObject({ error: 'invalid_artifacts' });
    expect(must(state, start({ artifactIds: ['relic0', 'relic1'] }), content).combat?.setup.artifactIds).toHaveLength(2);
  });

  it('兩件神器同類加算；常駐減益會套用到每一隻魔物', () => {
    const content = arena({
      monsters: [{ hp: 100, physicalDefense: 100 }, { hp: 100, physicalDefense: 100 }],
      artifactSkills: [passive(stat('physicalDamage', 50)), passive(stat('physicalDamage', 50), stat('physicalDefense', -100, 'opponent'))],
    });
    const state = advance(must(equip(content, 2), start({ artifactIds: ['relic0', 'relic1'] }), content), 10_000, content);
    expect(logOf(state).flatMap((e) => (e.kind === 'attack' && e.by === 'party' ? [e.damage] : []))).toEqual([100, 100]);
  });

  it('觸發時機：每隻魔物開始、冷卻與持續時間；同一來源不疊加', () => {
    const content = arena({
      monsters: [{ hp: 50 }, { hp: 50 }, { hp: 200 }],
      artifactSkills: [{ trigger: 'monsterStart', durationMs: 60_000, cooldownMs: 8000, effects: [{ effect: stat('physicalDamage', 10) }] }],
    });
    const state = advance(must(equip(content, 1), start({ artifactIds: ['relic0'] }), content), 14_000, content);
    expect(timesOf(state, 'skill')).toEqual([0, 10_000]); // 5 秒換魔物時仍在冷卻
    expect(runOf(state).effects).toHaveLength(1);
    expect(runOf(state).party.stats.physicalDamage).toBeCloseTo(55);
  });

  it('致命一擊的爆擊照常觸發；對敵方的效果不會帶到下一隻魔物', () => {
    const content = arena({
      monsters: [{ hp: 100 }, { hp: 1000 }],
      baseCrit: 100,
      artifactSkills: [{ trigger: 'crit', durationMs: 60_000, cooldownMs: 60_000, effects: [{ effect: stat('attackSpeed', 100) }, { effect: stat('physicalDefense', -50, 'opponent') }] }],
    });
    const state = advance(must(equip(content, 1), start({ artifactIds: ['relic0'] }), content), 8000, content);
    expect(timesOf(state, 'attack', 'party')).toEqual([5000, 7500]);
    expect(runOf(state).effects).toHaveLength(1);
  });

  it('角色技能可依任一四維計算，與職業無關', () => {
    const song: CombatSkill = { id: 'song', name: '戰歌', trigger: 'passive', durationMs: null, cooldownMs: 0, effects: [{ effect: stat('physicalDamage', 10), scale: { attribute: 'charm', perPoint: 5 } }] };
    const content = arena({ hero: { attributes: { strength: 5, intellect: 0, skill: 0, charm: 8 }, combatSkills: [song] } });
    expect(runOf(must(newDemo(), start(), content)).party.stats.physicalDamage).toBe(75);
  });

  it('魔物技能只在該魔物存活時常駐；其造成的限時減益依自身時間結束', () => {
    const slow: CombatSkill = { id: 'slow', name: '減速', trigger: 'monsterStart', durationMs: 7000, cooldownMs: 0, effects: [{ effect: stat('physicalDamage', -50, 'opponent') }] };
    const aura: CombatSkill = { id: 'aura', name: '威壓', trigger: 'passive', durationMs: null, cooldownMs: 0, effects: [{ effect: { kind: 'immunity', target: 'opponent', damage: 'magic' } }] };
    const content = arena({ monsters: [{ hp: 25, skills: [slow, aura] }, { hp: 200 }] });
    let state = advance(must(newDemo(), start(), content), 1000, content);
    expect(runOf(state).party.stats).toMatchObject({ physicalDamage: 25, immune: ['magic'] });
    state = advance(state, 6000, content);
    expect(runOf(state).party.stats).toMatchObject({ physicalDamage: 25, immune: [] });
    expect(runOf(advance(state, 7000, content)).party.stats.physicalDamage).toBe(50);
  });
});

// ───────────── 消耗品 ─────────────

describe('消耗品（F-10）', () => {
  const hit = { hp: 1e6, physicalDamage: 30 };

  it('依門檻使用並直接扣倉庫；使用後先更新狀態，第二格不再觸發', () => {
    const content = arena({ monsters: [hit], consumables: { healing_potion: potion({ effects: [{ kind: 'heal', value: 40 }] }), herb: potion() } });
    let state = { ...newDemo(), upgrades: { ...newDemo().upgrades, combatConsumables: 1 } };
    state = give(give(state, 'healing_potion', 2, content), 'herb', 2, content);
    state = advance(must(state, start({ consumables: [use('healing_potion', 50), use('herb', 50)] }), content), 10_000, content);
    expect(state.warehouse).toEqual({ healing_potion: 1, herb: 2 });
    expect(runOf(state)).toMatchObject({ party: { hp: 100 - 60 + 40 }, consumables: [{ uses: 1 }, { uses: 0 }] });
    expect(state.combatRecord.total.consumables).toEqual({ healing_potion: 1 });
  });

  it('門檻可由玩家調整但限於允許範圍；不可重複配置或超過欄位數', () => {
    const content = arena({ monsters: [hit], consumables: { healing_potion: potion(), herb: potion() } });
    const error = (consumables: CombatSetup['consumables']) => {
      const result = run(newDemo(), start({ consumables }), content);
      return result.ok ? 'ok' : result.error;
    };
    expect(error([use('healing_potion', 10)])).toBe('ok');
    for (const t of [9, 91, 50.5, null]) expect(error([use('healing_potion', t)])).toBe('invalid_settings');
    expect(error([use('healing_potion', 50, 0)])).toBe('invalid_settings');
    expect(error([use('healing_potion', 50), use('herb', 50)])).toBe('invalid_consumables');
    expect(error([use('iron_ore')])).toBe('invalid_consumables');
    const wide = { ...newDemo(), upgrades: { ...newDemo().upgrades, combatConsumables: 2 } };
    expect(run(wide, start({ consumables: [use('herb', 50), use('herb', 40)] }), content)).toMatchObject({ error: 'invalid_consumables' });
  });

  it('冷卻、持續效果與使用上限；冷卻完成時自行觸發，不依賴其他事件', () => {
    const buff = (patch: Partial<ConsumableDef>) =>
      arena({ monsters: [{ hp: 1e6 }], consumables: { torch: potion({ trigger: { type: 'ready' }, effects: [stat('physicalDamage', 10)], ...patch }) } });
    const uses = (content: ContentPack, maxUses: number | null = null) =>
      timesOf(advance(must(give(newDemo(), 'torch', 99, content), start({ consumables: [use('torch', null, maxUses)] }), content), 12_000, content), 'item');
    expect(uses(buff({ durationMs: 1000, cooldownMs: 3300 }))).toEqual([0, 3300, 6600, 9900]);
    expect(uses(buff({ durationMs: 4100, cooldownMs: 1000 }))).toEqual([0, 4100, 8200]); // 效果未結束不重複使用
    expect(uses(buff({ durationMs: 1000, cooldownMs: 3300 }), 2)).toEqual([0, 3300]);
  });

  it('換魔物不重置冷卻，新的一輪重置冷卻、次數與效果', () => {
    const content = arena({
      monsters: [{ hp: 50 }, { hp: 50 }],
      consumables: { torch: potion({ trigger: { type: 'monsterStart' }, durationMs: 1000, cooldownMs: 9000, effects: [stat('physicalDefense', 10)] }) },
    });
    const state = advance(must(give(newDemo(), 'torch', 9, content), start({ rounds: null, consumables: [use('torch')] }), content), 25_000, content);
    expect(state.warehouse.torch).toBe(6); // 每輪 10 秒，只有各輪開場使用
  });

  it('地牢開始類在首擊前生效；HP 歸零不會用藥水復活', () => {
    const scroll = arena({ monsters: [{ hp: 100 }], consumables: { attack_scroll: potion({ trigger: { type: 'dungeonStart' }, durationMs: 9000, effects: [stat('physicalDamage', 100)] }) } });
    const quick = advance(must(give(newDemo(), 'attack_scroll', 1, scroll), start({ consumables: [use('attack_scroll')] }), scroll), 5000, scroll);
    expect(quick).toMatchObject({ warehouse: {}, combatRecord: { clears: 1 } });
    const lethal = arena({ monsters: [{ hp: 1e6, physicalDamage: 200 }], consumables: { healing_potion: potion() } });
    const dead = advance(must(give(newDemo(), 'healing_potion', 5, lethal), start({ consumables: [use('healing_potion', 90)] }), lethal), 5000, lethal);
    expect(dead).toMatchObject({ warehouse: { healing_potion: 5 }, combatRecord: { failures: 1 } });
  });

  it('缺品策略：繼續、本輪後停止、本輪後等待補足；不中斷當前輪', () => {
    const content = arena({ monsters: [{ hp: 100 }], consumables: { torch: potion({ trigger: { type: 'dungeonStart' }, durationMs: 1000, effects: [stat('physicalDefense', 1)] }) } });
    const after = (onSupplyShort: CombatSetup['onSupplyShort']) =>
      advance(must(give(newDemo(), 'torch', 1, content), start({ rounds: null, consumables: [use('torch')], onSupplyShort }), content), 25_000, content);
    expect(after('continue').combatRecord).toMatchObject({ clears: 2, total: { consumables: { torch: 1 } } });
    expect(after('stop')).toMatchObject({ combat: null, combatRecord: { clears: 1, lastStop: { reason: 'supplies' } } });
    const waiting = after('wait');
    expect(waiting).toMatchObject({ gold: 990, combat: { phase: { kind: 'waiting', reason: 'supplies' } } });
    expect(give(waiting, 'torch', 1, content)).toMatchObject({ gold: 980, warehouse: {}, combat: { round: 2, phase: { kind: 'fighting' } } });
    expect(run(newDemo(), start({ consumables: [use('torch')], onSupplyShort: 'stop' }), content)).toMatchObject({ error: 'supplies_short' });
  });
});

// ───────────── 掉落、獎勵、暫存 ─────────────

describe('掉落與通關獎勵（F-12、F-13）', () => {
  it('各項獨立判定；已持有神器不再掉落', () => {
    const content = arena({
      monsters: [{ hp: 50, drops: [{ itemId: 'slime_gel', count: 1, chancePercent: 100 }, { itemId: 'wolf_fang', count: 1, chancePercent: 100 }, { itemId: 'bone_shard', count: 1, chancePercent: 0 }, { artifactId: 'relic0', chancePercent: 100 }, { artifactId: 'relic0', chancePercent: 100 }] }],
      artifactSkills: [{ trigger: 'passive', durationMs: null, cooldownMs: 0, effects: [] }],
    });
    const state = advance(must(newDemo(), start({ rounds: 3 }), content), 60_000, content);
    expect(state).toMatchObject({ warehouse: { slime_gel: 3, wolf_fang: 3 }, artifacts: ['relic0'], guildGp: 30 + 2 + 100 });
    expect(state.combatRecord.total.artifactIds).toEqual(['relic0']);
  });

  it('掉落加成只影響隨機掉落；固定物品與首次獎勵不變，金幣與 EXP 各有加成', () => {
    const reward = { gold: 10, exp: 10, items: [{ itemId: 'herb', count: 1 }] };
    const content = arena({
      monsters: [{ hp: 50, exp: 10, drops: [{ itemId: 'slime_gel', count: 1, chancePercent: 50 }] }],
      battle: { clearReward: { ...reward, drops: [{ itemId: 'wolf_fang', count: 2, chancePercent: 50 }] }, firstClearReward: { ...reward, items: [{ itemId: 'torch', count: 1 }], artifactIds: ['demo_artifact_c'] } },
      artifactSkills: [
        {
          trigger: 'passive',
          durationMs: null,
          cooldownMs: 0,
          effects: [
            { effect: { kind: 'dropChance', value: 100, filter: null } },
            { effect: { kind: 'dropQuantity', value: 200, filter: { itemIds: ['slime_gel'], tags: [] } } },
            { effect: { kind: 'goldGain', value: 50 } },
            { effect: { kind: 'expGain', value: 100 } },
          ],
        },
      ],
    });
    const state = advance(must(equip(content, 1), start({ rounds: 2, artifactIds: ['relic0'] }), content), 30_000, content);
    expect(state.warehouse).toEqual({ slime_gel: 6, wolf_fang: 4, herb: 2, torch: 1 });
    expect(state).toMatchObject({ gold: 1000 - 20 + 2 * 15 + 10, expPool: 2 * (20 + 20) + 10, artifacts: ['relic0', 'demo_artifact_c'] });
  });

  it('隨機數量：1 個 +50% 時平均 1.5 個', () => {
    const content = arena({
      monsters: [{ hp: 1, drops: [{ itemId: 'slime_gel', count: 1, chancePercent: 100 }] }],
      hero: { wage: 0 },
      artifactSkills: [{ trigger: 'passive', durationMs: null, cooldownMs: 0, effects: [{ effect: { kind: 'dropQuantity', value: 50, filter: null } }] }],
    });
    const state = advance(must(equip(content, 1), start({ rounds: 5000, artifactIds: ['relic0'] }), content), 5000 * 5000, content);
    expect(state.combatRecord.clears).toBe(5000);
    expect(state.warehouse.slime_gel! / 5000).toBeCloseTo(1.5, 1);
  });

  it('普通與特殊地牢皆有首次獎勵且僅一次；只有設定 GP 的特殊地牢登錄圖鑑', () => {
    for (const [kind, collectionGp, gained] of [['normal', null, 0], ['special', null, 0], ['special', 70, 70]] as const) {
      const base = arena({ monsters: [{ hp: 50 }], battle: { firstClearReward: { gold: 500, exp: 0, items: [], artifactIds: [] } } });
      const content = { ...base, dungeons: new Map([['arena', { ...base.dungeons.get('arena')!, kind, collectionGp }]]) };
      const state = advance(must(newDemo(), start({ rounds: 3 }), content), 60_000, content);
      expect(state).toMatchObject({ gold: 1000 - 30 + 500, guildGp: 30 + gained, dungeonClears: { arena: 3 } });
    }
  });

  it('經驗池滿時只捨棄溢出並記錄', () => {
    const content = arena({ monsters: [{ hp: 50, exp: 30 }] });
    const state = advance(must({ ...newDemo(), expPool: 999_990 }, start(), content), 5000, content);
    expect(state).toMatchObject({ expPool: 1_000_000, combatRecord: { clears: 1, total: { exp: 10, expWasted: 20 } } });
  });
});

describe('戰利品暫存（§6.2）', () => {
  const kinds = ['slime_gel', 'wolf_fang', 'bone_shard', 'mana_dust', 'old_map', 'silver_ring'];
  const base = arena({ monsters: [{ hp: 50, drops: kinds.map((itemId) => ({ itemId, count: 1, chancePercent: 100 })) }], hero: { wage: 0 } });
  const content = { ...base, config: { ...base.config, warehouseInitialSlots: 19 } };
  /** 占滿 19 格：非戰利品 18 種，加上 mana_dust。 */
  const full = () => {
    let state = newDemo();
    for (const id of [...content.items.keys()].filter((i) => !kinds.includes(i))) state = give(state, id, 1, content);
    return give(state, 'mana_dust', 1, content);
  };

  it('先倉庫、再暫存、最後捨棄；戰鬥不中止，暫存不登錄圖鑑', () => {
    const before = full();
    const state = advance(must(before, start({ rounds: 2 }), content), 10_000, content);
    // mana_dust 已在倉庫；其餘 5 種恰好占滿暫存。
    expect(state.warehouse.mana_dust).toBe(3);
    expect(state.lootBuffer).toEqual(kinds.filter((k) => k !== 'mana_dust').map((itemId) => ({ itemId, count: 2 })));
    expect(state).toMatchObject({ guildGp: before.guildGp, combatRecord: { clears: 2, total: { discarded: {} } } });
    expect(run(state, { type: 'shop/sell', itemId: 'silver_ring', count: 1, unitPrice: 40 }, content)).toMatchObject({ error: 'insufficient_items' });
  });

  it('暫存也滿時捨棄新種類並記錄數量', () => {
    const state = full();
    state.lootBuffer = [{ itemId: 'x1', count: 1 }, { itemId: 'x2', count: 1 }, { itemId: 'x3', count: 1 }, { itemId: 'wolf_fang', count: 1 }];
    const after = advance(must(state, start(), content), 5000, content);
    expect(after.lootBuffer.map((s) => s.itemId)).toEqual(['x1', 'x2', 'x3', 'wolf_fang', 'slime_gel']);
    expect(after.combatRecord.total.discarded).toEqual({ bone_shard: 1, old_map: 1, silver_ring: 1 });
    expect(after.combatRecord.lastRun?.outcome).toBe('cleared');
  });

  it('全部入庫依格位順序，放不下的跳過並保留；入庫才登錄 GP', () => {
    const state = full();
    state.lootBuffer = [{ itemId: 'slime_gel', count: 4 }, { itemId: 'wolf_fang', count: 1 }, { itemId: 'mana_dust', count: 2 }];
    let after = must(state, { type: 'loot/takeAll' }, content);
    expect(after.warehouse.mana_dust).toBe(3); // 已有種類可直接堆疊
    expect(after.lootBuffer.map((s) => s.itemId)).toEqual(['slime_gel', 'wolf_fang']);
    expect(run(after, { type: 'loot/takeAll' }, content)).toMatchObject({ error: 'warehouse_full' });
    after = must(after, { type: 'demo/withdrawItem', itemId: 'copper_ore', count: 1 }, content);
    expect(after.lootBuffer).toHaveLength(2); // 有空位也不自動搬入
    after = must(after, { type: 'loot/takeAll' }, content);
    expect(after).toMatchObject({ guildGp: state.guildGp + 1, lootBuffer: [{ itemId: 'wolf_fang' }], warehouse: { slime_gel: 4 } });
  });

  it('單項入庫與捨棄；確認後數量增加則需重新確認', () => {
    const state = { ...newDemo(), lootBuffer: [{ itemId: 'slime_gel', count: 4 }, { itemId: 'wolf_fang', count: 1 }] };
    expect(must(state, { type: 'loot/take', itemId: 'wolf_fang' }, content)).toMatchObject({ warehouse: { wolf_fang: 1 }, lootBuffer: [{ itemId: 'slime_gel', count: 4 }] });
    expect(run(state, { type: 'loot/discard', itemId: 'slime_gel', count: 3 }, content)).toMatchObject({ error: 'stale_request' });
    expect(must(state, { type: 'loot/discard', itemId: 'slime_gel', count: 4 }, content)).toMatchObject({ warehouse: {}, guildGp: 30, lootBuffer: [{ itemId: 'wolf_fang' }] });
  });
});

// ───────────── 跨系統、存檔、一致性 ─────────────

describe('跨系統（X 系列）', () => {
  const mine = (artifactIds: string[] = []): Command => ({ type: 'commercial/start', slot: 0, actionId: 'copper_mining', adventurerIds: [ALLY], artifactIds });

  it('同時發生時商業先入庫，戰鬥掉落進入暫存（X-1）', () => {
    // 商業 20 / (1 + 5×0.1) = 13.333 秒；戰鬥以攻速對齊同一時間。
    const base = arena({ monsters: [{ hp: 50, drops: [{ itemId: 'slime_gel', count: 1, chancePercent: 100 }] }] });
    const content = { ...base, config: { ...base.config, combatAttackIntervalMs: 13_333, warehouseInitialSlots: 1 } };
    const state = advance(must(must(newDemo(), start(), content), mine(), content), 13_333, content);
    expect(state).toMatchObject({ warehouse: { copper_ore: 2 }, lootBuffer: [{ itemId: 'slime_gel', count: 1 }] });
  });

  it('戰鬥掉落可立即喚醒缺料的商業行動', () => {
    const content = arena({ monsters: [{ hp: 50, drops: [{ itemId: 'iron_ore', count: 3, chancePercent: 100 }] }] });
    let state = must(must(newDemo(), { type: 'demo/depositItem', itemId: 'iron_ore', count: 1 }, content), start(), content);
    state = must(state, { type: 'commercial/start', slot: 0, actionId: 'iron_smelting', adventurerIds: [ALLY], artifactIds: [] }, content);
    expect(advance(state, 5000, content)).toMatchObject({ warehouse: { iron_ore: 1 }, commercial: [{ phase: { kind: 'producing', startedAt: T0 + 5000 } }] });
  });

  it('商業產量加成：完成時抽選一次，等待空位不重抽（F-9f）', () => {
    const relic = { ...demoContent.artifacts.get('demo_artifact_a')!, kind: 'commercial' as const, effects: [{ kind: 'output' as const, value: 25, filter: null }] };
    const content = { ...demoContent, artifacts: new Map([...demoContent.artifacts, [relic.id, relic]]) };
    const state = must(must(newDemo(), { type: 'demo/obtainArtifact', artifactId: relic.id }, content), mine([relic.id]), content);
    const far = advance(state, 13_333 * 4000, content);
    expect(far.warehouse.copper_ore! / 4000).toBeCloseTo(2.5, 1);

    let blocked = state;
    for (const id of [...content.items.keys()].filter((i) => i !== 'copper_ore').slice(0, 20)) blocked = give(blocked, id, 1, content);
    blocked = advance(blocked, 13_333, content);
    const { phase } = blocked.commercial[0]!;
    if (phase.kind !== 'waiting-space') throw new Error(phase.kind);
    const later = advance(blocked, 9_000_000, content);
    expect(later.commercial[0]!.phase).toEqual(phase);
    expect(later.rng).toEqual(blocked.rng);
    expect(must(later, { type: 'demo/withdrawItem', itemId: 'herb', count: 1 }, content).warehouse.copper_ore).toBe(phase.outputs[0]!.count);
  });

  it('商業神器的速度與屬性相加、經驗加成', () => {
    const content = demoContent;
    const state = must(must(newDemo(), { type: 'demo/obtainArtifact', artifactId: 'demo_artifact_b' }, content), mine(['demo_artifact_b']), content);
    expect(state.commercial[0]!.phase).toMatchObject({ endsAt: T0 + 10_000, exp: 16 }); // 20 / (1 + 0.5 + 0.5)
  });

  it('三組亂數互不影響（X-6）', () => {
    const content = arena({ monsters: [{ hp: 500, drops: [{ itemId: 'slime_gel', count: 1, chancePercent: 30 }] }], baseCrit: 40 });
    const state = must(newDemo(), start({ rounds: null }), content);
    const refreshed = must(state, { type: 'tavern/refresh' }, content);
    expect(refreshed.rng.tavern).not.toEqual(state.rng.tavern);
    const [a, b] = [advance(state, 1e6, content), advance(refreshed, 1e6, content)];
    expect(b.warehouse).toEqual(a.warehouse);
    expect(b.combatRecord.lastRun).toEqual(a.combatRecord.lastRun);
    expect(a.rng.tavern).toEqual(state.rng.tavern);
  });

  it('時間倒退：保留戰鬥、商業、商店的剩餘時間，不產生收益（X-5）', () => {
    const content = arena({ monsters: [{ hp: 1000 }] });
    let state = { ...newDemo(), upgrades: { ...newDemo().upgrades, shopStation: 1 } };
    state = must(must(must(state, start(), content), mine(), content), { type: 'shop/assign', adventurerId: 'riley_swiftfoot' }, content);
    state = advance(state, 7000, content);
    const back = advance(state, -86_400_000, content);
    expect(back).toMatchObject({ gold: state.gold, expPool: state.expPool, lastSimulatedAt: T0 - 86_400_000 });
    // 之後再經過同樣時間，結果與未倒退時一致（僅時間基準不同）。
    const normal = advance(state, 60_000, content);
    const shifted = advance(back, -86_400_000 + 53_000, content);
    for (const key of ['gold', 'expPool', 'warehouse', 'rng'] as const) expect(shifted[key]).toEqual(normal[key]);
    expect(runOf(shifted).party).toEqual(runOf(normal).party);
    expect(shifted.shop!.readyAt - shifted.lastSimulatedAt).toBe(normal.shop!.readyAt - normal.lastSimulatedAt);
  });
});

describe('線上與離線一致', () => {
  /** 測試資料全系統同時運作：戰鬥、神器、消耗品、商業加成、暫存。 */
  const busy = (): GameState => {
    let state = newDemo();
    const go = (command: Command) => (state = must(state, command, demoContent));
    go({ type: 'demo/obtainArtifact', artifactId: 'demo_artifact_a' });
    go({ type: 'demo/obtainArtifact', artifactId: 'demo_artifact_c' });
    go({ type: 'demo/obtainArtifact', artifactId: 'demo_artifact_d' });
    go({ type: 'demo/joinAdventurer', adventurerId: 'demo_adventurer_d' });
    for (const id of ['healing_potion', 'mushroom', 'attack_scroll']) go({ type: 'demo/depositItem', itemId: id, count: 400 });
    for (const id of [...demoContent.items.keys()].slice(0, 16)) go({ type: 'demo/depositItem', itemId: id, count: 1 });
    state.upgrades.combatConsumables = 2;
    go({ type: 'commercial/start', slot: 0, actionId: 'copper_mining', adventurerIds: ['demo_adventurer_d'], artifactIds: ['demo_artifact_a'] });
    go({
      type: 'combat/start',
      setup: {
        dungeonId: 'demo_dungeon',
        adventurerIds: [HERO, ALLY, 'riley_swiftfoot'],
        artifactIds: ['demo_artifact_c', 'demo_artifact_d'],
        consumables: [use('healing_potion', 70), use('mushroom'), use('attack_scroll')],
        rounds: null,
        onGoldShort: 'wait',
        onSupplyShort: 'continue',
      },
    });
    return state;
  };

  it('一次推進與不規則分段推進的終態完全相同（含亂數、紀錄、統計）', () => {
    const state = busy();
    const target = 5 * 3_600_000;
    const whole = advance(state, target, demoContent);
    expect(whole.combatRecord.clears).toBeGreaterThan(200);
    expect(Object.keys(whole.combatRecord.total.consumables)).toHaveLength(3);
    const pace = createRng(SEED);
    let split = state;
    for (let at = 0; at < target; ) {
      at = Math.min(target, at + 1 + (pace[0] % 97_000));
      randomRound(0.5, pace);
      split = JSON.parse(JSON.stringify(advance(split, at, demoContent)));
    }
    expect(split).toEqual(whole);
  });

  it('以事件數分批的結果相同', () => {
    const state = busy();
    const whole = advance(state, 3_600_000, demoContent);
    const batched = apply(state, (tx) => {
      while (!advanceTo(tx, T0 + 3_600_000, 7).done);
      return ok(undefined);
    }).state;
    expect(batched).toEqual(whole);
  });

  it('紀錄大小有上限，不隨輪數增加', () => {
    const content = { ...arena({ monsters: [{ hp: 3000 }] }) };
    const small = { ...content, config: { ...content.config, battleLogLimit: 20 } };
    const state = advance(must(newDemo(), start({ rounds: null }), small), 3_600_000, small);
    expect(state.combatRecord.lastRun).toMatchObject({ omitted: 122 - 20 });
    expect(state.combatRecord.lastRun!.log).toHaveLength(20);
    expect(state.combatRecord.lastRun!.log.at(-1)).toMatchObject({ kind: 'end', outcome: 'cleared' });
  });

  it('30 天離線可在數秒內完成', () => {
    const begin = performance.now();
    const state = advance(busy(), 30 * 86_400_000, demoContent);
    expect(state.combatRecord.clears).toBeGreaterThan(10_000);
    expect(performance.now() - begin).toBeLessThan(10_000);
  });
});

describe('戰鬥資料驗證', () => {
  const problems = (content: ContentPack) => validateContent(content).join();
  const monster = demoContent.monsters.get('demo_wolf')!;

  it('測試與正式資料皆通過', () => {
    expect(problems(demoContent)).toBe('');
    expect(problems(formalContent)).toBe('');
  });

  it('擋下不完整的魔物、錯誤機率、常駐立即效果與無時間的持續效果', () => {
    const withMonster = (overrides: Partial<MonsterProfile>) => ({ ...demoContent, monsters: new Map([...demoContent.monsters, [monster.id, { ...monster, overrides }]]) });
    expect(problems(withMonster({ hp: 10 }))).toContain('不完整');
    expect(problems(withMonster({ ...monster.overrides, drops: [{ itemId: 'herb', count: 1, chancePercent: 101 }] }))).toContain('掉落機率');
    const skill: CombatSkill = { id: 's', name: 's', trigger: 'passive', durationMs: null, cooldownMs: 0, effects: [{ effect: { kind: 'heal', value: 1 } }] };
    expect(problems(withMonster({ ...monster.overrides, skills: [skill] }))).toContain('立即效果不可為常駐');
    const herb = { ...demoContent.items.get('herb')!, consumable: potion({ effects: [stat('attackSpeed', 1)] }) };
    expect(problems({ ...demoContent, items: new Map([...demoContent.items, ['herb', herb]]) })).toContain('持續效果必須設定時間');
  });
});
