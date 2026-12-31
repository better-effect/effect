import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noForeignFailRule } from '../../src/rules/no-foreign-fail.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { op } from '@better-effect/core';",
  'declare const failure: unknown;',
);
const foreign = (line: number, column: number, outer: string, inner: string) =>
  reportAt('foreignFail', line, column, { outer, inner });

const valid: ValidCase[] = [
  {
    name: '[no-foreign-fail] a sub-op that calls its own fail, destructured, renamed or read from ctx, is not reported',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async ({ use, fail }) => {",
      "  await use(op('a')(async ({ fail }) => fail(failure)));",
      "  await use(op('b')(async ({ fail: stop }) => stop(failure)));",
      "  await use(op('c')(async (ctx) => ctx.fail(failure)));",
      '  return fail(failure);',
      '});',
    ),
  },
  {
    name: '[no-foreign-fail] a callback parameter that shadows the outer fail is not reported',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async ({ use, fail }) => {",
      "  await use(op('inner')(async () => [1].map((fail) => fail)));",
      '  return fail(failure);',
      '});',
    ),
  },
  {
    name: '[no-foreign-fail] a sub-op that reuses the context name ctx is not reported',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async (ctx) => {",
      "  await ctx.use(op('inner')(async (ctx) => ctx.fail(failure)));",
      '  return ctx.fail(failure);',
      '});',
    ),
  },
  {
    name: '[no-foreign-fail] a helper that receives fail as a parameter is not reported',
    code: lines(
      HEADER,
      'function helper(fail: (error: unknown) => unknown) {',
      '  return fail(failure);',
      '}',
      "export const outer = op('outer')(async ({ use, fail }) => {",
      "  await use(op('inner')(async ({ fail: own }) => helper(own)));",
      '  return helper(fail);',
      '});',
    ),
  },
  {
    name: '[no-foreign-fail] a plain callback that uses the fail of the op around it is not reported',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async ({ fail }) => {",
      '  return [1].map((n) => fail(n));',
      '});',
    ),
  },
  {
    name: '[no-foreign-fail] a fail that does not come from an op context is not reported',
    code: lines(
      HEADER,
      'declare function fail(message: string): void;',
      "export const outer = op('outer')(async ({ use }) => {",
      "  fail('x');",
      "  return await use(op('inner')(async () => fail('y')));",
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-foreign-fail] the destructured fail of the outer op inside an inline sub-op is reported',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async ({ use, fail }) => {",
      "  return await use(op('inner')(async () => {",
      '    return fail(failure);',
      '  }));',
      '});',
    ),
    errors: [foreign(5, 12, 'outer', 'inner')],
  },
  {
    name: '[no-foreign-fail] ctx.fail of the outer context inside an inline sub-op is reported',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async (ctx) => {",
      "  return await ctx.use(op('inner')(async () => {",
      '    return ctx.fail(failure);',
      '  }));',
      '});',
    ),
    errors: [foreign(5, 12, 'outer', 'inner')],
  },
  {
    name: '[no-foreign-fail] a plain callback inside the sub-op names the sub-op, not the callback',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async ({ use, fail }) => {",
      "  return await use(op('inner')(async ({ use: step }) => {",
      '    return [1].map((n) => fail(n));',
      '  }));',
      '});',
    ),
    errors: [foreign(5, 27, 'outer', 'inner')],
  },
  {
    name: '[no-foreign-fail] a sub-op two levels down names the top op and the leaf op',
    code: lines(
      HEADER,
      "export const top = op('top')(async ({ use, fail }) => {",
      "  return await use(op('mid')(async ({ use: next }) => {",
      "    return await next(op('leaf')(async () => fail(failure)));",
      '  }));',
      '});',
    ),
    errors: [foreign(5, 46, 'top', 'leaf')],
  },
  {
    name: '[no-foreign-fail] a sub-op without a name literal is named by the placeholder',
    code: lines(
      HEADER,
      "export const outer = op('outer')(async ({ use, fail }) => {",
      '  return await use(op()(async () => fail(failure)));',
      '});',
    ),
    errors: [foreign(4, 37, 'outer', 'an op without a name')],
  },
];

runRuleCases(
  'no-foreign-fail',
  noForeignFailRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
