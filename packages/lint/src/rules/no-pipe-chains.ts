import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/**
 * Red stub (T-801 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row).
 */
export const noPipeChainsRule: YagniRule = defineYagniRule({
  name: 'no-pipe-chains',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report pipe, flow and .pipe chains that build an op.' },
    messages: {
      pipeChain:
        'A `pipe(...)` or `flow(...)` chain is used to build an op. Fix: Write the steps as named `const`s and plain `await` calls.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
