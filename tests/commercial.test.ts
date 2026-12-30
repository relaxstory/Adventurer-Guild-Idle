import { describe, expect, it } from 'vitest';
import { commercialCrewLimit, commercialSlotCount, cycleDuration, stopOutcome } from '../src/domain/commercial';
import { addExp } from '../src/domain/expPool';
import { ok } from '../src/domain/types';
import type { CommercialActionDef, ContentPack, GameState, ItemStack } from '../src/domain/types';
import { validateState } from '../src/persistence/validateState';
import { advanceTo } from '../src/simulation/advance';
import { createRng, nextFloat } from '../src/domain/rng';
import { runCommand, transact } from '../src/state/commands';
import type { Command } from '../src/state/commands';
import { SEED, T0, apply, demoContent, newDemo, withConfig } from './helpers';

const [GRACE, ALBERT, RILEY] = ['grace', 'albert_darkforge', 'riley_swiftfoot'] as const;

/** 全部擴建完成，方便測試多欄位與多人。 */
const upgraded = (): GameState => {
  const state = { ...newDemo(), gold: 100_000 };
  state.upgrades.commercialSlots = 2;
  state.upgrades.commercialCrew = 2;
  return state;
};
const start = (slot: number, actionId: string, crew: string[], artifactIds: string[] = []): Command => ({
  type: 'commercial/start',
  slot,
  actionId,
  adventurerIds: crew,
  artifactIds,
});
const stop = (acceptedLoss: ItemStack[] = [], slot = 0): Command => ({ type: 'commercial/stop', slot, acceptedLoss });
const reconfigure = (crew: string[], artifactIds: string[] = [], slot = 0): Command => ({
  type: 'commercial/reconfigure',
  slot,
  adventurerIds: crew,
  artifactIds,
});
const run = (state: GameState, command: Command, content: ContentPack = demoContent) =>
  transact(state, content, (tx) => runCommand(tx, command));
const must = (state: GameState, command: Command, content: ContentPack = demoContent): GameState =>
  apply(state, (tx) => runCommand(tx, command), content).state;
const advance = (state: GameState, to: number, content: ContentPack = demoContent, maxEvents?: number) =>
  apply(
    state,
    (tx) => {
      while (!advanceTo(tx, to, maxEvents).done);
      return ok(undefined);
    },
    content,
  );
const give = (state: GameState, itemId: string, count: number): GameState =>
  must(state, { type: 'demo/depositItem', itemId, count });
const phase = (state: GameState, slot = 0) => state.commercial.find((a) => a.slot === slot)?.phase;
/** 填滿倉庫，但不使用指定物品。 */
const fill = (state: GameState, except: string[]): GameState => {
  let next = state;
  const free = 20 - Object.keys(state.warehouse).length;
  const ids = [...demoContent.items.keys()].filter((id) => !except.includes(id) && !Object.hasOwn(state.warehouse, id));
  for (const id of ids.slice(0, free)) next = give(next, id, 1);
  return next;
};

