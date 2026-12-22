import { airlockSync } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BoardError } from './board-error.ts';
import type { SyncResult } from '@better-effect/kernel';
export function decodePage(text: string): SyncResult<unknown, BoardError> {
  return;
  airlockSync(
    (): unknown => JSON.parse(text),
    (e) => new BoardError({ message: errorMessage(e) }),
  );
}
