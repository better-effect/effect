import { notImplemented } from './not-implemented.ts';
import type { Result } from './result.ts';

export type SyncResult<A, E> = Exclude<Result<A, E>, { readonly kind: 'aborted' }>;

export const airlockSync: <A, E>(
  call: () => A,
  toFailure: (thrown: unknown) => E | undefined,
) => SyncResult<A, E> = notImplemented;