describe('派遣限制（§2、§6.1）', () => {
  it('初始 1 欄 1 人；欄位與人數上限正確，人數擴建對所有欄位生效', () => {
    const state = newDemo();
    expect(run(state, start(1, 'iron_mining', [GRACE]))).toMatchObject({ error: 'slot_unavailable' });
    expect(run(state, start(0, 'iron_mining', [GRACE, ALBERT]))).toMatchObject({ error: 'invalid_crew' });
    expect([0, 1, 2].map((n) => commercialSlotCount({ ...state, upgrades: { ...state.upgrades, commercialSlots: n } }, demoContent.config))).toEqual([1, 2, 3]);
    expect([0, 1, 2].map((n) => commercialCrewLimit({ ...state, upgrades: { ...state.upgrades, commercialCrew: n } }, demoContent.config))).toEqual([1, 2, 3]);

    let two = structuredClone(state);
    two.upgrades.commercialSlots = 1;
    two.upgrades.commercialCrew = 1;
    two = must(two, { type: 'demo/joinAdventurer', adventurerId: 'demo_adventurer_a' });
    two = must(two, start(0, 'iron_mining', [GRACE, ALBERT]));
    two = must(two, start(1, 'copper_mining', [RILEY, 'demo_adventurer_a']));
    expect(two.commercial).toHaveLength(2);
  });

  it('同類型不同種類可並行，相同種類不可重複', () => {
    const state = must(upgraded(), start(0, 'iron_mining', [GRACE]));
    expect(run(state, start(1, 'iron_mining', [ALBERT]))).toMatchObject({ error: 'action_running' });
    expect(run(state, start(1, 'copper_mining', [ALBERT])).ok).toBe(true);
  });

  it('同一冒險者不可同時參與兩項行動；停止後可再派遣', () => {
    let state = must(upgraded(), start(0, 'iron_mining', [GRACE]));
    expect(run(state, start(1, 'copper_mining', [GRACE]))).toMatchObject({ error: 'adventurer_busy' });
    expect(run(state, start(1, 'copper_mining', [ALBERT, ALBERT]))).toMatchObject({ error: 'invalid_crew' });
    expect(run(state, start(1, 'copper_mining', []))).toMatchObject({ error: 'invalid_crew' });
    expect(run(state, start(1, 'copper_mining', ['ghost']))).toMatchObject({ error: 'invalid_crew' });
    expect(run(state, start(0, 'copper_mining', [ALBERT]))).toMatchObject({ error: 'slot_busy' });
    state = must(state, stop());
    expect(state.adventurers[GRACE]?.assignment).toEqual({ kind: 'idle' });
    expect(run(state, start(0, 'copper_mining', [GRACE])).ok).toBe(true);
    expect(run(state, stop())).toMatchObject({ error: 'slot_empty' });
  });

  it('未達解鎖條件不可派遣', () => {
    expect(run(newDemo(), start(0, 'silver_mining', [GRACE]))).toMatchObject({ error: 'locked' });
    expect(run({ ...newDemo(), guildLevel: 2 }, start(0, 'silver_mining', [GRACE])).ok).toBe(true);
  });

  it('神器最多 2 件、須持有，且同一件不可用於兩項行動', () => {
    const [a, b] = ['demo_artifact_a', 'demo_artifact_b'];
    let state = upgraded();
    expect(run(state, start(0, 'iron_mining', [GRACE], [a!]))).toMatchObject({ error: 'invalid_artifacts' });
    for (const artifactId of [a!, b!]) state = must(state, { type: 'demo/obtainArtifact', artifactId });
    expect(run(state, start(0, 'iron_mining', [GRACE], [a!, a!]))).toMatchObject({ error: 'invalid_artifacts' });
    expect(run(state, start(0, 'iron_mining', [GRACE], [a!, b!]), withConfig({ artifactSlotsPerAction: 1 }))).toMatchObject({ error: 'invalid_artifacts' });
    state = must(state, start(0, 'iron_mining', [GRACE], [a!, b!]));
    expect(run(state, start(1, 'copper_mining', [ALBERT], [a!]))).toMatchObject({ error: 'artifact_busy' });
  });

  it('角色能力尚未設計時不可開始，不自行假設', () => {
    const grace = { ...demoContent.adventurers.get(GRACE)!, stages: null };
    const content = { ...demoContent, adventurers: new Map([...demoContent.adventurers, [GRACE, grace]]) };
    expect(run(newDemo(), start(0, 'iron_mining', [GRACE]), content)).toMatchObject({ error: 'not_configured' });
  });
});

