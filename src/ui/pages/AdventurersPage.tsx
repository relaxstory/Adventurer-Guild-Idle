import { PromotionPanel } from '../components/PromotionPanel';
import { StagePreview } from '../components/StagePreview';
import { Glyph, Meter, Panel } from '../components/ui';
import { expPoolCapacity } from '../../domain/expPool';
import { useGame } from '../context';

const assignmentText = { idle: '待命', combat: '戰鬥', commercial: '商業', shop: '商店駐派' } as const;

export function AdventurersPage() {
  const { state, content } = useGame();
  const owned = Object.entries(state.adventurers);
  return (
    <>
      <Panel title="經驗">
        <Meter label="共用經驗池" value={state.expPool} max={expPoolCapacity(state, content.config)} />
      </Panel>
      <Panel title="冒險者" aside={<span className="muted">{owned.length} 人，持有不設上限</span>}>
        <ul className="cards">
          {owned.map(([id, adventurer]) => {
            const def = content.adventurers.get(id);
            return (
              <li key={id}>
                <details>
                  <summary>
                    <Glyph category="adventurer" />
                    <span className="grow">{def?.name ?? `未知冒險者（${id}）`}</span>
                    <span className="stage">{adventurer.stage}</span>
                    <span className="muted">{assignmentText[adventurer.assignment.kind]}</span>
                  </summary>
                  {def && (
                    <>
                      <StagePreview def={def} current={adventurer.stage} />
                      <PromotionPanel def={def} adventurer={adventurer} />
                    </>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      </Panel>
    </>
  );
}
