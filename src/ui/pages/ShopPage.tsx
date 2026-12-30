import { useState } from 'react';
import { isStationReady, shopPrices } from '../../domain/shop';
import type { ItemDef } from '../../domain/types';
import { itemCount } from '../../domain/warehouse';
import { TradeForm } from '../components/TradeForm';
import { Glyph, Panel } from '../components/ui';
import { useGame } from '../context';
import { formatDuration, formatNumber, shopSkillText } from '../text';
import { useNow } from '../useNow';

export function ShopPage() {
  const { state, content } = useGame();
  const [mode, setMode] = useState<'buy' | 'sell'>('buy');
  const items = [...content.items.values()].filter((i) =>
    mode === 'buy' ? i.buyable : itemCount(state, i.id) > 0 && shopPrices(state, content, i).sell !== null,
  );
  return (
    <>
      <StationPanel />
      <Panel title="交易">
        <div className="chips" role="group" aria-label="交易方式">
          <button type="button" aria-pressed={mode === 'buy'} onClick={() => setMode('buy')}>
            購買
          </button>
          <button type="button" aria-pressed={mode === 'sell'} onClick={() => setMode('sell')}>
            出售
          </button>
        </div>
        {items.length === 0 && <p className="muted">{mode === 'buy' ? '目前沒有販售的商品。' : '沒有可出售的物品。'}</p>}
        <ul className="cards" data-testid="shop-items">
          {items.map((item) => (
            <ShopRow key={`${mode}-${item.id}`} item={item} mode={mode} />
          ))}
        </ul>
      </Panel>
    </>
  );
}

function ShopRow({ item, mode }: { item: ItemDef; mode: 'buy' | 'sell' }) {
  const { state, content } = useGame();
  return (
    <li>
      <details>
        <summary>
          <Glyph category="item" />
          <span className="grow">
            {item.name}
            <span className="muted small block">持有 {formatNumber(itemCount(state, item.id))}</span>
          </span>
          <span className="num gold">{formatNumber(shopPrices(state, content, item)[mode] ?? 0)}</span>
        </summary>
        <TradeForm item={item} mode={mode} />
      </details>
    </li>
  );
}

function StationPanel() {
  const { state, content, run, confirm } = useGame();
  const now = useNow();
  if (state.upgrades.shopStation === 0) {
    return (
      <Panel title="商店駐派">
        <p className="muted">完成「商店駐派」擴建後開放。未開放時仍可正常買賣。</p>
      </Panel>
    );
  }
  const { shop } = state;
  const skillsOf = (id: string): string => {
    const stage = state.adventurers[id]?.stage;
    const skills = (stage && content.adventurers.get(id)?.stages?.[stage].shopSkills) ?? [];
    return skills.map((s) => shopSkillText(content, s)).join('；') || '無商店技能';
  };
  const nameOf = (id: string): string => content.adventurers.get(id)?.name ?? id;
  const idle = Object.entries(state.adventurers).filter(([, a]) => a.assignment.kind === 'idle');
  const prep = formatDuration(content.config.shopPrepMs);

  return (
    <Panel title="商店駐派">
      {shop ? (
        <>
          <p>
            {nameOf(shop.adventurerId)}（{state.adventurers[shop.adventurerId]?.stage}）：{skillsOf(shop.adventurerId)}
          </p>
          <div className="row between">
            <p className={isStationReady(state) ? 'gold' : 'muted'}>
              {isStationReady(state) ? '技能生效中' : `準備中，剩餘 ${formatDuration(Math.max(0, shop.readyAt - now))}`}
            </p>
            <button type="button" onClick={() => run({ type: 'shop/unassign' }, '已結束駐派')}>
              結束駐派
            </button>
          </div>
        </>
      ) : (
        <p className="muted">目前無人駐派。</p>
      )}
      <fieldset>
        <legend>{shop ? '更換人員' : '選擇人員'}（準備 {prep} 後技能生效）</legend>
        {idle.length === 0 && <p className="muted">沒有待命中的冒險者。</p>}
        <div className="chips">
          {idle.map(([id]) => (
            <button
              key={id}
              type="button"
              onClick={() =>
                confirm({
                  title: `派${nameOf(id)}駐店？`,
                  body: (
                    <p>
                      {skillsOf(id)}。需準備 {prep}，期間以原價交易{shop && '；目前駐派人員的加成會立即失效'}。
                    </p>
                  ),
                  confirmLabel: '確認駐派',
                  onConfirm: () => run({ type: 'shop/assign', adventurerId: id }, `${nameOf(id)}開始準備`),
                })
              }
            >
              {nameOf(id)}
            </button>
          ))}
        </div>
      </fieldset>
    </Panel>
  );
}