describe('週期與速度（§6.3、§6.5）', () => {
  it('T = T0 / (1 + B)，屬性由參與者直接加總', () => {
    const def = demoContent.commercialActions.get('iron_mining')!; // 20 秒
    expect(cycleDuration(def, 0, demoContent.config)).toBe(20_000);
    expect(cycleDuration(def, 10, demoContent.config)).toBe(10_000);
    expect(cycleDuration({ ...def, baseDurationMs: 60_000 }, 30, demoContent.config)).toBe(15_000); // B-1 議定範例
    // 力量：格芮絲 2＋艾伯特 5＋萊利 1 = 8
    const state = must(upgraded(), start(0, 'iron_mining', [GRACE, ALBERT, RILEY]));
    expect(phase(state)).toMatchObject({ statTotal: 8, endsAt: T0 + Math.round(20_000 / 1.8) });
  });

  it('週期完成才結算，之後立即開始下一輪；屬性不影響產量', () => {
    const state = must(newDemo(), start(0, 'iron_mining', [ALBERT])); // 13,333 毫秒
    expect(advance(state, T0 + 13_332).state.warehouse).toEqual({});
    const done = advance(state, T0 + 13_333);
    expect(done.state.warehouse).toEqual({ iron_ore: 2 });
    expect(done.state.expPool).toBe(20);
    expect(done.state.guildGp).toBe(31);
    expect(phase(done.state)).toMatchObject({ kind: 'producing', startedAt: T0 + 13_333 });
    expect(advance(state, T0 + 13_333 * 5).state.warehouse).toEqual({ iron_ore: 10 });
  });

  it('進行中升階不影響本週期，下一週期採新能力', () => {
    let state = must(newDemo(), start(0, 'iron_mining', [ALBERT]));
    state = structuredClone(state);
    state.adventurers[ALBERT]!.stage = 'E'; // 力量 5 → 7
    expect(phase(advance(state, T0 + 1000).state)).toMatchObject({ statTotal: 5, endsAt: T0 + 13_333 });
    expect(phase(advance(state, T0 + 13_333).state)).toMatchObject({ statTotal: 7, endsAt: T0 + 13_333 + 11_765 });
  });

  it('不支付薪資', () => {
    const state = must(newDemo(), start(0, 'iron_mining', [ALBERT]));
    expect(advance(state, T0 + 1_000_000).state.gold).toBe(state.gold);
  });
});

