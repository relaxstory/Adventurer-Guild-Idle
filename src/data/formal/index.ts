import { resolveConfig } from '../../domain/params';
import type { AdventurerDef, ContentPack } from '../../domain/types';
import { formalParams } from './params';

/** 規格 §2.3 只定案姓名與開場加入；能力、介紹待設計，不可在此補上測試內容。 */
const adventurers: AdventurerDef[] = [
  { id: 'grace', name: '格芮絲', description: null, clue: '公會成立時加入', stages: null },
  { id: 'albert_darkforge', name: '艾伯特．暗爐', description: null, clue: '公會成立時加入', stages: null },
  { id: 'riley_swiftfoot', name: '「飛毛腿」萊利', description: null, clue: '公會成立時加入', stages: null },
];

export const formalContent: ContentPack = {
  id: 'formal',
  params: formalParams,
  config: resolveConfig(formalParams),
  adventurers: new Map(adventurers.map((a) => [a.id, a])),
  items: new Map(),
  artifacts: new Map(),
  dungeons: new Map(),
  commercialActions: new Map(),
  initialAdventurerIds: adventurers.map((a) => a.id),
};
