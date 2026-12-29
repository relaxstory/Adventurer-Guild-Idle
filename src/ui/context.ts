import { createContext, useContext } from 'react';
import type { GameSession } from '../app/session';
import type { ContentPack, GameState } from '../domain/types';
import type { Command } from '../state/commands';
import type { ConfirmRequest } from './components/ui';

export interface GameUi {
  session: GameSession;
  content: ContentPack;
  state: GameState;
  /** 執行指令並以提示訊息回報失敗原因。 */
  run: (command: Command, successText?: string) => void;
  notify: (text: string, tone?: 'info' | 'error') => void;
  confirm: (request: ConfirmRequest) => void;
}

export const GameUiContext = createContext<GameUi | null>(null);

export function useGame(): GameUi {
  const value = useContext(GameUiContext);
  if (!value) throw new Error('useGame 必須在遊戲執行中使用');
  return value;
}
