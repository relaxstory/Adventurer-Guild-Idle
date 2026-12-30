import { useState } from 'react';
import { meetsCondition } from '../../domain/guild';
import { shopPrices } from '../../domain/shop';
import type { ItemDef } from '../../domain/types';
import { canStore, isPositiveCount, itemCount } from '../../domain/warehouse';
import { useGame } from '../context';
import { conditionText, formatNumber } from '../text';

/** 單一物品的買或賣；倉庫頁與商店頁共用。 */
export function TradeForm({ item, mode }: { item: ItemDef; mode: 'buy' | 'sell' }) {
  const { state, content, run, confirm } = useGame();
  const [text, setText] = useState('1');
  const selling = mode === 'sell';
  const price = shopPrices(state, content, item)[mode];
  if (price === null) return <p className="muted">{selling ? '此物品無法出售。' : '此物品無法購買。'}</p>;

  const count = Number(text);
  const valid = isPositiveCount(count);
  const total = price * count;
  const held = itemCount(state, item.id);
  let problem: string | null = null;
  if (!selling && item.buyCondition && !meetsCondition(state, content.config, item.buyCondition)) {
    problem = `需${conditionText(content, item.buyCondition)}`;
  } else if (!valid) problem = '請輸入正整數';
  else if (selling && held < count) problem = `只持有 ${formatNumber(held)} 個`;
  else if (!selling && !canStore(state, content.config, item.id)) problem = '倉庫沒有空格可存放新種類';
  else if (!selling && state.gold < total) problem = `尚差 ${formatNumber(total - state.gold)} 金幣`;
  const verb = selling ? '出售' : '購買';

  return (
    <div className="trade">
      <p>
        單價 <span className="num gold">{formatNumber(price)}</span>
        {valid && `，合計 ${formatNumber(total)} 金幣`}
        {problem && <span className="bad block small">{problem}</span>}
      </p>
      <div className="row">
        <input inputMode="numeric" aria-label={`${item.name}數量`} value={text} onChange={(e) => setText(e.target.value)} />
        {selling && (
          <button type="button" onClick={() => setText(String(held))}>
            全部
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={problem !== null}
          onClick={() =>
            confirm({
              title: `${verb}${item.name}？`,
              body: (
                <p>
                  {verb} {formatNumber(count)} 個，單價 {formatNumber(price)}，{selling ? '獲得' : '支付'} {formatNumber(total)} 金幣。
                </p>
              ),
              confirmLabel: `確認${verb}`,
              onConfirm: () =>
                run({ type: selling ? 'shop/sell' : 'shop/buy', itemId: item.id, count, unitPrice: price }, `已${verb}${item.name} ×${formatNumber(count)}`),
            })
          }
        >
          {verb}
        </button>
      </div>
    </div>
  );
}
