import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/**
 * Red stub (T-795 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet because its catalogue row is
 * still a backlog row (the catalogue spec requires every registered rule to have a built row).
 */
export const noFailWithoutReturnRule: YagniRule = defineYagniRule({
  name: 'no-fail-without-return',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: { description: 'Require the op context fail call to be returned.' },
    messages: {
      failNotReturned:
        '`fail(...)` is not returned, so the code below it still runs and the op may end ok. Fix: write `return fail(...)`.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