describe('材料與中止（§6.4）', () => {
  const smelting = (ore: number): GameState => must(give(newDemo(), 'iron_ore', ore), start(0, 'iron_smelting', [RILEY])); // 20 秒

  it('開始週期時先扣材料；中止全額退還並清除進度，不發產出', () => {
    const state = smelting(5);
    expect(state.warehouse).toEqual({ iron_ore: 2 });
    const stopped = must(advance(state, T0 + 19_999).state, stop());
    expect(stopped.warehouse).toEqual({ iron_ore: 5 });
    expect(stopped.commercial).toEqual([]);
    expect(stopped.expPool).toBe(0);
  });

  it('已結算的週期不受中止影響', () => {
    const state = advance(smelting(6), T0 + 25_000).state;
    expect(must(state, stop()).warehouse).toEqual({ iron_ore: 3, iron_ingot: 1 });
  });

  it('材料不足不開始也不扣除；補足後自動恢復', () => {
    let state = give(newDemo(), 'iron_ore', 2);
    state = must(state, start(0, 'iron_smelting', [RILEY]));
    expect(phase(state)).toMatchObject({ kind: 'waiting-start', reason: 'materials' });
    expect(state.warehouse).toEqual({ iron_ore: 2 });
    state = advance(state, T0 + 60_000).state;
    expect(state.warehouse).toEqual({ iron_ore: 2 });
    state = give(state, 'iron_ore', 1);
    expect(phase(state)).toMatchObject({ kind: 'producing', startedAt: T0 + 60_000 });
    expect(state.warehouse).toEqual({});
  });

  it('材料用罄只暫停該行動，其他行動繼續；別項產出可使其恢復', () => {
    let state = give(upgraded(), 'iron_ore', 3);
    state = must(state, start(0, 'iron_smelting', [RILEY]));
    state = must(state, start(1, 'copper_mining', [GRACE]));
    state = advance(state, T0 + 100_000).state;
    expect(phase(state, 0)?.kind).toBe('waiting-start');
    expect(state.warehouse.copper_ore).toBeGreaterThan(2);
    state = must(state, start(2, 'iron_mining', [ALBERT]));
    state = advance(state, T0 + 100_000 + 13_333 * 2).state; // 兩輪共 4 鐵礦
    expect(phase(state, 0)).toMatchObject({ kind: 'producing', startedAt: T0 + 100_000 + 13_333 * 2 });
    expect(state.warehouse.iron_ore).toBe(1);
  });

  it('材料放不回倉庫時需確認捨棄；未確認或內容不符都不變動狀態（B-3d）', () => {
    const state = fill(smelting(3), ['iron_ore']);
    const loss = [{ itemId: 'iron_ore', count: 3 }];
    expect(stopOutcome(state, demoContent.config, state.commercial[0]!)).toEqual({ returned: [], lost: loss });
    expect(run(state, stop())).toMatchObject({ error: 'refund_blocked' });
    expect(run(state, stop([{ itemId: 'iron_ore', count: 1 }]))).toMatchObject({ error: 'stale_request' });
    const stopped = must(state, stop(loss));
    expect(stopped.warehouse).toEqual(state.warehouse);
    expect(stopped.commercial).toEqual([]);
    expect(stopped.adventurers[RILEY]?.assignment).toEqual({ kind: 'idle' });
  });

  it('只放得回一部分時，能放回的正確返還，其餘經確認才捨棄', () => {
    let state = give(give(newDemo(), 'iron_ingot', 2), 'oak_plank', 1);
    state = fill(must(state, start(0, 'sword_forging', [RILEY])), ['iron_ingot', 'oak_plank']);
    state = must(state, { type: 'demo/withdrawItem', itemId: Object.keys(state.warehouse)[0]!, count: 1 });
    expect(run(state, stop())).toMatchObject({ error: 'refund_blocked' });
    const stopped = must(state, stop([{ itemId: 'oak_plank', count: 1 }]));
    expect(stopped.warehouse.iron_ingot).toBe(2);
    expect(stopped.warehouse.oak_plank).toBeUndefined();
  });

  it('倉庫已騰出空位時全額退還，不會因先前的確認而多捨棄', () => {
    const state = smelting(3);
    expect(must(state, stop([{ itemId: 'iron_ore', count: 3 }])).warehouse).toEqual({ iron_ore: 3 });
  });
});

