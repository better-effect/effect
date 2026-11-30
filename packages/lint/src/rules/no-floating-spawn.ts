import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a scope handle that outlives the scope body (stub: the visitor is empty until GREEN, T-921). */
export const noFloatingSpawnRule: YagniRule = defineYagniRule({
  name: 'no-floating-spawn',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report a scope handle used after the scope body returned, so spawned children have no owner.',
    },
    messages: {
      escapingScope:
        '`s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it. Fix: Spawn only inside the `scope` callback and keep `s` local.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
