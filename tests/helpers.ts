import { demoContent } from '../src/data/demo';
import { formalContent } from '../src/data/formal';
import type { ContentPack, GameState, Result, Tx } from '../src/domain/types';
import { transact } from '../src/state/commands';
import { createNewGame } from '../src/state/newGame';

export const T0 = 1_800_000_000_000;
export const SEED = [1, 2, 3] as const;
export { demoContent, formalContent };

export const newDemo = (): GameState => createNewGame(demoContent, T0, SEED);

/** 執行必定成功的規則並取回結果。 */
export function apply(state: GameState, run: (tx: Tx) => Result, content: ContentPack = demoContent) {
  const result = transact(state, content, run);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

export const withConfig = (patch: Partial<ContentPack['config']>, base = demoContent): ContentPack => ({
  ...base,
  config: { ...base.config, ...patch },
});
