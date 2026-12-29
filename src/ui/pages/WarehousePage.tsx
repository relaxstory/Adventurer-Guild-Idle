import { useState } from 'react';
import type { ItemTag } from '../../domain/types';
import { warehouseCapacity, warehouseExpansionCost, warehouseUsedSlots } from '../../domain/warehouse';
import { Glyph, Meter, Panel } from '../components/ui';
import { useGame } from '../context';
import { formatNumber, tagText } from '../text';

const filters: (ItemTag | 'all')[] = ['all', 'material', 'product', 'consumable', 'special'];

export function WarehousePage() {
  const { state, content, run, confirm } = useGame();
  const [filter, setFilter] = useState<ItemTag | 'all'>('all');
  const { config } = content;
  const capacity = warehouseCapacity(state, config);
  const used = warehouseUsedSlots(state);
  const cost = warehouseExpansionCost(state, config);
  const rows = Object.entries(state.warehouse)
    .map(([id, count]) => ({ id, count, def: content.items.get(id) }))
    .filter(({ def }) => filter === 'all' || def?.tags.includes(filter));

  return (
    <>
      <Panel title="倉庫">
        <Meter label="已使用格數" value={used} max={capacity} />
        <div className="row between">
          <p className="muted">
            {cost === null
              ? '擴建費用尚未定案'
              : state.gold < cost
                ? `擴建需 ${formatNumber(cost)} 金幣，尚差 ${formatNumber(cost - state.gold)}`
                : `擴建 1 格需 ${formatNumber(cost)} 金幣`}
          </p>
          <button
            type="button"
            className="primary"
            disabled={cost === null || state.gold < cost}
            onClick={() =>
              cost !== null &&
              confirm({
                title: '擴建倉庫？',
                body: (
                  <p>
                    支付 {formatNumber(cost)} 金幣，容量 {capacity} → {capacity + 1} 格，立即完成。支付後剩餘{' '}
                    {formatNumber(state.gold - cost)} 金幣。
                  </p>
                ),
                confirmLabel: '支付並擴建',
                onConfirm: () => run({ type: 'warehouse/expand' }, '倉庫已擴建 1 格'),
              })
            }
          >
            擴建
          </button>
        </div>
      </Panel>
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
                <Glyph category="item" />
                <span className="grow">
                  {def?.name ?? `未知物品（${id}）`}
                  <span className="muted small block">{def?.tags.map((t) => tagText[t]).join('・')}</span>
                </span>
                <span className="num">×{formatNumber(count)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
