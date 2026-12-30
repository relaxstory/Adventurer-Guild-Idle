import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { GameSession } from '../src/app/session';
import { recordDungeonClear } from '../src/domain/collection';
import type { ContentPack, GameState, RngState } from '../src/domain/types';
import { depositItem } from '../src/domain/warehouse';
import { SaveError, parseSaveJson, readSaveFile, toSaveFile } from '../src/persistence/saveFile';
import { RevisionConflictError, SaveRepository } from '../src/persistence/saveRepository';
import { validateState } from '../src/persistence/validateState';
import { runCommand } from '../src/state/commands';
import { SEED, T0, apply, demoContent, formalContent, newDemo } from './helpers';

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (error instanceof SaveError) return error.code;
    throw error;
  }
  return 'no error';
};

let repository: SaveRepository;
let clock: number;
let dbCount = 0;

beforeEach(() => {
  dbCount += 1;
  repository = new SaveRepository(`test-${dbCount}`);
  clock = T0;
});

const openSession = async (content: ContentPack = demoContent): Promise<GameSession> => {
  const session = new GameSession({
    content,
    repository,
    lock: { acquire: async () => {} },
    now: () => clock,
    seed: () => SEED,
  });
  await session.start();
  return session;
};
const stateOf = (session: GameSession): GameState => session.getSnapshot().state!;

