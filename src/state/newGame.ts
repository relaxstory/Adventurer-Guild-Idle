import { joinAdventurer } from '../domain/collection';
import type { ContentPack, GameState, Tx } from '../domain/types';
import { createRng } from '../simulation/rng';

export function createNewGame(content: ContentPack, now: number, seed: readonly [number, number, number]): GameState {
  const draft: GameState = {
    createdAt: now,
    lastSimulatedAt: now,
    // 初始金幣待決（§14）；未設定時以 0 開局，不代表正式數值。
    gold: content.config.initialGold ?? 0,
    expPool: 0,
    guildGp: 0,
    upgrades: {
      warehouse: 0,
      expPool: 0,
      combatParty: 0,
      commercialSlots: 0,
      commercialCrew: 0,
      tavernOffers: 0,
      tavernDiscount: 0,
      shopStation: 0,
    },
    adventurers: {},
    warehouse: {},
    lootBuffer: [],
    artifacts: [],
    commercial: [],
    dungeonClears: {},
    collection: {},
    rng: createRng(seed),
  };
  const tx: Tx = { draft, content, events: [] };
  for (const id of content.initialAdventurerIds) {
    const joined = joinAdventurer(tx, id);
    if (!joined.ok) throw new Error(`初始冒險者 ${id} 無法加入：${joined.error}`);
  }
  return draft;
}
