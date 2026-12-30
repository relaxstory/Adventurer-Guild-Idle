import type { RngState, RngStates } from './types';

/** sfc32：狀態只有四個 uint32，可直接存檔，重載後接續同一序列（§12.3）。 */
export function nextUint32(state: RngState): number {
  const [a, b, c, d] = state;
  const t = (((a + b) | 0) + d) | 0;
  state[0] = (b ^ (b >>> 9)) >>> 0;
  state[1] = (c + (c << 3)) >>> 0;
  state[2] = (((c << 21) | (c >>> 11)) + t) >>> 0;
  state[3] = (d + 1) >>> 0;
  return t >>> 0;
}

/** 回傳 [0, 1)，並就地推進狀態。 */
export const nextFloat = (state: RngState): number => nextUint32(state) / 0x1_0000_0000;

export function createRng(seed: readonly [number, number, number]): RngState {
  const state: RngState = [seed[0] >>> 0, seed[1] >>> 0, seed[2] >>> 0, 1];
  for (let i = 0; i < 12; i += 1) nextUint32(state);
  return state;
}

/**
 * 由一組狀態衍生三組獨立亂數；酒館沿用原狀態，因此舊存檔的後續名單不變（X-6）。
 * 舊存檔遷移也使用此函式：修改算法會改變遷移結果，請勿更動。
 */
export function splitRng(source: RngState): RngStates {
  const derive = (salt: number): RngState =>
    createRng([(source[0] ^ salt) >>> 0, (source[1] + source[3]) >>> 0, (source[2] ^ Math.imul(salt, 0x9e3779b1)) >>> 0]);
  return { combat: derive(0x434f4d42), commercial: derive(0x5452_4144), tavern: [...source] };
}
