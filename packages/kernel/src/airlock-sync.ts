import { err } from './result.ts';
import type { Result } from './result.ts';
import { settleSync } from './settle-sync.ts';

/**
 * The result of a synchronous call: `ok`, `failure` or `defect`, and never `aborted`.
 *
 * @see https://better-effect.dev/api/core/SyncResult
 */
export type SyncResult<A, E> = Exclude<Result<A, E>, { readonly kind: 'aborted' }>;

/**
 * Runs a synchronous call and returns its value as `ok`, a throw that `toFailure` maps as `failure`, and a throw that it does not map as `defect`.
 *
 * @see https://better-effect.dev/api/core/airlockSync
 */
export function airlockSync<A, E>(
  call: () => A,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<A, E> {
  const called = settleSync(call);
  if (called.kind !== 'defect') return called;
  const mapped = settleSync(() => toFailure(called.defect));
  if (mapped.kind === 'defect') {
    return { kind: 'defect', defect: mapped.defect, errors: [called.defect] };
  }
  const failure = mapped.value;
  return failure === undefined ? called : err(failure);
}