describe('存檔檔案', () => {
  it('匯出後可完整還原', () => {
    const state = apply(newDemo(), (tx) => depositItem(tx, 'iron_ore', 7)).state;
    expect(parseSaveJson(JSON.stringify(toSaveFile(state, 'demo', T0)), 'demo').state).toEqual(state);
  });

  it('辨識各種無效檔案', () => {
    const file = toSaveFile(newDemo(), 'demo', T0);
    expect(codeOf(() => parseSaveJson('{oops', 'demo'))).toBe('not_json');
    for (const raw of [null, 5, [], {}, { ...file, format: 'x' }, { ...file, schemaVersion: '1' }]) {
      expect(codeOf(() => readSaveFile(raw, 'demo'))).toBe('not_a_save');
    }
    expect(codeOf(() => readSaveFile({ ...file, schemaVersion: 99 }, 'demo'))).toBe('newer_version');
    expect(codeOf(() => readSaveFile(file, 'formal'))).toBe('wrong_pack');
    expect(codeOf(() => readSaveFile({ ...file, state: { gold: -1 } }, 'demo'))).toBe('invalid_state');
  });

  /** 由目前狀態還原成舊版欄位，模擬真實舊存檔。 */
  const toV3 = (state: GameState, rng: RngState = [11, 22, 33, 44]) => {
    const { guildLevel: _l, combat: _c, combatSetup: _s, combatRecord: _r, ...rest } = structuredClone(state);
    const commercial = rest.commercial.map((action) => {
      if (action.phase.kind !== 'producing') return action;
      const { outputBonus: _b, ...phase } = action.phase;
      return { ...action, phase };
    });
    return { ...rest, commercial, rng };
  };
  const toV2 = (state: GameState) => {
    const { shop: _s, tavern: _t, ...rest } = toV3(state);
    const { combatConsumables: _u, ...upgrades } = rest.upgrades;
    return { ...rest, upgrades, commercial: rest.commercial.map(({ pending: _p, ...action }) => action) };
  };
  const oldFile = (schemaVersion: number, state: unknown) => ({ ...toSaveFile(newDemo(), 'demo', T0), schemaVersion, state });
  const mining = () =>
    apply(newDemo(), (tx) =>
      runCommand(tx, { type: 'commercial/start', slot: 0, actionId: 'iron_mining', adventurerIds: ['grace'], artifactIds: [] }),
    ).state;

  it('v1 存檔可升級並保留進度', () => {
    const { commercial: _c, ...v1 } = toV2(apply(newDemo(), (tx) => depositItem(tx, 'iron_ore', 7)).state);
    expect(readSaveFile(oldFile(1, v1), 'demo')).toMatchObject({
      migratedFrom: 1,
      state: { warehouse: { iron_ore: 7 }, guildGp: 31, guildLevel: 1, commercial: [], shop: null, combat: null },
    });
  });

  it('v2 存檔升級後保留進行中的週期，並補發一次免費酒館名單', async () => {
    const running = mining();
    const v2 = oldFile(2, toV2(running));
    await repository.write('demo', v2 as never, 0);
    const session = await openSession();
    expect(stateOf(session).commercial).toEqual(running.commercial);
    expect(stateOf(session).gold).toBe(running.gold);
    expect(stateOf(session).tavern.offers).toHaveLength(3);
    expect((await repository.readBackup('demo'))?.file).toEqual(v2);
    expect(stateOf(await openSession()).tavern).toEqual(stateOf(session).tavern);
  });

  it('v3 → v4：保留週期、圖鑑、擴建與名單；等級由 GP 換算；亂數可重現且酒館接續原序列', () => {
    const base = apply(mining(), (tx) => recordDungeonClear(tx, 'demo_special_dungeon_b')).state;
    base.upgrades.commercialCrew = 1;
    const read = () => readSaveFile(oldFile(3, toV3(base)), 'demo').state;
    const state = read();
    expect(state).toEqual(read());
    expect(state).toMatchObject({ guildGp: 1530, guildLevel: 6, commercial: base.commercial, combat: null });
    for (const key of ['collection', 'upgrades', 'tavern', 'adventurers', 'warehouse'] as const) expect(state[key]).toEqual(base[key]);
    expect(state.rng.tavern).toEqual([11, 22, 33, 44]);
    expect(new Set([state.rng.combat, state.rng.commercial, state.rng.tavern].map(String)).size).toBe(3);
  });

  it('依序執行 schema 遷移，缺少步驟則拒絕', () => {
    const { gold, ...old } = newDemo();
    const file = { ...toSaveFile(newDemo(), 'demo', T0), schemaVersion: 1, state: { ...old, coins: gold } };
    const migrations = {
      1: (s: unknown) => {
        const { coins, ...rest } = s as { coins: number };
        return { ...rest, money: coins };
      },
      2: (s: unknown) => {
        const { money, ...rest } = s as { money: number };
        return { ...rest, gold: money };
      },
    };
    const result = readSaveFile(file, 'demo', { migrations, targetVersion: 3 });
    expect(result).toMatchObject({ migratedFrom: 1, state: { gold: 1000 } });
    expect(codeOf(() => readSaveFile(file, 'demo', { migrations: {}, targetVersion: 2 }))).toBe('migration_failed');
  });
});

describe('狀態驗證', () => {
  const broken: [string, (s: GameState) => void][] = [
    ['負金幣', (s) => (s.gold = -1)],
    ['非整數 EXP', (s) => (s.expPool = 1.5)],
    ['GP 與登錄紀錄不符', (s) => (s.guildGp += 100)],
    ['倉庫數量為 0', (s) => (s.warehouse.iron_ore = 0)],
    ['持有物品卻未登錄圖鑑', (s) => (s.warehouse.herb = 1)],
    ['階段與圖鑑不符', (s) => (s.adventurers.grace!.stage = 'L')],
    ['重複神器', (s) => (s.artifacts = ['a', 'a'])],
    ['亂數狀態錯誤', (s) => (s.rng.tavern = [1, 2, 3] as never)],
    ['不存在的階段', (s) => (s.adventurers.grace!.stage = 'S' as never)],
    ['缺少擴建欄位', (s) => (s.upgrades = {} as never)],
  ];
  it.each(broken)('拒絕%s', (_name, mutate) => {
    const state = newDemo();
    expect(validateState(state)).toEqual([]);
    mutate(state);
    expect(validateState(state)).not.toEqual([]);
  });

  it('保留不認得的內容 id，避免內容改版使存檔失效', () => {
    const state = newDemo();
    state.warehouse.removed_item = 3;
    state.collection['item:removed_item'] = { gp: 1, at: T0 };
    state.guildGp += 1;
    expect(validateState(state)).toEqual([]);
  });
});

