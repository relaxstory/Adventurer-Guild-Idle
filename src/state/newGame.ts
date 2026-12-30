import { joinAdventurer } from '../domain/collection';
import { initializeTavern } from '../domain/tavern';
import type { ContentPack, GameState, Tx } from '../domain/types';
import { createRng, splitRng } from '../domain/rng';
import { emptyTally } from '../domain/battle';

export function createNewGame(content: ContentPack, now: number, seed: readonly [number, number, number]): GameState {
  const draft: GameState = {
    createdAt: now,
    lastSimulatedAt: now,
    gold: content.config.initialGold,
    expPool: 0,
    guildGp: 0,
    guildLevel: 1,
    upgrades: {
      warehouse: 0,
      expPool: 0,
      combatParty: 0,
      combatConsumables: 0,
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
    shop: null,
    tavern: { offers: [], initialized: false },
    dungeonClears: {},
    collection: {},
    rng: splitRng(createRng(seed)),
    combat: null,
    combatSetup: null,
    combatRecord: { attempts: 0, clears: 0, failures: 0, retreats: 0, total: emptyTally(), lastRun: null, lastStop: null },
  };
  const tx: Tx = { draft, content, events: [] };
  for (const id of content.initialAdventurerIds) {
    const joined = joinAdventurer(tx, id);
    if (!joined.ok) throw new Error(`初始冒險者 ${id} 無法加入：${joined.error}`);
  }
  initializeTavern(tx);
  return draft;
}
