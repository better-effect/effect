import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { lines, plain, rule } from '../support/no-throw-in-op.ts';

function unreachableReport(line: number, column: number, output: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name: 'Error' },
    line,
    column,
    suggestions: [{ messageId: 'callUnreachable', output }],
  };
}

const extraInvalid: InvalidCase[] = [
  {
    name: '[no-throw-in-op] an imported class that is not listed is reported without a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Gone } from './errors.ts';",
      'export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new Gone({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [plain(5, 5, 'Gone')],
    output: null,
  },
  {
    name: '[no-throw-in-op] throw new Error with text is reported and callUnreachable returns unreachable',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  throw new Error('cannot happen');",
      '});',
    ),
    errors: [
      unreachableReport(
        3,
        3,
        lines(
          "import { op, unreachable } from '@better-effect/core';",
          'export const check = op()(async () => {',
          "  return unreachable('cannot happen');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] callUnreachable adds unreachable to the core import',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  throw new Error('cannot happen');",
      '});',
    ),
    errors: [
      unreachableReport(
        3,
        3,
        lines(
          "import { op, unreachable } from '@better-effect/core';",
          'export const check = op()(async () => {',
          "  return unreachable('cannot happen');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] throw new Error with no text gives return unreachable()',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      '  throw new Error();',
      '});',
    ),
    errors: [
      unreachableReport(
        3,
        3,
        lines(
          "import { op, unreachable } from '@better-effect/core';",
          'export const check = op()(async () => {',
          '  return unreachable();',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] new Error with a second argument is reported without callUnreachable',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'declare const cause: unknown;',
      'export const check = op()(async () => {',
      "  throw new Error('x', { cause });",
      '});',
    ),
    errors: [plain(4, 3, 'Error')],
    output: null,
  },
  {
    name: '[no-throw-in-op] a thrown non-Tagged class is reported without a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'class Programmer extends Error {}',
      'export const check = op()(async () => {',
      "  throw new Programmer('bug');",
      '});',
    ),
    errors: [plain(4, 3, 'Programmer')],
    output: null,
  },
  {
    name: '[no-throw-in-op] a throw of a value that is not a new expression is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function makeError(): Error;',
      'export const check = op()(async () => {',
      '  throw makeError();',
      '});',
    ),
    errors: [plain(4, 3, 'value')],
    output: null,
  },
  {
    name: '[no-throw-in-op] throwing an identifier that is not the enclosing catch parameter is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function risky(): Promise<number>;',
      'declare const other: Error;',
      'export const main = op()(async () => {',
      '  try {',
      '    return await risky();',
      '  } catch (e) {',
      '    throw other;',
      '  }',
      '});',
    ),
    errors: [plain(8, 5, 'value')],
    output: null,
  },
];

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid: [], invalid: extraInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
