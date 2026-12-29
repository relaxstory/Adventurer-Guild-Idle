import { useEffect, useState } from 'react';

/** 僅供畫面倒數與進度條使用；遊戲結算不依賴此計時器。 */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
