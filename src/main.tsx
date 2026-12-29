import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GameSession } from './app/session';
import { createWriterLock } from './app/writerLock';
import { selectContent } from './data';
import { SaveRepository } from './persistence/saveRepository';
import { App } from './ui/App';
import './ui/styles.css';

const AUTOSAVE_MS = 30_000;
const TICK_MS = 500;

const content = selectContent(import.meta.env.MODE);
const session = new GameSession({
  content,
  repository: new SaveRepository(),
  lock: createWriterLock(`adventurer-guild-idle:${content.id}`, navigator.locks),
  now: () => Date.now(),
  seed: () => [...crypto.getRandomValues(new Uint32Array(3))] as [number, number, number],
});

// 事件到期時更新畫面。
setInterval(() => {
  if (document.visibilityState === 'visible') session.tick();
}, TICK_MS);
// 背景計時器可能被瀏覽器停用；進度一律由時間差重建，這裡只負責定期觸發（§12.1）。
setInterval(() => {
  if (document.visibilityState === 'visible') void session.sync();
}, AUTOSAVE_MS);
document.addEventListener('visibilitychange', () => void session.sync());
window.addEventListener('pagehide', () => void session.sync());

void session.start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App session={session} />
  </StrictMode>,
);
