import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnderscoreTagRule } from '../../src/rules/no-underscore-tag.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const OUTCOME = "import type { Outcome } from '@better-effect/core';";
const FN = 'Outcome<string, { readonly name: string }>';
const FN_HEAD_CODE = `export function code(r: ${FN}): number {`;
const FN_HEAD_BOOL = `export function pick(r: ${FN}): boolean {`;
const FN_HEAD_BOOLS = `export function gone(r: ${FN}): boolean[] {`;
const unknownRows: readonly string[] = [
  "import type { Outcome } from '@better-effect/core';",
  "import { recover } from './local-recover.ts';",
  'declare const load: () => string;',
  "export const a = recover(load, { A: (e) => e._tag === 'A' });",
  `export function b(r: ${FN}): boolean {`,
  "  if (r.kind === 'ok') {",
  "    return r.error._tag === 'A';",
  '  }',
  '  return false;',
  '}',
  `export function c(r: ${FN}): string {`,
  "  return r.kind === 'failure' ? r.error._tag : '';",
  '}',
];
/** The unknown-provenance source with the `_tag` on the 1-based `line` renamed (what a suggestion produces). */
const renamedAt = (line: number): string =>
  lines(
    ...unknownRows.map((row, index) => (index === line - 1 ? row.replace('_tag', 'name') : row)),
  );
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, `name`, `kind` and other look-alike names are not judged',
    code: lines(
      'declare const e: { readonly name: string; readonly kind: string; readonly __tag: string; readonly _tags: string };',
      "export const parts = [e.name, e.kind, e.__tag, e._tags, e['name']];",
      "export const shape = { name: 'NotFound', kind: 'data' };",
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, known gaps are pinned: destructuring, an indexed access type and a non-literal value',
    code: lines(
      'declare const e: { readonly _tag: string };',
      'declare const tag: string;',
      'const { _tag } = e;',
      "export type TagOf = (typeof e)['_tag'];",
      'export const dynamic = { _tag: tag };',
      'export { _tag };',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, a file that imports Effect is migration territory and is skipped as a whole',
    code: lines(
      "import { Option } from 'effect';",
      "declare const e: { readonly _tag: 'NotFound' };",
      "export const label = Option.some(e._tag === 'NotFound' ? { _tag: 'Gone' } : e);",
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:none @DL-58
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @DV-35 @PC-118 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] option `ignoreTags` replaces the default list',
    code: lines(
      "import type { NamedError } from '@better-effect/core';",
      "declare const o: NamedError<'Some'>;",
      "export const stripe = { _tag: 'Stripe' };",
      "export const some = { _tag: 'Some' };",
      "export const same = o._tag === 'Some';",
    ),
    options: [{ ignoreTags: ['Stripe'] }],
    errors: [
      suggest(reportAt('underscoreTag', 4, 23), []),
      suggest(reportAt('underscoreTag', 5, 23), [
        {
          messageId: 'useName',
          output: lines(
            "import type { NamedError } from '@better-effect/core';",
            "declare const o: NamedError<'Some'>;",
            "export const stripe = { _tag: 'Stripe' };",
            "export const some = { _tag: 'Some' };",
            "export const same = o.name === 'Some';",
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] same output in all hosts',
    code: lines(
      "import type { NamedError } from '@better-effect/core';",
      "declare const failure: NamedError<'Timeout'>;",
      'export function isTimeout(): boolean {',
      "  return failure._tag === 'Timeout';",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 4, 18), [
        {
          messageId: 'useName',
          output: lines(
            "import type { NamedError } from '@better-effect/core';",
            "declare const failure: NamedError<'Timeout'>;",
            'export function isTimeout(): boolean {',
            "  return failure.name === 'Timeout';",
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:fix @DL-58 @DV-35 @SP-16 @CK-14
  {
    name: "[no-underscore-tag] `e._tag === 'NotFound'` inside a `recover` handler is autofixed to `e.name === 'NotFound'`",
    code: lines(
      "import { recover } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "declare const load: Op<string, { readonly name: 'NotFound' }, unknown>;",
      'export const safe = recover(load, {',
      "  NotFound: (e) => (e._tag === 'NotFound' ? 'missing' : 'other'),",
      '});',
    ),
    errors: [reportAt('underscoreTag', 5, 23)],
    output: lines(
      "import { recover } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "declare const load: Op<string, { readonly name: 'NotFound' }, unknown>;",
      'export const safe = recover(load, {',
      "  NotFound: (e) => (e.name === 'NotFound' ? 'missing' : 'other'),",
      '});',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:fix @DL-58 @SP-16
  {
    name: "[no-underscore-tag] `switch (r.error._tag)` in a `kind === 'failure'` branch is autofixed, the case labels are untouched",
    code: lines(
      OUTCOME,
      FN_HEAD_CODE,
      "  if (r.kind === 'failure') {",
      '    switch (r.error._tag) {',
      "      case 'A':",
      '        return 1;',
      '      default:',
      '        return 2;',
      '    }',
      '  }',
      '  return 0;',
      '}',
    ),
    errors: [reportAt('underscoreTag', 4, 21)],
    output: lines(
      OUTCOME,
      FN_HEAD_CODE,
      "  if (r.kind === 'failure') {",
      '    switch (r.error.name) {',
      "      case 'A':",
      '        return 1;',
      '      default:',
      '        return 2;',
      '    }',
      '  }',
      '  return 0;',
      '}',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:fix @DL-58 @SP-16
  {
    name: "[no-underscore-tag] a comparison on `r.error` guarded by `r.kind === 'failure'` is autofixed, also on the right of `&&` and in a conditional",
    code: lines(
      OUTCOME,
      FN_HEAD_BOOLS,
      "  const a = r.kind === 'failure' && r.error._tag === 'Gone';",
      "  const b = r.kind === 'failure' ? r.error._tag !== 'Gone' : false;",
      '  return [a, b];',
      '}',
    ),
    errors: [reportAt('underscoreTag', 3, 45), reportAt('underscoreTag', 4, 44)],
    output: lines(
      OUTCOME,
      FN_HEAD_BOOLS,
      "  const a = r.kind === 'failure' && r.error.name === 'Gone';",
      "  const b = r.kind === 'failure' ? r.error.name !== 'Gone' : false;",
      '  return [a, b];',
      '}',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:fix @DL-58 @SP-16
  {
    name: "[no-underscore-tag] `case 'failure'` of `switch (r.kind)` is a failure branch too",
    code: lines(
      OUTCOME,
      FN_HEAD_BOOL,
      '  switch (r.kind) {',
      "    case 'failure':",
      "      return r.error._tag === 'Gone';",
      '    default:',
      '      return false;',
      '  }',
      '}',
    ),
    errors: [reportAt('underscoreTag', 5, 22)],
    output: lines(
      OUTCOME,
      FN_HEAD_BOOL,
      '  switch (r.kind) {',
      "    case 'failure':",
      "      return r.error.name === 'Gone';",
      '    default:',
      '      return false;',
      '  }',
      '}',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:fix @DL-58 @DV-35
  {
    name: "[no-underscore-tag] a `readonly _tag = 'X'` member of a class that extends `Error` or `NamedError` becomes `readonly name = 'X'`",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'export class Offline extends Error {',
      "  readonly _tag = 'Offline' as const;",
      '}',
      "export class Gone extends NamedError('Gone')<{ readonly id: string }> {",
      "  readonly '_tag' = 'Gone';",
      '}',
    ),
    errors: [reportAt('underscoreTag', 3, 12), reportAt('underscoreTag', 6, 12)],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      'export class Offline extends Error {',
      "  readonly name = 'Offline' as const;",
      '}',
      "export class Gone extends NamedError('Gone')<{ readonly id: string }> {",
      "  readonly name = 'Gone';",
      '}',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:fix @DL-58
  {
    name: '[no-underscore-tag] exceptional, the bracket and optional forms are autofixed and a handler under an alias is recognised',
    code: lines(
      "import { recover as rescue } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "declare const load: Op<string, { readonly name: 'A' | 'B' }, unknown>;",
      "export const safe = rescue(load, { A: function (e) { return e?.['_tag'] === 'A' || e['_tag'] != 'B'; } });",
    ),
    errors: [reportAt('underscoreTag', 4, 65), reportAt('underscoreTag', 4, 86)],
    output: lines(
      "import { recover as rescue } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "declare const load: Op<string, { readonly name: 'A' | 'B' }, unknown>;",
      "export const safe = rescue(load, { A: function (e) { return e?.name === 'A' || e.name != 'B'; } });",
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:suggest @DL-58 @SP-16
  {
    name: '[no-underscore-tag] unknown provenance is reported with the suggestion only, never an autofix',
    code: lines(...unknownRows),
    errors: [
      suggest(reportAt('underscoreTag', 4, 46), [{ messageId: 'useName', output: renamedAt(4) }]),
      suggest(reportAt('underscoreTag', 7, 20), [{ messageId: 'useName', output: renamedAt(7) }]),
      suggest(reportAt('underscoreTag', 12, 41), [{ messageId: 'useName', output: renamedAt(12) }]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:58 @fix:none @DL-58
  {
    name: '[no-underscore-tag] a `_tag` member of a class with another base, or without one, gets no fix',
    code: lines(
      'export class Plain {',
      "  readonly _tag = 'Plain';",
      '}',
      'declare class Base {}',
      'export class Other extends Base {',
      "  readonly _tag = 'Other';",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 2, 12), []),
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
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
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
