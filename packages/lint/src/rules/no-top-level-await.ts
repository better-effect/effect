import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports `await`, `for await` and `await using` that run at module top level. */
export const noTopLevelAwaitRule: YagniRule = defineYagniRule({
  name: 'no-top-level-await',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report top-level await in a package we publish.' },
    messages: {
      topLevelAwait:
        '`await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later. Fix: move the work into a function that the caller awaits.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
