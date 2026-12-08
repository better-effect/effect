import { err, ok, unwrap } from './result.ts';
import type { Result } from './result.ts';
import { settleSync } from './settle-sync.ts';

export type SyncResult<A, E> = Exclude<Result<A, E>, { readonly kind: 'aborted' }>;

export function airlockSync<A, E>(
  call: () => A,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<A, E> {
  const called = settleSync(call);
  if (called.kind !== 'defect') return ok(unwrap(called));
  const mapped = settleSync(() => toFailure(called.defect));
  if (mapped.kind === 'defect') {
    return { kind: 'defect', defect: mapped.defect, errors: [called.defect] };
  }
  const failure = unwrap(mapped);
  return failure === undefined ? called : err(failure);
}
