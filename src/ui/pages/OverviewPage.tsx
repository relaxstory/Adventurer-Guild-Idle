import { collectionProgress } from '../../domain/collection';
import type { CollectionCategory } from '../../domain/collection';
import { expPoolCapacity } from '../../domain/expPool';
import { guildLevel, nextLevelThreshold } from '../../domain/guild';
import { warehouseCapacity, warehouseUsedSlots } from '../../domain/warehouse';
import { CommercialProgress } from '../components/CommercialProgress';
import { Meter, Panel } from '../components/ui';
import { useGame } from '../context';
import { formatNumber, formatTime } from '../text';

const categories: [CollectionCategory, string][] = [
  ['item', '一般物品'],
  ['adventurer', '冒險者'],
  ['artifact', '神器'],
  ['dungeon', '特殊地牢'],
];

export function OverviewPage() {
  const { state, content } = useGame();
  const { config } = content;
  const next = nextLevelThreshold(state.guildGp, config);
  const levelNote = config.guildLevelThresholds === null ? '等級門檻尚未定案' : next === null ? '已達目前最高等級' : null;
  return (
    <>
      <Panel title={`公會 Lv.${guildLevel(state.guildGp, config)}`} aside={levelNote && <span className="muted">{levelNote}</span>}>
        <Meter label="公會點數 GP" value={state.guildGp} max={next} />
        <Meter label="共用經驗池" value={state.expPool} max={expPoolCapacity(state, config)} />
        <Meter label="倉庫格數" value={warehouseUsedSlots(state)} max={warehouseCapacity(state, config)} />
      </Panel>
      <Panel title="進行中的行動">
        {state.commercial.length === 0 ? (
          <p className="muted">目前沒有行動。可到「商業」頁派遣冒險者；戰鬥尚未開放。</p>
        ) : (
          state.commercial.map((action) => <CommercialProgress key={action.slot} action={action} />)
        )}
      </Panel>
      <Panel title="收集進度">
        {categories.map(([category, label]) => {
          const { collected, total } = collectionProgress(state, content, category);
          return total === 0 ? (
            <p key={category} className="muted">
              {label}：尚無正式資料
            </p>
          ) : (
            <Meter key={category} label={label} value={collected} max={total} />
          );
        })}
      </Panel>
      <p className="muted small">
        冒險者 {formatNumber(Object.keys(state.adventurers).length)} 人・已結算至 {formatTime(state.lastSimulatedAt)}
      </p>
    </>
  );
}
