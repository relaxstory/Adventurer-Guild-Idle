import { resolveConfig } from '../../domain/params';
import type { AdventurerDef, ContentPack, GuildUpgradeDef, GuildUpgradeTrack } from '../../domain/types';
import { formalParams } from './params';

/** 規格 §2.3 只定案姓名與開場加入；能力、介紹待設計，不可在此補上測試內容。 */
const adventurers: AdventurerDef[] = [
  { id: 'grace', name: '格芮絲', description: null, clue: '公會成立時加入', stages: null, recruit: null },
  { id: 'albert_darkforge', name: '艾伯特．暗爐', description: null, clue: '公會成立時加入', stages: null, recruit: null },
  { id: 'riley_swiftfoot', name: '「飛毛腿」萊利', description: null, clue: '公會成立時加入', stages: null, recruit: null },
];

/** 等級資格已定案（G-4），各項成本尚未議定，因此一律為 null。 */
const upgrade = (id: GuildUpgradeTrack, name: string, levels: number[]): [GuildUpgradeTrack, GuildUpgradeDef] => [
  id,
  { id, name, steps: levels.map((requiredLevel) => ({ requiredLevel, cost: null })) },
];
const guildUpgrades = new Map([
  upgrade('combatParty', '戰鬥隊伍人數', [2, 4, 6]),
  upgrade('commercialSlots', '商業行動欄位', [2, 4]),
  upgrade('commercialCrew', '每項商業行動人數（共用）', [3, 5]),
  upgrade('tavernOffers', '酒館名單', [2, 4]),
  upgrade('tavernDiscount', '酒館刷新費減免', [3, 5, 7]),
  upgrade('expPool', '經驗池容量', [3, 5]),
  upgrade('shopStation', '商店駐派', [2]),
  upgrade('combatConsumables', '戰鬥消耗品種類', [3, 5]),
]);

export const formalContent: ContentPack = {
  id: 'formal',
  params: formalParams,
  config: resolveConfig(formalParams),
  adventurers: new Map(adventurers.map((a) => [a.id, a])),
  items: new Map(),
  artifacts: new Map(),
  dungeons: new Map(),
  monsterSpecies: new Map(),
  monsters: new Map(),
  professions: new Map(),
  guildUpgrades,
  commercialActions: new Map(),
  initialAdventurerIds: adventurers.map((a) => a.id),
};
