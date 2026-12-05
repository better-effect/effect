import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import {
  DEFAULT_ALLOW_TAGS,
  EFFECT_SHAPE_TAGS,
  noEffectDataShapeRule,
} from '../../src/rules/no-effect-data-shape.ts';

// The rule has no fix and no suggestion (`output: null`, no `suggestions` key). The feature shows plain sources
// without imports; a case that needs a line around its source (the `switch` returns, so it sits in a function)
// prepends `head` and appends `tail`; the positions below are the feature's positions shifted by the head length.
// The option scenario runs through the ESLint `Linter` (`support/options.ts`). Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

type Pos = readonly [line: number, column: number];

function valid1(name: string, body: readonly string[], head: readonly string[] = []): ValidCase {
  return {
    name: `[no-effect-data-shape] ${name}`,
    code: lines(...head, ...body),
  };
}

function invalid1(
  name: string,
  body: readonly string[],
  at: readonly Pos[],
  extra: {
    readonly head?: readonly string[];
    readonly tail?: readonly string[];
    readonly options?: unknown[];
  } = {},
): InvalidCase {
  const head = extra.head ?? [];
  return {
    name: `[no-effect-data-shape] ${name}`,
    code: lines(...head, ...body, ...(extra.tail ?? [])),
    ...(extra.options === undefined ? {} : { options: extra.options }),
    errors: at.map(([line, column]) => reportAt('effectDataShape', head.length + line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  valid1('a failure tag of the project is valid', [
    "const e = { _tag: 'NotFound' }",
    "if (err._tag === 'NotFound') retry()",
  ]),
  valid1('plain kind variants are valid', [
    "const a = { kind: 'some', value }",
    "const b = { kind: 'Left' }",
    "if (x.kind === 'Left') handle()",
  ]),
  valid1('a non-literal tag and a string outside the shape positions are valid', [
    'const a = { _tag: tag }',
    "const label = 'Some'",
    "const b = { name: 'Left', title: 'Failure' }",
    "log('Success')",
  ]),
  valid1(
    'Effect constructors are left to the import and migration rules',
    ['const a = Option.some(1)'],
    ["import { Option } from 'effect';"],
  ),
  valid1('shape text in a comment is valid', ["// { _tag: 'Some', value }", 'const x = 1']),
];

const invalid: InvalidCase[] = [
  invalid1('an Option literal', ["const found = { _tag: 'Some', value }"], [[1, 23]]),
  invalid1(
    'all six tag values are recognised in object literals',
    [
      "const a = { _tag: 'None' }",
      "const b = { _tag: 'Left', left: e }",
      "const c = { _tag: 'Right', right: v }",
      "const d = { _tag: 'Success', value: v }",
      "const e = { _tag: 'Failure', cause: c }",
    ],
    [
      [1, 19],
      [2, 19],
      [3, 19],
      [4, 19],
      [5, 19],
    ],
  ),
  invalid1(
    'a quoted key and a template literal value are the same shape',
    ["const a = { '_tag': `Some`, value }"],
    [[1, 21]],
  ),
  invalid1('a comparison of the tag', ["if (x._tag === 'Left') handle(x.left)"], [[1, 16]]),
  invalid1(
    'every comparison operator and either operand order',
    ["const a = x._tag !== 'Right'", "const b = 'Some' == x._tag", "const c = 'None' != x._tag"],
    [
      [1, 22],
      [2, 11],
      [3, 11],
    ],
  ),
  invalid1(
    'a switch on the tag reports each shape case',
    [
      'switch (exit._tag) {',
      "  case 'Success':",
      '    return exit.value',
      "  case 'Failure':",
      '    return fallback',
      "  case 'NotFound':",
      '    return other',
      '}',
    ],
    [
      [2, 8],
      [4, 8],
    ],
    { head: ['function f(exit: unknown) {'], tail: ['}'] },
  ),
  invalid1(
    'a declared type that keeps the shape alive',
    [
      "type Maybe = { _tag: 'Some'; value: number } | { _tag: 'None' }",
      "interface Done { _tag: 'Success' }",
    ],
    [
      [1, 22],
      [1, 56],
      [2, 24],
    ],
  ),
  invalid1(
    "allowTags exempts the project's own tag with the same name",
    [
      "class Failure extends NamedError('Failure')<{}> {}",
      "const a = { _tag: 'Failure' }",
      "const b = { _tag: 'Some' }",
    ],
    [[3, 19]],
    { options: [{ allowTags: ['Failure'] }] },
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    ["const a = { _tag: 'Some', value }"],
    [[1, 19]],
  ),
];

runRuleCases(
  'no-effect-data-shape',
  noEffectDataShapeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-effect-data-shape options', () => {
  it('[no-effect-data-shape] the exported constants are the documented ones', () => {
    expect(EFFECT_SHAPE_TAGS).toStrictEqual([
      'Some',
      'None',
      'Left',
      'Right',
      'Success',
      'Failure',
    ]);
    expect(DEFAULT_ALLOW_TAGS).toStrictEqual([]);
  });

  it('[no-effect-data-shape] a valid option value is accepted', () => {
    expect(
      acceptsOptions('no-effect-data-shape', noEffectDataShapeRule, [{ allowTags: ['Failure'] }]),
    ).toBe(true);
  });

  it('[no-effect-data-shape] an invalid option value is rejected by the schema', () => {
    expect(
      acceptsOptions('no-effect-data-shape', noEffectDataShapeRule, [{ allowTags: 'Failure' }]),
    ).toBe(false);
  });
});
