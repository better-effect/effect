import { unwatchFile, watchFile as watchStat } from 'node:fs';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { FileWatch, FileWatchInput } from '@better-effect/zf-ports';

export const STAT_EVERY_MS = 500;

export function watchFile(input: FileWatchInput): SyncResult<FileWatch, never> {
  return settleSync(() => {
    const file = path.join(input.dir, input.name);
    let open = true;
    const listener = (): void => {
      if (open) input.onChange();
    };
    watchStat(file, { interval: STAT_EVERY_MS, persistent: false }, listener);
    return {
      close: () => {
        open = false;
        unwatchFile(file, listener);
      },
    };
  });
}
