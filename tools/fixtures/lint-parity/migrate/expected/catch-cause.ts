import type { Op } from '@better-effect/core';
import { op, settle } from '@better-effect/core';

declare const write: Op<void, Error>;
declare const report: (error: unknown) => void;

export const rollback = op('rollback')(async ({ use }) => {
  const o = await use(settle(write));
  if (o.kind === 'ok') return o.value;
  if (o.kind === 'aborted') throw o.reason;
  report(o.kind === 'defect' ? o.defect : o.error);
  return 0;
});
