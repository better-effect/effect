import { deferred } from '../../../kernel/test/support/deferred.ts';

export { deferred } from '../../../kernel/test/support/deferred.ts';
export type { Deferred } from '../../../kernel/test/support/deferred.ts';
export { early, flush, flushAll, untilAborted } from '../../../kernel/test/support/ops.ts';
export { settledProbe as watch } from '../../../kernel/test/support/unhandled.ts';

export interface Gate {
  readonly promise: Promise<undefined>;
  readonly resolve: () => void;
}

export function gate(): Gate {
  const inner = deferred<undefined>();
  return {
    promise: inner.promise,
    resolve: () => {
      inner.resolve(undefined);
    },
  };
}
