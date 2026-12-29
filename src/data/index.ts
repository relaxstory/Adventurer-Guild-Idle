import type { ContentPack } from '../domain/types';
import { demoContent } from './demo';
import { formalContent } from './formal';

/** `--mode formal` 只載入正式資料；其餘模式載入測試資料並在 UI 標示。 */
export const selectContent = (mode: string): ContentPack => (mode === 'formal' ? formalContent : demoContent);