describe('滿倉（§9.2）', () => {
  it('新種類放不下時保留產出並暫停；空出後結算一次並繼續，不使用暫存區', () => {
    let state = fill(must(newDemo(), start(0, 'iron_mining', [ALBERT])), ['iron_ore']);
    const { guildGp } = state;
    state = advance(state, T0 + 500_000).state;
    expect(phase(state)).toMatchObject({ kind: 'waiting-space', outputs: [{ itemId: 'iron_ore', count: 2 }], since: T0 + 13_333 });
    expect(state).toMatchObject({ expPool: 0, guildGp, lootBuffer: [] });

    const other = Object.keys(state.warehouse)[0]!;
    state = must(state, { type: 'demo/withdrawItem', itemId: other, count: 1 });
    expect(state.warehouse.iron_ore).toBe(2);
    expect(state).toMatchObject({ expPool: 20, guildGp: guildGp + 1 });
    expect(phase(state)).toMatchObject({ kind: 'producing', startedAt: T0 + 500_000 });
  });

  it('待入庫產出可確認捨棄並停止：不給產出、不給 EXP、不退成本、釋放配置（B-3a）', () => {
    let state = must(give(newDemo(), 'iron_ore', 4), start(0, 'iron_smelting', [RILEY]));
    state = advance(fill(state, ['iron_ingot']), T0 + 20_000).state;
    expect(phase(state)?.kind).toBe('waiting-space');
    const before = structuredClone(state);
    expect(run(state, stop())).toMatchObject({ error: 'pending_output' });
    expect(state).toEqual(before);
    const stopped = must(state, stop([{ itemId: 'iron_ingot', count: 1 }]));
    expect(stopped).toMatchObject({ warehouse: before.warehouse, expPool: 0, guildGp: before.guildGp, commercial: [] });
    expect(stopped.adventurers[RILEY]?.assignment).toEqual({ kind: 'idle' });
  });

  it('擴建倉庫也能使其恢復', () => {
    let state = fill(must(newDemo(), start(0, 'iron_mining', [ALBERT])), ['iron_ore']);
    state = must(advance(state, T0 + 20_000).state, { type: 'warehouse/expand' });
    expect(state.warehouse.iron_ore).toBe(2);
  });

  it('既有種類在滿倉時照常堆疊', () => {
    const state = fill(must(give(newDemo(), 'iron_ore', 1), start(0, 'iron_mining', [ALBERT])), []);
    expect(advance(state, T0 + 13_333).state.warehouse.iron_ore).toBe(3);
  });

  it('多種產出只放得下一部分時全部保留，不會部分發放', () => {
    let state = fill(must(newDemo(), start(0, 'herb_gathering', [GRACE])), ['herb', 'mushroom']);
    const [x, y] = Object.keys(state.warehouse);
    state = must(state, { type: 'demo/withdrawItem', itemId: x!, count: 1 });
    state = advance(state, T0 + 60_000).state;
    expect(phase(state)?.kind).toBe('waiting-space');
    expect(state.warehouse.herb).toBeUndefined();
    state = must(state, { type: 'demo/withdrawItem', itemId: y!, count: 1 });
    expect(state.warehouse).toMatchObject({ herb: 2, mushroom: 1 });
  });
});

/** 冶煉不設解鎖條件，方便在缺料狀態下派遣。 */
const withUnlocked: ContentPack = {
  ...demoContent,
  commercialActions: new Map(
    [...demoContent.commercialActions].map(([id, def]) => [id, { ...def, unlockCondition: null }]),
  ),
};

