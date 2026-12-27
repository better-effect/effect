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

const valid: ValidCase[] = [
  {
    name: '[no-floating-op] returned: valid [regression], an op body that runs the sub-op or returns a plain value is accepted',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const first = op()(async ({ use }) => {',
      '  return use(sub);',
      '});',
      'export const second = op()(async ({ use }) => {',
      '  return await use(sub);',
      '});',
      'export const third = op()(async () => 3);',
    ),
  },
  {
    name: '[no-floating-op] returned: valid [regression], a helper function inside an op body may return an op',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const main = op()(async ({ use }) => {',
      '  const make = () => op()(async () => 1);',
      '  const later = function later() {',
      '    return op()(async () => 2);',
      '  };',
      '  return (await use(make())) + (await use(later()));',
      '});',
    ),
  },
  {
    name: '[no-floating-op] returned: valid [regression], an op returned from a function that is not an op body is accepted',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const factory = () => op()(async () => 1);',
      'export function other() {',
      '  return op()(async () => 2);',
      '}',
    ),
  },
  {
    name: '[no-floating-op] returned: valid [regression], a callback whose result is used is accepted',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare const ids: readonly string[];',
      'export const all = ids.map((id) => op()(async () => id));',
      'export const some = ids.filter((id) => id !== "a").map(() => op()(async () => 1));',
    ),
  },
  {
    name: '[no-floating-op] returned: valid [regression], an op that is only named, not built in place, is not judged without types',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'declare const ids: readonly string[];',
      'export const main = op()(async () => sub);',
      'export function run(): void {',
      '  ids.forEach(() => sub);',
      '}',
    ),
  },
  {
    name: '[no-floating-op] returned: valid [regression], an op from another package is not judged',
    code: lines(
      "import { op } from './local-op';",
      'declare const ids: readonly string[];',
      'export function main(): void {',
      '  ids.forEach(() => op()(async () => 1));',
      '}',
      'export const body = (inner: unknown) => op()(async () => op()(async () => inner));',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-floating-op] returned: an op built in place and returned from an op body is reported with suggestion awaitUse',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const main = op()(async ({ use }) => {',
      '  return op()(async () => 1);',
      '});',
    ),
    errors: [
      returnedWithUse(
        3,
        10,
        lines(
          "import { op } from '@better-effect/core';",
          'export const main = op()(async ({ use }) => {',
          '  return await use(op()(async () => 1));',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] returned: an op that is the expression body of an op body is reported, without suggestion when use is not bound',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const main = op()(async () => op()(async () => 1));',
    ),
    errors: [returned(2, 38)],
    output: null,
  },
  {
    name: '[no-floating-op] returned: each branch of a conditional that returns an op is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare const ok: boolean;',
      'export const main = op()(async () => {',
      '  return ok ? op()(async () => 1) : op()(async () => 2);',
      '});',
    ),
    errors: [returned(4, 15), returned(4, 37)],
    output: null,
  },
  {
    name: '[no-floating-op] returned: an op built in place by a forEach callback is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare const ids: readonly string[];',
      'export function main(): void {',
      '  ids.forEach((id) => op()(async () => id));',
      '  ids.forEach(function (id) {',
      '    return op()(async () => id);',
      '  });',
      '}',
    ),
    errors: [dropped(4, 23), dropped(6, 12)],
    output: null,
  },
];

runRuleCases(
  'no-floating-op (returned op)',
  noFloatingOpRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