describe('存檔庫', () => {
  const file = () => toSaveFile(newDemo(), 'demo', T0);

  it('版次不符時拒絕覆寫', async () => {
    expect(await repository.write('demo', file(), 0)).toBe(1);
    await expect(repository.write('demo', file(), 0)).rejects.toBeInstanceOf(RevisionConflictError);
    expect((await repository.read('demo'))?.revision).toBe(1);
  });

  it('可在同一交易保留前一份備份', async () => {
    await repository.write('demo', { ...file(), savedAt: 1 }, 0);
    await repository.write('demo', { ...file(), savedAt: 2 }, 1, { backupPrevious: true });
    expect((await repository.readBackup('demo'))?.file).toMatchObject({ savedAt: 1 });
  });
});

describe('遊戲執行階段', () => {
  it('指令後自動存檔，重新開啟可還原', async () => {
    const session = await openSession();
    expect(session.dispatch({ type: 'demo/depositItem', itemId: 'iron_ore', count: 3 }).ok).toBe(true);
    await session.sync();
    const reopened = await openSession();
    expect(stateOf(reopened)).toEqual(stateOf(session));
  });

  it('連續指令不會遺失任何一筆', async () => {
    const session = await openSession();
    for (let i = 0; i < 20; i += 1) session.dispatch({ type: 'demo/grantGold', amount: 1 });
    await session.sync();
    expect(session.getSnapshot().save.kind).toBe('saved');
    expect(stateOf(await openSession()).gold).toBe(1020);
  });

  it('重新開啟時結算時間並立即存檔；時鐘倒退時改用新基準（X-5）', async () => {
    await openSession();
    clock = T0 + 86_400_000;
    expect(stateOf(await openSession()).lastSimulatedAt).toBe(clock);
    clock = T0;
    const rolledBack = await openSession();
    expect(stateOf(rolledBack).lastSimulatedAt).toBe(T0);
    expect(rolledBack.getSnapshot().rolledBackMs).toBe(86_400_000);
  });

  it('損毀或較新版本的存檔不會被覆寫，重置後保留為備份', async () => {
    const bad = { ...toSaveFile(newDemo(), 'demo', T0), schemaVersion: 99 };
    await repository.write('demo', bad, 0);
    const session = await openSession();
    expect(session.getSnapshot().phase).toMatchObject({ kind: 'load-failed', error: { code: 'newer_version' } });
    expect(session.dispatch({ type: 'warehouse/expand' })).toMatchObject({ error: 'not_ready' });
    await session.sync();
    expect((await repository.read('demo'))?.file).toEqual(bad);
    await session.reset();
    expect(session.getSnapshot().phase.kind).toBe('running');
    expect((await repository.readBackup('demo'))?.file).toEqual(bad);
  });

  it('匯入取代進度；無效檔案不影響目前進度', async () => {
    const session = await openSession();
    const exported = session.exportJson();
    session.dispatch({ type: 'demo/grantGold', amount: 500 });
    await expect(session.importJson('{}')).rejects.toBeInstanceOf(SaveError);
    expect(stateOf(session).gold).toBe(1500);
    await session.importJson(exported);
    expect(stateOf(session).gold).toBe(1000);
    expect(stateOf(await openSession()).gold).toBe(1000);
    expect(JSON.parse((await session.exportStoredJson('backup'))!).state.gold).toBe(1500);
  });

  it('匯入期間拒絕其他指令', async () => {
    const session = await openSession();
    const importing = session.importJson(session.exportJson());
    expect(session.dispatch({ type: 'demo/grantGold', amount: 1 })).toMatchObject({ error: 'not_ready' });
    await importing;
    expect(session.dispatch({ type: 'demo/grantGold', amount: 1 }).ok).toBe(true);
  });

  it('偵測到其他寫入者時停止存檔', async () => {
    const first = await openSession();
    const second = await openSession();
    second.dispatch({ type: 'demo/grantGold', amount: 7 });
    await second.sync();
    first.dispatch({ type: 'demo/grantGold', amount: 1 });
    await first.sync();
    expect(first.getSnapshot().phase.kind).toBe('conflict');
    expect(stateOf(await openSession()).gold).toBe(1007);
  });

  it('寫入失敗會回報，之後可重試成功', async () => {
    const session = await openSession();
    const write = repository.write.bind(repository);
    repository.write = async () => Promise.reject(new Error('空間不足'));
    session.dispatch({ type: 'demo/grantGold', amount: 1 });
    await session.sync();
    expect(session.getSnapshot()).toMatchObject({ phase: { kind: 'running' }, save: { kind: 'error', message: '空間不足' } });
    repository.write = write;
    await session.sync();
    expect(stateOf(await openSession()).gold).toBe(1001);
  });

  it('正式與測試存檔分開存放', async () => {
    (await openSession()).dispatch({ type: 'demo/grantGold', amount: 1 });
    expect(stateOf(await openSession(formalContent)).gold).toBe(1000);
  });

  const mine = { type: 'commercial/start', slot: 0, actionId: 'iron_mining', adventurerIds: ['albert_darkforge'], artifactIds: [] } as const;

  it('離線生產自動入帳一次，重新開啟不重複；摘要正確', async () => {
    const first = await openSession();
    first.dispatch(mine);
    await first.sync();
    clock = T0 + 13_333 * 100;
    const session = await openSession();
    expect(stateOf(session).warehouse.iron_ore).toBe(200);
    expect(session.getSnapshot().away).toMatchObject({ cycles: { iron_mining: 100 }, expGained: 2000, itemChanges: { iron_ore: 200 } });
    const again = await openSession();
    expect(stateOf(again)).toEqual(stateOf(session));
    expect(again.getSnapshot().away).toBeNull();
  });

  it('線上逐次更新與離線一次結算的終態相同', async () => {
    const online = await openSession();
    online.dispatch(mine);
    await online.sync();
    const file = online.exportJson();
    for (let i = 0; i < 500; i += 1) {
      clock += 700;
      online.tick();
    }
    await online.sync();
    const target = clock;
    repository = new SaveRepository(`test-${dbCount}-offline`);
    clock = T0;
    const offline = await openSession();
    await offline.importJson(file);
    clock = target;
    await offline.sync();
    expect(stateOf(offline)).toEqual(stateOf(online));
  });

  it('同步期間送出的指令不會遺失', async () => {
    const session = await openSession();
    session.dispatch(mine);
    clock += 20_000;
    const syncing = session.sync();
    expect(session.dispatch({ type: 'demo/grantGold', amount: 5 }).ok).toBe(true);
    await syncing;
    expect(stateOf(session).gold).toBe(1005);
  });

  it('大量事件分批結算：期間拒絕指令，完成後恢復', async () => {
    const session = await openSession();
    session.dispatch(mine);
    clock += 13_333 * 50_000;
    const phases: string[] = [];
    session.subscribe(() => phases.push(session.getSnapshot().phase.kind));
    expect(session.dispatch({ type: 'demo/grantGold', amount: 5 })).toMatchObject({ error: 'not_ready' });
    expect(session.getSnapshot().phase.kind).toBe('settling');
    while (session.getSnapshot().phase.kind === 'settling') await new Promise((r) => setTimeout(r, 1));
    expect(phases.filter((k) => k === 'settling').length).toBeGreaterThanOrEqual(2);
    expect(stateOf(session).warehouse.iron_ore).toBe(100_000);
    expect(session.dispatch({ type: 'demo/grantGold', amount: 5 }).ok).toBe(true);
  });
});
