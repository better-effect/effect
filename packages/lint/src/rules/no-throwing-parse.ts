import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Exported names of a schema module that throw on bad input. */
export const THROWING_PARSE_NAMES: readonly string[] = ['parse', 'parseAsync', 'parser'];

/** Modules whose throwing parse functions are reported. */
export const DEFAULT_PARSE_MODULES: readonly string[] = ['valibot'];

/** Options of `no-throwing-parse`. */
export interface NoThrowingParseOptions {
  /** Module names whose parse exports are reported; a custom list replaces the default. */
  readonly modules?: readonly string[];
}

/** Reports a throwing schema parse inside an op body (stub: empty visitor until GREEN, T-969). */
export const noThrowingParseRule: YagniRule = defineYagniRule({
  name: 'no-throwing-parse',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { modules: { type: 'array', items: { type: 'string', minLength: 1 } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a schema parse that throws inside an op body.' },
    messages: {
      throwingParse:
        '`v.parse` throws, so bad input becomes a defect. Fix: Use `await use(decode(schema)(input))` to get a typed `ParseError`',
      useDecode:
        'A typed `ParseError` replaces the thrown library error. Fix: Use `await use(decode(schema)(input))`',
    },
  },
  defaultOptions: [{ modules: DEFAULT_PARSE_MODULES }],
  createOnce: () => ({}),
});
