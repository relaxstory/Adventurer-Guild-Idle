import { adventurersCollected, collectionProgress } from '../../domain/collection';
import type { CollectionCategory } from '../../domain/collection';
import { expPoolCapacity } from '../../domain/expPool';
import { nextLevelThreshold } from '../../domain/guild';
import { warehouseCapacity, warehouseUsedSlots } from '../../domain/warehouse';
import { CombatProgress } from '../components/CombatProgress';
import { CommercialProgress } from '../components/CommercialProgress';
import { Meter, Panel } from '../components/ui';
import { useGame } from '../context';
import { formatNumber, formatTime } from '../text';

const categories: [CollectionCategory, string][] = [
  ['item', '一般物品'],
  ['adventurer', '冒險者階段'],
  ['artifact', '神器'],
  ['dungeon', '特殊地牢'],
];

export function OverviewPage() {
  const { state, content } = useGame();
  const { config } = content;
  const next = nextLevelThreshold(state.guildLevel, config);
  const people = adventurersCollected(state, content);
  const levelNote = next === null ? '已達最高等級' : null;
  return (
    <>
      <Panel title={`公會 Lv.${state.guildLevel}`} aside={levelNote && <span className="muted">{levelNote}</span>}>
        <Meter label="公會點數 GP" value={state.guildGp} max={next} />
        <Meter label="共用經驗池" value={state.expPool} max={expPoolCapacity(state, config)} />
        <Meter label="倉庫格數" value={warehouseUsedSlots(state)} max={warehouseCapacity(state, config)} />
      </Panel>
      <Panel title="進行中的行動">
        {state.combat && (
          <div>
            <p>
              {content.dungeons.get(state.combat.setup.dungeonId)?.name ?? '地牢'}：第 {state.combat.round} 輪
            </p>
            <CombatProgress combat={state.combat} />
          </div>
        )}
        {state.lootBuffer.length > 0 && <p className="gold">戰利品暫存有 {state.lootBuffer.length} 種物品，請到「倉庫」頁處理。</p>}
        {state.commercial.length === 0 ? (
          !state.combat && <p className="muted">目前沒有行動。可到「戰鬥」或「商業」頁派遣冒險者。</p>
        ) : (
          state.commercial.map((action) => <CommercialProgress key={action.slot} action={action} />)
        )}
      </Panel>
      <Panel title="收集進度">
        <Meter label="冒險者角色" value={people.collected} max={people.total} />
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
