import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnderscoreTagRule } from '../../src/rules/no-underscore-tag.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  {
    name: '[no-underscore-tag] valid, the Effect data-shape tags are left to `no-effect-data-shape`',
    code: lines(
      "type Option = { readonly _tag: 'Some'; readonly value: number } | { readonly _tag: 'None' };",
      "export const some: Option = { _tag: 'Some', value: 1 };",
      'export function isSome(o: Option): boolean {',
      "  return o._tag === 'Some';",
      '}',
      "type Either = { readonly _tag: 'Left'; readonly left: string } | { readonly _tag: 'Right'; readonly right: number };",
      'export function side(e: Either): number {',
      '  switch (e._tag) {',
      "    case 'Left':",
      '      return 0;',
      "    case 'Right':",
      '      return e.right;',
      '  }',
      '}',
    ),
  },
  {
    name: '[no-underscore-tag] valid, `name`, `kind` and other look-alike names are not judged',
    code: lines(
      'declare const e: { readonly name: string; readonly kind: string; readonly __tag: string; readonly _tags: string };',
      "export const parts = [e.name, e.kind, e.__tag, e._tags, e['name']];",
      "export const shape = { name: 'NotFound', kind: 'data' };",
    ),
  },
  {
    name: '[no-underscore-tag] valid, known gaps are pinned: destructuring, an indexed access type and a non-literal value',
    code: lines(
      'declare const e: { readonly _tag: string };',
      'declare const tag: string;',
      'const { _tag } = e;',
      "export type NameOf = (typeof e)['_tag'];",
      'export const dynamic = { _tag: tag };',
      'export { _tag };',
    ),
  },
  {
    name: '[no-underscore-tag] valid, a file that imports Effect is migration territory and is skipped as a whole',
    code: lines(
      "import { Option } from 'effect';",
      "declare const e: { readonly _tag: 'NotFound' };",
      "export const label = Option.some(e._tag === 'NotFound' ? { _tag: 'Gone' } : e);",
    ),
  },
  {
    name: '[no-underscore-tag] valid, an import from an `@effect/` package or an `effect/` subpath also skips the file',
    code: lines(
      "import type { Schema } from '@effect/schema';",
      "export { pipe } from 'effect/Function';",
      "declare const e: { readonly _tag: 'NotFound' };",
      'export const tag = e._tag;',
      'export type Parsed = Schema.Schema<string>;',
    ),
  },
  {
    name: '[no-underscore-tag] valid, Effect data-shape tags stay ignored inside the fix shapes',
    code: lines(
      "import { recover } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare const load: Op<string, { readonly name: string }, unknown>;',
      "export const safe = recover(load, { A: (e) => e._tag === 'Some' });",
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: "[no-underscore-tag] `e._tag === 'NotFound'` is reported with the suggestion `e.name === 'NotFound'`",
    code: lines(
      "import type { NamedError } from '@better-effect/core';",
      "type Failure = NamedError<'NotFound'> | NamedError<'Gone'>;",
      'export function label(e: Failure): string {',
      "  if (e._tag === 'NotFound') {",
      "    return 'missing';",
      '  }',
      "  return 'gone';",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 4, 9), [
        {
          messageId: 'useName',
          output: lines(
            "import type { NamedError } from '@better-effect/core';",
            "type Failure = NamedError<'NotFound'> | NamedError<'Gone'>;",
            'export function label(e: Failure): string {',
            "  if (e.name === 'NotFound') {",
            "    return 'missing';",
            '  }',
            "  return 'gone';",
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-underscore-tag] `switch (e._tag)` is reported once on the member, the case labels are untouched',
    code: lines(
      "import type { NamedError } from '@better-effect/core';",
      "declare const e: NamedError<'A'> | NamedError<'B'>;",
      'export function code(): number {',
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '  }',
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 4, 13), [
        {
          messageId: 'useName',
          output: lines(
            "import type { NamedError } from '@better-effect/core';",
            "declare const e: NamedError<'A'> | NamedError<'B'>;",
            'export function code(): number {',
            '  switch (e.name) {',
            "    case 'A':",
            '      return 1;',
            "    case 'B':",
            '      return 2;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-underscore-tag] exceptional, a bracket access and the optional forms are reported and rewritten to `.name`',
    code: lines(
      "import type { NamedError } from '@better-effect/core';",
      "declare const e: NamedError<'A'>;",
      "declare const maybe: NamedError<'A'> | undefined;",
      'export const tags = [',
      "  e['_tag'],",
      '  maybe?._tag,',
      "  maybe?.['_tag'],",
      '];',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 5, 5), [
        {
          messageId: 'useName',
          output: lines(
            "import type { NamedError } from '@better-effect/core';",
            "declare const e: NamedError<'A'>;",
            "declare const maybe: NamedError<'A'> | undefined;",
            'export const tags = [',
            '  e.name,',
            '  maybe?._tag,',
            "  maybe?.['_tag'],",
            '];',
          ),
        },
      ]),
      suggest(reportAt('underscoreTag', 6, 10), [
        {
          messageId: 'useName',
          output: lines(
            "import type { NamedError } from '@better-effect/core';",
            "declare const e: NamedError<'A'>;",
            "declare const maybe: NamedError<'A'> | undefined;",
            'export const tags = [',
            "  e['_tag'],",
            '  maybe?.name,',
            "  maybe?.['_tag'],",
            '];',
          ),
        },
      ]),
      suggest(reportAt('underscoreTag', 7, 11), [
        {
          messageId: 'useName',
          output: lines(
            "import type { NamedError } from '@better-effect/core';",
            "declare const e: NamedError<'A'>;",
            "declare const maybe: NamedError<'A'> | undefined;",
            'export const tags = [',
            "  e['_tag'],",
            '  maybe?._tag,',
            '  maybe?.name,',
            '];',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: "[no-underscore-tag] a write `entry._tag = 'Retry'` is reported with a suggestion too",
    code: lines(
      "type Entry = Record<'_tag' | 'name', string>;",
      'export function mark(entry: Entry): void {',
      "  entry._tag = 'Retry';",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 3, 9), [
        {
          messageId: 'useName',
          output: lines(
            "type Entry = Record<'_tag' | 'name', string>;",
            'export function mark(entry: Entry): void {',
            "  entry.name = 'Retry';",
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-underscore-tag] an object literal property is reported, no suggestion',
    code: lines(
      'declare const id: string;',
      "export const first = { _tag: 'NotFound', id };",
      "export const quoted = { '_tag': 'NotFound', id };",
    ),
    errors: [
      suggest(reportAt('underscoreTag', 2, 24), []),
      suggest(reportAt('underscoreTag', 3, 25), []),
    ],
    output: null,
  },
  {
    name: '[no-underscore-tag] an interface member, a type literal member and a class property are reported, no suggestion',
    code: lines(
      'export interface NotFound {',
      "  readonly _tag: 'NotFound';",
      '}',
      "export type Gone = { readonly _tag: 'Gone' };",
      'export class Offline {',
      "  readonly _tag = 'Offline' as const;",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 2, 12), []),
      suggest(reportAt('underscoreTag', 4, 31), []),
      suggest(reportAt('underscoreTag', 6, 12), []),
    ],
    output: null,
  },
];

runRuleCases(
  'no-underscore-tag',
  noUnderscoreTagRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-underscore-tag options', () => {
  it('[no-underscore-tag] the option schema accepts a string list', () => {
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{}])).toBe(true);
    expect(
      acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [
        { ignoreTags: ['Stripe', 'Retry'] },
      ]),
    ).toBe(true);
  });
  it('[no-underscore-tag] the option schema rejects anything else', () => {
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{ ignoreTags: 'Some' }])).toBe(
      false,
    );
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{ ignoreTags: [1] }])).toBe(
      false,
    );
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{ unknown: true }])).toBe(
      false,
    );
  });
});
