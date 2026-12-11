import { reportAt } from '../support/cases.ts';
import { runRuleCases } from '../harness.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

const source = (statement: string, awaited: boolean): string =>
  [
    "import { op, settle } from '@better-effect/core';",
    'declare const ready: boolean;',
    'export const sub = op()(async () => 1);',
    'export const main = op()(async (ctx) => {',
    `  ${statement}`,
    awaited ? '  ready && await ctx.use(settle(sub));' : '  ready && settle(sub);',
    '});',
  ].join('\n');

const OPTIONAL_DELETE = source('delete ctx?.use;', false);
const WRAPPED_OPTIONAL_DELETE = source('delete (ctx as { use?: typeof ctx.use })?.use;', false);
const COMPUTED_OPTIONAL_DELETE = source("delete ctx?.['use'];", false);
const OPTIONAL_READ = source('void ctx?.use;', false);
const OPTIONAL_READ_FIXED = source('void ctx?.use;', true);
const NESTED_DELETE = source('delete ctx?.use.name;', false);
const NESTED_DELETE_FIXED = source('delete ctx?.use.name;', true);

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  {
    valid: [],
    invalid: [
      {
        name: '[no-floating-op] [regression] optional member delete',
        code: OPTIONAL_DELETE,
        errors: [reportAt('floatingCall', 6, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] [regression] type-wrapped optional member delete',
        code: WRAPPED_OPTIONAL_DELETE,
        errors: [reportAt('floatingCall', 6, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] [regression] computed optional member delete',
        code: COMPUTED_OPTIONAL_DELETE,
        errors: [reportAt('floatingCall', 6, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] [regression] optional member read',
        code: OPTIONAL_READ,
        errors: [reportAt('floatingCall', 6, 12)],
        output: OPTIONAL_READ_FIXED,
      },
      {
        name: '[no-floating-op] [regression] nested member delete',
        code: NESTED_DELETE,
        errors: [reportAt('floatingCall', 6, 12)],
        output: NESTED_DELETE_FIXED,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
