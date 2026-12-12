import { execFileSync } from 'node:child_process';
import { airlockSync, NamedError } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';

export class PickError extends NamedError('PickError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export const GH_OUTPUT_LIMIT = 268_435_456;

export function gh(args: readonly string[]): SyncResult<string, PickError> {
  return airlockSync(
    () =>
      execFileSync('gh', [...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        maxBuffer: GH_OUTPUT_LIMIT,
      }),
    (thrown) =>
      new PickError({ message: `gh ${args.join(' ')}: ${errorMessage(thrown)}`, cause: thrown }),
  );
}
