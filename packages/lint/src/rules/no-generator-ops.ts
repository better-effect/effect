import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/**
 * Red stub (T-799 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row).
 */
export const noGeneratorOpsRule: YagniRule = defineYagniRule({
  name: 'no-generator-ops',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report generator op bodies and leftover Effect generators.' },
    messages: {
      generatorOp:
        'An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions. Fix: Rewrite it as `async` with `await use(...)`.',
      effectGen:
        'An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions. Fix: Run `be upgrade` (the `migrate-gen` rule converts it), or write an `async` op body with `await use(...)`.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
