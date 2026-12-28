import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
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
const renamedAt = (line: number): string =>
  lines(
    ...unknownRows.map((row, index) => (index === line - 1 ? row.replace('_tag', 'name') : row)),
  );
const shadowRows = (read: string, handler = '_tag', branch = '_tag'): readonly string[] => [
  "import { recover } from '@better-effect/core';",
  "import type { Op, Outcome } from '@better-effect/core';",
  'declare const load: Op<string, { readonly name: string }, unknown>;',
  'declare const other: { readonly _tag: string; readonly error: { readonly _tag: string } };',
  'export const safe = recover(load, {',
  '  A: (e) => {',
  '    {',
  '      const e = other;',
  `      if (e.${handler} === 'A') return 1;`,
  '    }',
  `    return e.${read} === 'B' ? 2 : 3;`,
  '  },',
  '});',
  FN_HEAD_BOOL,
  "  if (r.kind === 'failure') {",
  '    {',
  '      const r = other;',
  `      if (r.error.${branch} === 'A') return true;`,
  '    }',
  `    return r.error.${read} === 'B';`,
  '  }',
  '  return false;',
  '}',
];
const caseRows = (read: string): readonly string[] => [
  OUTCOME,
  'declare const other: { readonly error: { readonly _tag: string } };',
  FN_HEAD_BOOL,
  '  switch (r.kind) {',
  "    case 'failure':",
  '      const r = other;',
  `      return r.error.${read} === 'A';`,
  '    default:',
  '      return false;',
  '  }',
  '}',
];
const caseBlockRows = (read: string, shadowed = '_tag'): readonly string[] => [
  OUTCOME,
  'declare const other: { readonly error: { readonly _tag: string } };',
  FN_HEAD_BOOL,
  '  switch (r.kind) {',
  "    case 'failure':",
  '      {',
  '        const r = other;',
  `        if (r.error.${shadowed} === 'A') return true;`,
  '      }',
  `      return r.error.${read} === 'B';`,
  '    default:',
  '      return false;',
  '  }',
  '}',
];
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const invalid: InvalidCase[] = [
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
  {
    name: '[XSB-13] a shadowed name in a recover handler or a kind guard gets the suggestion only, the proven reads keep the autofix',
    code: lines(...shadowRows('_tag')),
    errors: [
      suggest(reportAt('underscoreTag', 9, 13), [
        { messageId: 'useName', output: lines(...shadowRows('_tag', 'name')) },
      ]),
      reportAt('underscoreTag', 11, 14),
      suggest(reportAt('underscoreTag', 18, 19), [
        { messageId: 'useName', output: lines(...shadowRows('_tag', '_tag', 'name')) },
      ]),
      reportAt('underscoreTag', 20, 20),
    ],
    output: lines(...shadowRows('name')),
    followUp: true,
  },
  {
    name: '[XSB-16] a const declared directly in a failure case gets the suggestion only',
    code: lines(...caseRows('_tag')),
    errors: [
      suggest(reportAt('underscoreTag', 7, 22), [
        { messageId: 'useName', output: lines(...caseRows('name')) },
      ]),
    ],
    output: null,
  },
  {
    name: '[XSB-18][regression] a block const in a failure case gets the suggestion only, the proven read keeps the autofix',
    code: lines(...caseBlockRows('_tag')),
    errors: [
      suggest(reportAt('underscoreTag', 8, 21), [
        { messageId: 'useName', output: lines(...caseBlockRows('_tag', 'name')) },
      ]),
      reportAt('underscoreTag', 10, 22),
    ],
    output: lines(...caseBlockRows('name')),
    followUp: true,
  },
];

runRuleCases(
  'no-underscore-tag',
  noUnderscoreTagRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
