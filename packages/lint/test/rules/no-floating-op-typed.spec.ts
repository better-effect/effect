import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const op = (line: number, column: number): ExpectedReport => reportAt('floatingOp', line, column);

function awaitUse(
  line: number,
  column: number,
  suggestions: readonly { readonly messageId: string; readonly output: string }[],
): ExpectedReport {
  return { ...reportWithSuggestions('floatingOp', suggestions), line, column };
}

const typedInvalid: InvalidCase[] = [
  {
    name: '[no-floating-op] typed: a dropped call of an op factory is reported with suggestion awaitUse',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function verify(id: string): Op<void, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      "  verify('a');",
      '});',
    ),
    errors: [
      awaitUse(5, 3, [
        {
          messageId: 'awaitUse',
          output: lines(
            "import { op } from '@better-effect/core';",
            "import type { Op } from '@better-effect/core';",
            'declare function verify(id: string): Op<void, never, {}>;',
            'export const main = op()(async ({ use }) => {',
            "  await use(verify('a'));",
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a dropped call whose type is an op behind NoInfer is reported with suggestion awaitUse',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function softened<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Error, R>>;',
      'export declare const load: Op<number, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      '  softened(load, 10);',
      '});',
    ),
    errors: [
      awaitUse(6, 3, [
        {
          messageId: 'awaitUse',
          output: lines(
            "import { op } from '@better-effect/core';",
            "import type { Op } from '@better-effect/core';",
            'declare function softened<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Error, R>>;',
            'export declare const load: Op<number, never, {}>;',
            'export const main = op()(async ({ use }) => {',
            '  await use(softened(load, 10));',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a dropped call whose type is an intersection with an op is reported, without suggestion outside an op body',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      'interface Marked { readonly marked: true }',
      'declare function mark<O>(target: O): O & Marked;',
      'declare function softenedMarked<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E, R> & Marked>;',
      'export declare const load: Op<number, never, {}>;',
      'export function main(): void {',
      '  mark(load);',
      '  softenedMarked(load, 10);',
      '}',
    ),
    errors: [op(7, 3), op(8, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a dropped call whose type has a type parameter constrained to an op is reported',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      'interface Marked { readonly marked: true }',
      'declare function mark<O>(target: O): O & Marked;',
      'export function main<O extends Op<unknown, unknown, never>>(target: O): void {',
      '  mark(target);',
      '}',
    ),
    errors: [op(5, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a file that reaches core only through a local module is judged the same',
    code: lines(
      "import { op, softened } from './op-wrappers';",
      'export const load = op()(async () => 1);',
      'export function main(): void {',
      '  softened(load, 10);',
      '}',
    ),
    errors: [op(4, 3)],
    output: null,
  },
];

const typedValid: ValidCase[] = [
  {
    name: '[no-floating-op] typed: valid [regression], a dropped function, any value or intersection without an op is not reported',
    code: lines(
      'interface Marked { readonly marked: true }',
      'declare function mark<O>(target: O): O & Marked;',
      'declare function counter(): (x: number) => number;',
      'declare function loose(): () => any;',
      'declare function identity(): <T>(x: T) => T;',
      'declare const anything: any;',
      'export function main(): void {',
      '  counter();',
      '  loose();',
      '  identity();',
      '  anything();',
      '  mark(1);',
      '}',
    ),
  },
  {
    name: '[no-floating-op] typed: valid [regression], a local type named Op behind an intersection or NoInfer is not reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'interface Op { readonly label: string }',
      'interface Marked { readonly marked: true }',
      'declare function branded(): Op & Marked;',
      'declare function wrapped(): NoInfer<Op & Marked>;',
      'export const keep = op()(async () => 1);',
      'export function main(): void {',
      '  branded();',
      '  wrapped();',
      '}',
    ),
  },
];

runRuleCases(
  'no-floating-op (typed)',
  noFloatingOpRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
