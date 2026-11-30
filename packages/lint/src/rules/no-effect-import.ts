import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `aliases` option: no extra specifier is treated as Effect. */
export const DEFAULT_ALIASES: readonly string[] = [];

/**
 * Red stub (T-789 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet because its catalogue row is
 * still a backlog row (the catalogue spec requires every registered rule to have a built row).
 */
export const noEffectImportRule: YagniRule = defineYagniRule({
  name: 'no-effect-import',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { aliases: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report every way a file can still import Effect.' },
    messages: {
      effectImport:
        'This file still imports Effect (`effect`, `@effect/*`). Fix: run the migration codemod, or rewrite it with the Effect to better-effect table in the agent guide.',
    },
  },
  defaultOptions: [{ aliases: DEFAULT_ALIASES }],
  createOnce: () => ({}),
});
