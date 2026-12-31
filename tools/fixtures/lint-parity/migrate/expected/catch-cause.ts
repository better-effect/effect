import type { Op } from '@better-effect/kit/core';
import { causeOf, op, settle } from '@better-effect/kit/core';

declare const write: Op<void, Error>;
declare const report: (error: unknown) => void;

export const rollback = op('rollback')(async ({ use }) => {
  const o = await use(settle(write));
  if (o.kind === 'ok') return o.value;
  if (o.kind === 'aborted') throw o.reason;
  report(causeOf(o));
  return 0;
});
