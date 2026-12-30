import { useState } from 'react';
import type { ItemTag } from '../../domain/types';
import { warehouseCapacity, warehouseUsedSlots } from '../../domain/warehouse';
import { LootPanel } from '../components/LootPanel';
import { TradeForm } from '../components/TradeForm';
import { WarehouseExpansion } from '../components/WarehouseExpansion';
import { consumableText } from '../combatText';
import { Glyph, Meter, Panel } from '../components/ui';
import { useGame } from '../context';
import { formatNumber, tagText } from '../text';

const filters: (ItemTag | 'all')[] = ['all', 'material', 'product', 'consumable', 'special'];

export function WarehousePage() {
  const { state, content } = useGame();
  const [filter, setFilter] = useState<ItemTag | 'all'>('all');
  const { config } = content;
  const capacity = warehouseCapacity(state, config);
  const used = warehouseUsedSlots(state);
  const rows = Object.entries(state.warehouse)
    .map(([id, count]) => ({ id, count, def: content.items.get(id) }))
    .filter(({ def }) => filter === 'all' || def?.tags.includes(filter));

  return (
    <>
      <Panel title="倉庫">
        <Meter label="已使用格數" value={used} max={capacity} />
        <WarehouseExpansion />
      </Panel>
      <LootPanel />
      <Panel title="物品">
        <div className="chips" role="group" aria-label="依標籤篩選">
          {filters.map((f) => (
            <button key={f} type="button" aria-pressed={f === filter} onClick={() => setFilter(f)}>
              {f === 'all' ? '全部' : tagText[f]}
            </button>
          ))}
        </div>
        {rows.length === 0 ? (
          <p className="muted">{used === 0 ? '倉庫是空的。' : '沒有符合此標籤的物品。'}</p>
        ) : (
          <ul className="slots" data-testid="warehouse-items">
            {rows.map(({ id, count, def }) => (
              <li key={id}>
                <details>
                  <summary>
                    <Glyph category="item" />
                    <span className="grow">
                      {def?.name ?? `未知物品（${id}）`}
                      <span className="muted small block">{def?.tags.map((t) => tagText[t]).join('・')}</span>
                    </span>
                    <span className="num">×{formatNumber(count)}</span>
                  </summary>
                  {def?.consumable && <p className="muted small">戰鬥消耗品：{consumableText(content, def.consumable)}</p>}
                  {def && <TradeForm item={def} mode="sell" />}
                </details>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
