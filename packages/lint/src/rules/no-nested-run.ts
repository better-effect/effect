import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `airlockDirs` option: directory names whose files may call `run` (inbound recipes). */
export const DEFAULT_AIRLOCK_DIRS: readonly string[] = ['airlocks'];

/**
 * Red stub (T-809 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row, whose fix kind is `suggestion`).
 */
export const noNestedRunRule: YagniRule = defineYagniRule({
  name: 'no-nested-run',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { airlockDirs: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report `run(...)` inside an op body; sub-ops are called with `use`.' },
    messages: {
      nestedRun:
        '`run(...)` inside an op starts a fresh call that loses the signal, clock and deps. Fix: Call the sub-op with `await use(sub)`.',
      useSub: 'Call the sub-op with `use(sub)` (the deps and options are inherited).',
      useSubAddBinding:
        'Call the sub-op with `use(sub)` and add `use` to the destructured context parameter.',
    },
  },
  defaultOptions: [{ airlockDirs: DEFAULT_AIRLOCK_DIRS }],
  createOnce: () => ({}),
});
