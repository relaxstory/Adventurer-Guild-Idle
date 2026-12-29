import { useState } from 'react';
import { Panel } from '../components/ui';
import { useGame } from '../context';

/** 僅測試資料包可見。所有操作仍走正式的入庫、登錄與 GP 規則。 */
export function DemoPage() {
  const { content, state, run } = useGame();
  const items = [...content.items.values()];
  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [count, setCount] = useState('10');

  return (
    <>
      <Panel title="物品">
        <p className="muted">模擬產出與消耗，用來驗證堆疊、滿倉、圖鑑與 GP。</p>
        <div className="row">
          <label>
            物品
            <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}（{state.warehouse[i.id] ?? 0}）
                </option>
              ))}
            </select>
          </label>
          <label>
            數量
            <input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <button type="button" className="primary" onClick={() => run({ type: 'demo/depositItem', itemId, count: Number(count) }, '已入庫')}>
            入庫
          </button>
          <button type="button" onClick={() => run({ type: 'demo/withdrawItem', itemId, count: Number(count) }, '已扣除')}>
            扣除
          </button>
          <button
            type="button"
            onClick={() => {
              const next = items.find((i) => !Object.hasOwn(state.warehouse, i.id));
              if (next) run({ type: 'demo/depositItem', itemId: next.id, count: 1 });
            }}
          >
            入庫一種新物品
          </button>
        </div>
      </Panel>
      <Panel title="資源與收集">
        <div className="row">
          <button type="button" onClick={() => run({ type: 'demo/grantGold', amount: 1000 }, '金幣 +1,000')}>
            金幣 +1,000
          </button>
          <button type="button" onClick={() => run({ type: 'demo/upgradeCommercial', track: 'commercialSlots' }, '商業欄位 +1')}>
            商業欄位 +1
          </button>
          <button type="button" onClick={() => run({ type: 'demo/upgradeCommercial', track: 'commercialCrew' }, '商業人數上限 +1')}>
            商業人數上限 +1
          </button>
          {[...content.adventurers.values()]
            .filter((a) => !content.initialAdventurerIds.includes(a.id))
            .map((a) => (
              <button key={a.id} type="button" onClick={() => run({ type: 'demo/joinAdventurer', adventurerId: a.id })}>
                加入{a.name}
              </button>
            ))}
          {[...content.artifacts.values()].map((a) => (
            <button key={a.id} type="button" onClick={() => run({ type: 'demo/obtainArtifact', artifactId: a.id })}>
              取得{a.name}
            </button>
          ))}
          {[...content.dungeons.values()].map((d) => (
            <button key={d.id} type="button" onClick={() => run({ type: 'demo/clearDungeon', dungeonId: d.id }, `已記錄通關：${d.name}`)}>
              通關{d.name}
            </button>
          ))}
        </div>
      </Panel>
    </>
  );
}