describe('運作中調整配置（B-3f）', () => {
  it('當前週期完全不變，下一週期採用新配置並釋放舊人員', () => {
    const state = must(newDemo(), start(0, 'iron_mining', [ALBERT]));
    const changed = must(advance(state, T0 + 5000).state, reconfigure([GRACE]));
    expect(phase(changed)).toEqual(phase(state));
    expect(changed.commercial[0]).toMatchObject({ adventurerIds: [ALBERT], pending: { adventurerIds: [GRACE] } });
    expect(validateState(changed)).toEqual([]);
    const next = advance(changed, T0 + 13_333).state;
    expect(next.warehouse).toEqual({ iron_ore: 2 });
    expect(next.commercial[0]).toMatchObject({ adventurerIds: [GRACE], pending: null, phase: { statTotal: 2 } });
    expect(next.adventurers[ALBERT]?.assignment).toEqual({ kind: 'idle' });
    expect(validateState(next)).toEqual([]);
  });

  it('新舊人員在切換前都算占用，不可派往他處；改回原配置會釋放預留', () => {
    let state = must(must(upgraded(), start(0, 'iron_mining', [ALBERT])), reconfigure([GRACE]));
    for (const id of [ALBERT, GRACE]) expect(run(state, start(1, 'copper_mining', [id]))).toMatchObject({ error: 'adventurer_busy' });
    state = must(state, reconfigure([ALBERT]));
    expect(state.commercial[0]?.pending).toBeNull();
    expect(run(state, start(1, 'copper_mining', [GRACE])).ok).toBe(true);
  });

  it('仍受人數、一人一職與神器唯一性限制', () => {
    let state = must(newDemo(), { type: 'demo/obtainArtifact', artifactId: 'demo_artifact_a' });
    state.upgrades.commercialSlots = 1;
    state = must(state, start(0, 'iron_mining', [ALBERT]));
    state = must(state, start(1, 'copper_mining', [GRACE]));
    expect(run(state, reconfigure([ALBERT, RILEY]))).toMatchObject({ error: 'invalid_crew' });
    expect(run(state, reconfigure([GRACE]))).toMatchObject({ error: 'adventurer_busy' });
    state = must(state, reconfigure([ALBERT], ['demo_artifact_a']));
    expect(run(state, reconfigure([GRACE], ['demo_artifact_a'], 1))).toMatchObject({ error: 'artifact_busy' });
    expect(run(state, reconfigure([RILEY], [], 2))).toMatchObject({ error: 'slot_empty' });
  });

  it('等待材料時沒有當前週期，立即套用', () => {
    const state = must(must(newDemo(), start(0, 'iron_smelting', [RILEY], []), withUnlocked), reconfigure([GRACE]), withUnlocked);
    expect(state.commercial[0]).toMatchObject({ adventurerIds: [GRACE], pending: null });
    expect(state.adventurers[RILEY]?.assignment).toEqual({ kind: 'idle' });
  });

  it('等待入庫時保留待結算產出，入庫後才切換；停止時釋放所有預留', () => {
    let state = fill(must(newDemo(), start(0, 'iron_mining', [ALBERT])), ['iron_ore']);
    state = must(advance(state, T0 + 13_333).state, reconfigure([GRACE]));
    expect(state.commercial[0]).toMatchObject({ adventurerIds: [ALBERT], phase: { kind: 'waiting-space' } });
    const stopped = must(state, stop([{ itemId: 'iron_ore', count: 2 }]));
    expect(Object.values(stopped.adventurers).every((a) => a.assignment.kind === 'idle')).toBe(true);
    const freed = must(state, { type: 'demo/withdrawItem', itemId: Object.keys(state.warehouse)[0]!, count: 1 });
    expect(freed).toMatchObject({ warehouse: { iron_ore: 2 }, expPool: 20 });
    expect(freed.commercial[0]).toMatchObject({ adventurerIds: [GRACE], phase: { kind: 'producing' } });
  });

  it('切換配置前後，分段推進與一次推進結果相同', () => {
    const state = must(must(newDemo(), start(0, 'iron_mining', [ALBERT])), reconfigure([GRACE]));
    const whole = advance(state, T0 + 100_000).state;
    let split = state;
    for (const at of [1, 13_332, 13_333, 13_334, 40_000, 100_000]) split = advance(split, T0 + at).state;
    expect(split).toEqual(whole);
  });
});

describe('經驗池（§4.3）', () => {
  it('滿池只捨棄溢出，生產繼續', () => {
    const state = { ...must(newDemo(), start(0, 'iron_mining', [ALBERT])), expPool: 999_990 };
    const { state: after, events } = advance(state, T0 + 13_333 * 2);
    expect(after.expPool).toBe(1_000_000);
    expect(after.warehouse.iron_ore).toBe(4);
    expect(events.filter((e) => e.type === 'commercialSettled')).toEqual([
      { type: 'commercialSettled', actionId: 'iron_mining', expGained: 10, expWasted: 10 },
      { type: 'commercialSettled', actionId: 'iron_mining', expGained: 0, expWasted: 20 },
    ]);
  });

  it('容量隨擴建提升', () => {
    const state = newDemo();
    state.upgrades.expPool = 2;
    apply(state, (tx) => {
      expect(addExp(tx, 6_000_000)).toEqual({ gained: 5_000_000, wasted: 1_000_000 });
      return ok(undefined);
    });
  });
});

