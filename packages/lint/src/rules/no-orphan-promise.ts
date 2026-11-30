import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a thenable statement in an op body (typed; stub: the visitor is empty until GREEN, T-929). */
export const noOrphanPromiseRule: YagniRule = defineYagniRule({
  name: 'no-orphan-promise',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report a promise started inside an op that is not awaited, returned or owned by a scope.',
    },
    messages: {
      orphanPromise:
        'A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count). Fix: Await it, or wrap it in an airlock op and give that op to `s.spawn(...)` so the scope waits for it.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
