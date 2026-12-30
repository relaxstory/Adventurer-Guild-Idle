import { occupiedArtifacts } from '../domain/commercial';
import type { CommercialCrew, ContentPack, GameState } from '../domain/types';
import { useGame } from './context';

/** 可配置到指定欄位的人員與商業型神器：待命中，或已由同一欄位占用。 */
export function availableFor(state: GameState, content: ContentPack, slot: number): CommercialCrew {
  const taken = state.commercial.filter((a) => a.slot !== slot).flatMap(occupiedArtifacts);
  return {
    adventurerIds: Object.entries(state.adventurers)
      .filter(([, { assignment: a }]) => a.kind === 'idle' || (a.kind === 'commercial' && a.slot === slot))
      .map(([id]) => id),
    artifactIds: state.artifacts.filter((id) => !taken.includes(id) && content.artifacts.get(id)?.kind === 'commercial'),
  };
}

/** 濾掉勾選之後已被其他活動占用的人員與神器。 */
export function useAvailableCrew(choice: CommercialCrew, slot: number): CommercialCrew {
  const { state, content } = useGame();
  const available = availableFor(state, content, slot);
  return {
    adventurerIds: choice.adventurerIds.filter((id) => available.adventurerIds.includes(id)),
    artifactIds: choice.artifactIds.filter((id) => available.artifactIds.includes(id)),
  };
}
