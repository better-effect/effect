import { mkdirSync, renameSync } from 'node:fs';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';

export function moveFile(from: string, to: string): SyncResult<void, string> {
  return airlockSync(
    () => {
      renameSync(from, to);
    },
    (thrown) => errorCode(thrown) ?? '',
  );
}

export function createFolder(folder: string): SyncResult<void, string> {
  return airlockSync(
    () => {
      mkdirSync(folder);
    },
    (thrown) => errorCode(thrown) ?? '',
  );
}
