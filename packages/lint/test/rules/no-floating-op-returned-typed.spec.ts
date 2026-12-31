import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const returned = (line: number, column: number): ExpectedReport =>
  reportAt('returnedOp', line, column);
const dropped = (line: number, column: number): ExpectedReport =>
  reportAt('floatingOp', line, column);

function returnedWithUse(line: number, column: number, output: string): ExpectedReport {
  return {
    ...reportWithSuggestions('returnedOp', [{ messageId: 'awaitUse', output }]),
    line,
    column,
  };
}

const HEAD = [
  "import { op } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  'export declare const load: Op<number, never, {}>;',
  'declare function save(id: string): Op<void, never, {}>;',
  'declare function softened<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Error, R>>;',
  'declare const ids: readonly string[];',
];

const withHead = (...rows: string[]): string => lines(...HEAD, ...rows);

const typedInvalid: InvalidCase[] = [
  {
    name: '[no-floating-op] returned, typed: an op value returned from an op body is reported with suggestion awaitUse',
    code: withHead('export const main = op()(async ({ use }) => {', '  return load;', '});'),
    errors: [
      returnedWithUse(
        8,
        10,
        withHead(
          'export const main = op()(async ({ use }) => {',
          '  return await use(load);',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] returned, typed: an op made by a combinator and returned is reported whatever made it',
    code: withHead(
      'export const main = op()(async ({ use }) => {',
      '  await use(load);',
      '  return softened(load, 10);',
      '});',
    ),
    errors: [
      returnedWithUse(
        9,
        10,
        withHead(
          'export const main = op()(async ({ use }) => {',
          '  await use(load);',
          '  return await use(softened(load, 10));',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] returned, typed: an op that is the expression body of an op body is reported',
    code: withHead('export const main = op()(async () => load);'),
    errors: [returned(7, 38)],
    output: null,
  },
  {
    name: '[no-floating-op] returned, typed: a branch of a conditional that returns an op is reported',
    code: withHead(
      'declare const ok: boolean;',
      'export const main = op()(async () => {',
      '  return ok ? load : 1;',
      '});',
    ),
    errors: [returned(9, 15)],
    output: null,
  },
  {
    name: '[no-floating-op] returned, typed: an op returned by a callback whose type returns void is reported',
    code: withHead(
      'export function main(): void {',
      '  ids.forEach((id) => save(id));',
      '  const onDone: () => void = () => load;',
      '  function later(callback: () => void): void { callback(); }',
      '  later(() => {',
      '    return softened(load, 10);',
      '  });',
      '}',
    ),
    errors: [dropped(8, 23), dropped(9, 36), dropped(12, 12)],
    output: null,
  },
];

const typedValid: ValidCase[] = [
  {
    name: '[no-floating-op] returned, typed: valid [regression], a run op, a plain value and a helper that returns an op are accepted',
    code: withHead(
      'export const main = op()(async ({ use }) => {',
      '  const make = () => load;',
      '  return (await use(make())) + (await use(load));',
      '});',
      'export const factory = () => load;',
    ),
  },
  {
    name: '[no-floating-op] returned, typed: valid [regression], a callback whose type does not return void may return an op',
    code: withHead(
      'declare function each<T>(callback: (id: string) => T): readonly T[];',
      'declare function anything(callback: (id: string) => unknown): void;',
      'export const all = ids.map((id) => save(id));',
      'export const built = each((id) => save(id));',
      'anything((id) => save(id));',
    ),
  },
  {
    name: '[no-floating-op] returned, typed: valid [regression], a value that is not an op is accepted in an op body and in a void callback',
    code: withHead(
      'interface Op { readonly label: string }',
      'declare const label: Op & { readonly marked: true };',
      'export const main = op()(async () => 1);',
      'export function run(): void {',
      '  ids.forEach((id) => id.length);',
      '  const ok: () => void = () => label;',
      '  ok();',
      '}',
    ),
  },
];

runRuleCases(
  'no-floating-op (returned op, typed)',
  noFloatingOpRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
