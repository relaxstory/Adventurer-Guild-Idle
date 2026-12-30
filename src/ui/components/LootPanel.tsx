import { useGame } from '../context';
import { formatNumber } from '../text';
import { Panel } from './ui';

/** 戰利品暫存（§6.2）；沒有內容時不顯示。 */
export function LootPanel() {
  const { state, content, run, confirm } = useGame();
  if (state.lootBuffer.length === 0) return null;
  const nameOf = (id: string) => content.items.get(id)?.name ?? id;
  return (
    <Panel
      title="戰利品暫存"
      aside={
        <span className="num">
          {state.lootBuffer.length} / {content.config.lootBufferSlots}
        </span>
      }
    >
      <p className="muted small">倉庫滿格時的戰鬥收穫。入庫後才能使用、出售並登錄圖鑑；暫存也滿時，新種類會被捨棄。</p>
      <ul className="cards" data-testid="loot-buffer">
        {state.lootBuffer.map(({ itemId, count }) => (
          <li key={itemId} className="upgrade">
            <span className="grow">
              {nameOf(itemId)} <span className="num">×{formatNumber(count)}</span>
            </span>
            <button type="button" aria-label={`入庫${nameOf(itemId)}`} onClick={() => run({ type: 'loot/take', itemId }, `${nameOf(itemId)}已入庫`)}>
              入庫
            </button>
            <button
              type="button"
              className="danger"
              aria-label={`捨棄${nameOf(itemId)}`}
              onClick={() =>
                confirm({
                  title: `捨棄${nameOf(itemId)}？`,
                  body: <p>將捨棄 {formatNumber(count)} 個，無法復原。</p>,
                  confirmLabel: '確認捨棄',
                  danger: true,
                  onConfirm: () => run({ type: 'loot/discard', itemId, count }, '已捨棄'),
                })
              }
            >
              捨棄
            </button>
          </li>
        ))}
      </ul>
      <div className="row end">
        <button type="button" className="primary" onClick={() => run({ type: 'loot/takeAll' })}>
          全部入庫
        </button>
      </div>
    </Panel>
  );
}
