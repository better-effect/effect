import { notImplemented } from './not-implemented.ts';
import type { Result } from './result.ts';

export const settleSync: <A>(call: () => A) => Result<A, never> = notImplemented;
