import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noInstanceofFailureRule } from '../../src/rules/no-instanceof-failure.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @⚑LB-03
  {
    name: '[no-instanceof-failure] valid, `Error`, a class of another module, a class that only extends `Error` and a member operand are not judged',
    code: lines(
      "import { Remote } from 'remote-library';",
      'declare const lib: { readonly Failure: new () => Error };',
      'class Plain extends Error {}',
      'export function check(e: unknown): number {',
      '  if (e instanceof Error) return 1;',
      '  if (e instanceof Remote) return 2;',
      '  if (e instanceof Plain) return 3;',
      '  if (e instanceof lib.Failure) return 4;',
      '  if (e instanceof Date) return 5;',
      '  return 0;',
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7 @DL-58
  {
    name: "[no-instanceof-failure] [H7] valid, H7 code that compares `e.name` or `e['name']` and never uses `instanceof` is silent",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'NotFound') return `missing ${e.id}`;",
      "  if (e['name'] !== 'Gone') return 'other';",
      '  return `gone ${e.id}`;',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @S-core-18
  {
    name: '[no-instanceof-failure] `e instanceof NotFound` on a typed parameter is rewritten to a tag comparison',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      '  if (e instanceof NotFound) {',
      '    return `missing ${e.id}`;',
      '  }',
      '  return `gone ${e.id}`;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 7, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'NotFound') {",
      '    return `missing ${e.id}`;',
      '  }',
      '  return `gone ${e.id}`;',
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
  {
    name: "[no-instanceof-failure] `!(e instanceof NotFound)` is rewritten to `e.name !== 'NotFound'`",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function isOther(e: NotFound | Gone): boolean {',
      '  return !(e instanceof NotFound);',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 12, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function isOther(e: NotFound | Gone): boolean {',
      "  return e.name !== 'NotFound';",
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @S-core-20
  {
    name: '[no-instanceof-failure] the tag differs from the class name, the fix uses the tag',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class Gone extends NamedError('NotFound')<{}> {}",
      "class Other extends NamedError('Other')<{}> {}",
      'export const isGone = (e: Gone | Other): boolean => e instanceof Gone;',
    ),
    errors: [reportAt('instanceofFailure', 4, 53, { name: 'Gone' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class Gone extends NamedError('NotFound')<{}> {}",
      "class Other extends NamedError('Other')<{}> {}",
      "export const isGone = (e: Gone | Other): boolean => e.name === 'NotFound';",
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
  {
    name: '[no-instanceof-failure] core `TimeoutLimitError` is a failure class with tag `TimeoutLimitError`',
    code: lines(
      "import { NamedError, TimeoutLimitError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export const isLate = (e: TimeoutLimitError | NotFound): boolean => e instanceof TimeoutLimitError;',
    ),
    errors: [reportAt('instanceofFailure', 3, 69, { name: 'TimeoutLimitError' })],
    output: lines(
      "import { NamedError, TimeoutLimitError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      "export const isLate = (e: TimeoutLimitError | NotFound): boolean => e.name === 'TimeoutLimitError';",
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] inside `catch (e)` the report stays without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export function guard(work: () => void): boolean {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    if (e instanceof NotFound) return true;',
      '  }',
      '  return false;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 7, 9)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] an operand with side effects is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'declare function getError(): NotFound | Error;',
      'export function check(): boolean {',
      '  return getError() instanceof NotFound;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] an operand annotated `unknown`, or without any annotation, is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export function known(value: unknown): boolean {',
      "  if (typeof value === 'object') {",
      '    return value instanceof NotFound;',
      '  }',
      '  return false;',
      '}',
      'declare function make(): NotFound | Error;',
      'export function inferred(): boolean {',
      '  const value = make();',
      '  return value instanceof NotFound;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 12), reportAt('instanceofFailure', 12, 10)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] a derived failure class is reported without fix, because the base tag would also match the subclass',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'class Specific extends NotFound {}',
      'export function check(e: NotFound): boolean {',
      '  return e instanceof Specific;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10, { name: 'Specific' })],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] a `NamedError` class whose tag is not a literal is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "declare const tag: 'Dynamic';",
      'class Dynamic extends NamedError(tag)<{}> {}',
      'export function check(e: Dynamic | Error): boolean {',
      '  return e instanceof Dynamic;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] option `failureClasses` names an imported class, which is reported without fix (its tag is unknown)',
    code: lines(
      "import { ApiDown, Remote } from 'remote-library';",
      'export function check(e: unknown): number {',
      '  if (e instanceof Remote) return 0;',
      '  return e instanceof ApiDown ? 1 : 2;',
      '}',
    ),
    options: [{ failureClasses: ['ApiDown'] }],
    errors: [reportAt('instanceofFailure', 4, 10, { name: 'ApiDown' })],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
  {
    name: '[no-instanceof-failure] same output in all hosts',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class A extends NamedError('A')<{}> {}",
      "class B extends NamedError('B')<{}> {}",
      'export function oneOfTwo(e: A | B): boolean {',
      '  return e instanceof A || e instanceof B;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10), reportAt('instanceofFailure', 5, 28)],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class A extends NamedError('A')<{}> {}",
      "class B extends NamedError('B')<{}> {}",
      'export function oneOfTwo(e: A | B): boolean {',
      "  return e.name === 'A' || e.name === 'B';",
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @H7 @DL-58 @PC-118 @DV-35
  {
    name: "[no-instanceof-failure] [H7] on H7 code that already reads `e.name`, `instanceof` is reported and the fix writes `e.name === 'NotFound'`",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'Gone') return `gone ${e.id}`;",
      "  return e instanceof NotFound ? `missing ${e.id}` : 'other';",
      '}',
    ),
    errors: [reportAt('instanceofFailure', 6, 10, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'Gone') return `gone ${e.id}`;",
      "  return e.name === 'NotFound' ? `missing ${e.id}` : 'other';",
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @H7 @DL-58 @⚑LB-03
  {
    name: '[no-instanceof-failure] [H7] a legacy file that still reads `_tag` is still reported, the fix writes `name` and leaves the `_tag` read alone',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e._tag === 'Gone') return `gone ${e.id}`;",
      "  if (!(e instanceof NotFound)) return 'other';",
      '  return `missing ${e.id}`;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 6, 9, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e._tag === 'Gone') return `gone ${e.id}`;",
      "  if (e.name !== 'NotFound') return 'other';",
      '  return `missing ${e.id}`;',
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7 @S-lint-04
  {
    name: '[no-instanceof-failure] [H7] exceptional, a computed key: a computed member on the right is not judged, a computed member on the left is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'const failures = { NotFound };',
      'export function check(e: NotFound, holder: { [key: string]: NotFound }, key: string): number {',
      "  if (e instanceof failures['NotFound']) return 1;",
      '  if (holder[key] instanceof NotFound) return 2;',
      '  return 0;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 6, 7, { name: 'NotFound' })],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7
  {
    name: '[no-instanceof-failure] [H7] exceptional, spread: a value from a spread array or a spread object literal is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export function count(errors: readonly NotFound[], e: NotFound): number {',
      '  const missing = [...errors].filter((x) => x instanceof NotFound).length;',
      '  return { ...e } instanceof NotFound ? missing + 1 : missing;',
      '}',
    ),
    errors: [
      reportAt('instanceofFailure', 4, 45, { name: 'NotFound' }),
      reportAt('instanceofFailure', 5, 10, { name: 'NotFound' }),
    ],
    output: null,
  },
];

runRuleCases(
  'no-instanceof-failure',
  noInstanceofFailureRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-instanceof-failure options', () => {
  it('[no-instanceof-failure] the option schema accepts a string list', () => {
    expect(acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [{}])).toBe(true);
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [
        { failureClasses: ['ApiDown', 'Remote'] },
      ]),
    ).toBe(true);
  });
  it('[no-instanceof-failure] the option schema rejects anything else', () => {
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [
        { failureClasses: 'ApiDown' },
      ]),
    ).toBe(false);
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [{ failureClasses: [1] }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [{ unknown: true }]),
    ).toBe(false);
  });
});
