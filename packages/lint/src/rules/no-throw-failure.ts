import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `taggedModules` option: an imported class is not judged because nothing is known about it. */
export const DEFAULT_TAGGED_MODULES: readonly string[] = [];

/**
 * Red stub (T-793 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It replaces the planned `no-throw-in-op` (renamed in the catalogue)
 * and is not registered in `index.ts` yet because its catalogue row is still a backlog row (the catalogue spec
 * requires every registered rule to have a built row).
 */
export const noThrowFailureRule: YagniRule = defineYagniRule({
  name: 'no-throw-failure',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { taggedModules: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a Tagged failure that is thrown instead of returned with fail.' },
    messages: {
      throwFailure:
        'A tagged failure is thrown, so it becomes a defect and `recover` and `retryOnError` never see it. Fix: return it with `return fail(new X(...))`.',
      returnFail: 'Return the failure with `return fail(...)`.',
    },
  },
  defaultOptions: [{ taggedModules: DEFAULT_TAGGED_MODULES }],
  createOnce: () => ({}),
});
