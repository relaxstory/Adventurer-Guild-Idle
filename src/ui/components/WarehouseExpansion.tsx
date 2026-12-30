import { warehouseCapacity, warehouseExpansionCost } from '../../domain/warehouse';
import { useGame } from '../context';
import { formatNumber } from '../text';

export function WarehouseExpansion() {
  const { state, content, run, confirm } = useGame();
  const cost = warehouseExpansionCost(state, content.config);
  const capacity = warehouseCapacity(state, content.config);
  return (
    <div className="row between">
      <p className="muted">
        擴建 1 格需 {formatNumber(cost)} 金幣
        {state.gold < cost && `，尚差 ${formatNumber(cost - state.gold)}`}
      </p>
      <button
        type="button"
        className="primary"
        disabled={state.gold < cost}
        onClick={() =>
          confirm({
            title: '擴建倉庫？',
            body: (
              <p>
                支付 {formatNumber(cost)} 金幣，容量 {capacity} → {capacity + 1} 格，立即完成。支付後剩餘 {formatNumber(state.gold - cost)} 金幣。
              </p>
            ),
            confirmLabel: '支付並擴建',
            onConfirm: () => run({ type: 'warehouse/expand' }, '倉庫已擴建 1 格'),
          })
        }
      >
        擴建倉庫
      </button>
    </div>
  );
}
