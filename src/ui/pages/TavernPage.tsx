import { recruitCandidates, tavernCapacity, tavernRefreshCost } from '../../domain/tavern';
import { StagePreview } from '../components/StagePreview';
import { Glyph, Panel } from '../components/ui';
import { useGame } from '../context';
import { formatNumber } from '../text';

export function TavernPage() {
  const { state, content, run, confirm } = useGame();
  const { config } = content;
  const capacity = tavernCapacity(state, config);
  const cost = tavernRefreshCost(state, config);
  const hasCandidates = recruitCandidates(state, content, 'tavern').length > 0;
  const direct = recruitCandidates(state, content, 'direct');
  const slots = Array.from({ length: capacity }, (_, i) => ({ key: `slot-${i}`, id: state.tavern.offers[i] ?? null }));

  return (
    <>
      <Panel title="酒館" aside={<span className="muted">名單 {capacity} 格</span>}>
        <ul className="cards" data-testid="tavern-offers">
          {slots.map(({ key, id }) => (
            <li key={key} className={id ? undefined : 'uncollected'}>
              {id ? <Candidate id={id} via="tavern" /> : <span className="muted">空位，刷新後才會補上</span>}
            </li>
          ))}
        </ul>
        <div className="row between">
          <p className="muted">
            {!hasCandidates
              ? '目前沒有可招募的冒險者，無法刷新。'
              : state.gold < cost
                ? `刷新需 ${formatNumber(cost)} 金幣，尚差 ${formatNumber(cost - state.gold)}`
                : `刷新需 ${formatNumber(cost)} 金幣`}
          </p>
          <button
            type="button"
            className="primary"
            disabled={!hasCandidates || state.gold < cost}
            onClick={() =>
              confirm({
                title: '刷新名單？',
                body: <p>支付 {formatNumber(cost)} 金幣，整份名單重新抽選，可能再次出現相同的冒險者。</p>,
                confirmLabel: '支付並刷新',
                onConfirm: () => run({ type: 'tavern/refresh' }, '名單已刷新'),
              })
            }
          >
            刷新名單
          </button>
        </div>
      </Panel>
      {direct.length > 0 && (
        <Panel title="特殊加入">
          <ul className="cards">
            {direct.map((a) => (
              <li key={a.id}>
                <Candidate id={a.id} via="direct" />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function Candidate({ id, via }: { id: string; via: 'tavern' | 'direct' }) {
  const { state, content, run, confirm } = useGame();
  const def = content.adventurers.get(id);
  const cost = def?.recruit?.cost;
  if (!def || cost === undefined) return <span className="muted">未知冒險者（{id}）</span>;
  const costText = cost === 0 ? '免費' : `${formatNumber(cost)} 金幣`;
  return (
    <details>
      <summary>
        <Glyph category="adventurer" />
        <span className="grow">{def.name}</span>
        <span className="num gold">{costText}</span>
      </summary>
      <StagePreview def={def} current={null} />
      <div className="row between">
        <p className="muted">{state.gold < cost && `尚差 ${formatNumber(cost - state.gold)} 金幣`}</p>
        <button
          type="button"
          className="primary"
          disabled={state.gold < cost}
          onClick={() =>
            confirm({
              title: `招募${def.name}？`,
              body: (
                <p>
                  費用：{costText}。加入後永久保留，從 N 階段開始。
                </p>
              ),
              confirmLabel: '確認招募',
              onConfirm: () =>
                run({ type: via === 'tavern' ? 'tavern/recruit' : 'tavern/recruitDirect', adventurerId: id }, `${def.name}加入公會`),
            })
          }
        >
          招募
        </button>
      </div>
    </details>
  );
}
