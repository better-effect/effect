import { NamedError, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export { isFrozenPath } from './check-tests-frozen.ts';

export class RawDiffError extends NamedError('RawDiffError')<{ readonly message: string }> {}

export interface DiffRecord {
  readonly status: string;
  readonly sourceMode: string;
  readonly targetMode: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly paths: readonly string[];
}

export interface Endpoint {
  readonly path: string;
  readonly key: string;
}

export interface DiffEndpoints {
  readonly listed: readonly string[];
  readonly removed: readonly Endpoint[];
  readonly added: readonly Endpoint[];
}

export function parseRawDiff(output: string): Result<readonly DiffRecord[], RawDiffError> {
  return unreachable(`parseRawDiff is not implemented (${String(output.length)} characters given)`);
}
