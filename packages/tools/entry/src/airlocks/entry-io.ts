import { existsSync } from 'node:fs';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';

export function pathExists(target: string): SyncResult<boolean, never> {
  return airlockSync<boolean, never>(
    () => existsSync(target),
    () => undefined,
  );
}
