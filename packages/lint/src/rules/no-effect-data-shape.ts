import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** The `_tag` values that name an Effect data shape (Option, Either, Exit). */
export const EFFECT_SHAPE_TAGS: readonly string[] = [
  'Some',
  'None',
  'Left',
  'Right',
  'Success',
  'Failure',
];

/** Default of the `allowTags` option: no tag value is exempt. */
export const DEFAULT_ALLOW_TAGS: readonly string[] = [];

/**
 * Red stub (T-817 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row, whose text it replaces).
 */
export const noEffectDataShapeRule: YagniRule = defineYagniRule({
  name: 'no-effect-data-shape',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { allowTags: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report objects and comparisons that use an Effect data shape (`_tag`).' },
    messages: {
      effectDataShape:
        "An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data. Fix: Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success or failure, or `{ kind }` for your own variants.",
    },
  },
  defaultOptions: [{ allowTags: DEFAULT_ALLOW_TAGS }],
  createOnce: () => ({}),
});
