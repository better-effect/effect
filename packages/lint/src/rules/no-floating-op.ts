import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

const TEXT =
  'The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost. Fix: put `await` (or `return`) in front of it.';

/**
 * Red stub (T-791 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet because its catalogue row is
 * still a backlog row (the catalogue spec requires every registered rule to have a built row).
 */
export const noFloatingOpRule: YagniRule = defineYagniRule({
  name: 'no-floating-op',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a dropped result of use, settle or run, or an op that is never run.',
    },
    messages: { floatingCall: TEXT, floatingOp: TEXT, awaitUse: 'Wrap it as `await use(<expr>)`.' },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
