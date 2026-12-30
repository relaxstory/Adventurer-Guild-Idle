import { commercialCrewLimit } from '../../domain/commercial';
import type { CommercialActionDef, CommercialCrew } from '../../domain/types';
import { artifactText } from '../combatText';
import { useGame } from '../context';
import { attributeText } from '../text';
import { availableFor } from '../useAvailableCrew';

const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export function CrewPicker({
  def,
  slot,
  crew,
  onChange,
}: {
  def: CommercialActionDef;
  slot: number;
  crew: CommercialCrew;
  onChange: (crew: CommercialCrew) => void;
}) {
  const { state, content } = useGame();
  const limit = commercialCrewLimit(state, content.config);
  const artifactLimit = content.config.artifactSlotsPerAction;
  const available = availableFor(state, content, slot);
  const { adventurerIds, artifactIds } = crew;
  const statOf = (id: string) => {
    const stage = state.adventurers[id]?.stage;
    return (stage && content.adventurers.get(id)?.stages?.[stage].attributes[def.primaryStat]) ?? '—';
  };
  return (
    <>
      <fieldset>
        <legend>
          人員 {adventurerIds.length}/{limit}（{attributeText[def.primaryStat]}）
        </legend>
        {available.adventurerIds.length === 0 && <p className="muted">沒有待命中的冒險者。</p>}
        <div className="chips">
          {available.adventurerIds.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={adventurerIds.includes(id)}
              disabled={!adventurerIds.includes(id) && adventurerIds.length >= limit}
              onClick={() => onChange({ adventurerIds: toggle(adventurerIds, id), artifactIds })}
            >
              {content.adventurers.get(id)?.name ?? id} {statOf(id)}
            </button>
          ))}
        </div>
      </fieldset>
      {available.artifactIds.length > 0 && (
        <fieldset>
          <legend>
            商業神器 {artifactIds.length}/{artifactLimit}
          </legend>
          <div className="chips">
            {available.artifactIds.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={artifactIds.includes(id)}
                disabled={!artifactIds.includes(id) && artifactIds.length >= artifactLimit}
                onClick={() => onChange({ adventurerIds, artifactIds: toggle(artifactIds, id) })}
              >
                {content.artifacts.get(id)?.name ?? id}
              </button>
            ))}
          </div>
          {artifactIds.map((id) => (
            <p key={id} className="muted small">
              {content.artifacts.get(id)?.name}：{artifactText(content, id)}
            </p>
          ))}
        </fieldset>
      )}
    </>
  );
}
