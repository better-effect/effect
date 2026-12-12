import { execFileSync } from 'node:child_process';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { PickError } from '@better-effect/tools-pick';

export function pause(seconds: number): SyncResult<string, PickError> {
  return airlockSync(
    () => execFileSync('sleep', [String(seconds)], { encoding: 'utf8', stdio: 'pipe' }),
    (thrown) => new PickError({ message: `sleep: ${errorMessage(thrown)}`, cause: thrown }),
  );
}