describe('確定性：線上與離線一致（§11.1）', () => {
  /** 三項行動互相供料並搶同一種材料，且倉庫接近滿格。 */
  const scenario = (): GameState => {
    let state = upgraded();
    state = give(state, 'iron_ore', 7);
    state = give(state, 'oak_plank', 5);
    state = must(state, start(0, 'sword_forging', [GRACE]));
    state = must(state, start(1, 'iron_smelting', [RILEY]));
    state = must(state, start(2, 'iron_mining', [ALBERT]));
    return fill(state, ['iron_ingot', 'iron_sword', 'iron_ore', 'oak_plank']);
  };
  const end = T0 + 3_600_000;

  it('任意切段推進的終態與一次推進完全相同', () => {
    let initial = scenario();
    initial = must(initial, { type: 'warehouse/expand' });
    initial = must(initial, { type: 'warehouse/expand' });
    const whole = advance(initial, end).state;
    expect(whole.warehouse.iron_sword).toBeGreaterThan(0);
    const rng = createRng(SEED);
    for (let round = 0; round < 20; round += 1) {
      let state = initial;
      while (state.lastSimulatedAt < end) {
        const stepMs = 1 + Math.floor(nextFloat(rng) * 200_000);
        state = advance(state, Math.min(end, state.lastSimulatedAt + stepMs)).state;
      }
      expect(state).toEqual(whole);
    }
    expect(validateState(whole)).toEqual([]);
  });

  it('分批（任意事件數）結果相同，滿倉停擺時亦然', () => {
    for (const initial of [scenario(), must(scenario(), { type: 'warehouse/expand' })]) {
      const whole = advance(initial, end).state;
      for (const batch of [1, 2, 7]) expect(advance(initial, end, demoContent, batch).state).toEqual(whole);
      expect(validateState(whole)).toEqual([]);
    }
  });

  it('同時到期時由欄位編號小者先領料', () => {
    const def = (id: string, output: string): CommercialActionDef => ({
      ...demoContent.commercialActions.get('iron_smelting')!,
      id,
      outputs: [{ itemId: output, count: 1 }],
      unlockCondition: null,
    });
    const content: ContentPack = { ...demoContent, commercialActions: new Map([['a', def('a', 'torch')], ['b', def('b', 'charcoal')]]) };
    let state = give(upgraded(), 'iron_ore', 9);
    // 以零加成讓兩者同時到期。
    const flat: ContentPack = { ...content, config: { ...content.config, commercialSpeedPerPoint: 0 } };
    state = must(state, start(1, 'b', [RILEY]), flat); // 刻意先啟動編號較大的欄位
    state = must(state, start(0, 'a', [GRACE]), flat);
    state = advance(state, T0 + 30_000, flat).state;
    expect(phase(state, 0)?.kind).toBe('producing');
    expect(phase(state, 1)?.kind).toBe('waiting-start');
  });

  it('一年離線不截斷，且在合理時間內完成', () => {
    const year = 365 * 86_400_000;
    const state = must(newDemo(), start(0, 'iron_mining', [ALBERT]));
    const begun = performance.now();
    const after = advance(state, T0 + year, demoContent, 20_000).state;
    expect(after.warehouse.iron_ore).toBe(2 * Math.floor(year / 13_333));
    expect(performance.now() - begun).toBeLessThan(30_000);
  });
});

describe('存檔驗證', () => {
  const base = (): GameState => must(upgraded(), start(0, 'iron_mining', [GRACE]));
  const broken: [string, (s: GameState) => void][] = [
    ['人員狀態與行動不符', (s) => (s.adventurers[GRACE]!.assignment = { kind: 'idle' })],
    ['人員指向不存在的行動', (s) => (s.adventurers[ALBERT]!.assignment = { kind: 'commercial', slot: 2 })],
    ['重複種類', (s) => s.commercial.push({ ...s.commercial[0]!, slot: 1, adventurerIds: [ALBERT] })],
    ['未持有的神器', (s) => (s.commercial[0]!.artifactIds = ['demo_artifact_a'])],
    ['週期早於已結算時間', (s) => (s.lastSimulatedAt = T0 + 1e9)],
    ['未知階段', (s) => (s.commercial[0]!.phase = { kind: 'x' } as never)],
  ];
  it.each(broken)('拒絕%s', (_name, mutate) => {
    const state = base();
    expect(validateState(state)).toEqual([]);
    mutate(state);
    expect(validateState(state)).not.toEqual([]);
  });
});
