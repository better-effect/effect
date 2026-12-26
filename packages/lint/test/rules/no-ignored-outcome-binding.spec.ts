import { noIgnoredOutcomeRule } from '../../src/rules/no-ignored-outcome.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const HEAD: readonly string[] = [
  "import * as core from '@better-effect/core';",
  "import { asResult, op, run, settle } from '@better-effect/core';",
  'const sub = op()(async () => 1);',
  'type Call = (value: unknown) => Promise<void>;',
  'type Build = (name: string) => (body: (ctx: { use: Call }) => Promise<void>) => void;',
];

const code = (...rows: readonly string[]): string => [...HEAD, ...rows].join('\n');

const ignored = (row: number, column: number) =>
  reportAt('ignoredOutcome', HEAD.length + row, column);

const valid: readonly ValidCase[] = [
  {
    name: '[IO-01] a parameter named run that shadows the import is not claimed, dropped or stored',
    code: code(
      'export const later = async (run: Call) => {',
      '  await run(2);',
      '  const kept = await run(3);',
      '};',
    ),
  },
  {
    name: '[IO-02] a parameter named use that shadows the context use is not claimed',
    code: code(
      'op()(async ({ use }) => {',
      '  const later = async (use: Call) => {',
      '    await use(settle(sub));',
      '  };',
      '  return later;',
      '});',
    ),
  },
  {
    name: '[IO-03] a parameter named ctx that shadows the whole context is not claimed',
    code: code(
      'op()(async (ctx) => {',
      '  const later = async (ctx: { use: Call }) => {',
      '    await ctx.use(settle(sub));',
      '  };',
      '  return later;',
      '});',
    ),
  },
  {
    name: '[IO-04] a parameter named settle that shadows the import is not claimed',
    code: code(
      'op()(async ({ use }) => {',
      '  const later = async (settle: (value: number) => typeof sub) => {',
      '    await use(settle(1));',
      '  };',
      '  return later;',
      '});',
    ),
  },
  {
    name: '[IO-05] the callback of a parameter named op is no op body',
    code: code(
      'export function helper(op: Build) {',
      "  op('work')(async ({ use }) => {",
      '    await use(settle(sub));',
      '  });',
      '}',
    ),
  },
  {
    name: '[IO-06] [regression] a parameter named core that shadows the namespace is not claimed',
    code: code(
      'export const later = async (core: { run: Call }) => {',
      '  await core.run(1);',
      '};',
    ),
  },
  {
    name: '[IO-09] [regression] a dropped asResult is not claimed',
    code: code('op()(async ({ use }) => {', '  await asResult(use(sub));', '});'),
  },
];

const invalid: readonly InvalidCase[] = [
  {
    name: '[IO-07] [regression] names that resolve to core or to the op context are reported as before',
    code: code(
      'op()(async ({ use }) => {',
      '  const later = async () => {',
      '    await use(settle(sub));',
      '    const kept = await use(settle(sub));',
      '  };',
      '  return later;',
      '});',
      'op()(async (ctx) => {',
      '  await ctx.use(settle(sub));',
      '});',
      'export const main = async () => {',
      '  await run(sub, {});',
      '};',
    ),
    errors: [ignored(3, 5), ignored(4, 11), ignored(9, 3), ignored(12, 3)],
    output: null,
  },
  {
    name: '[IO-08] run and settle of a core namespace import are claimed',
    code: code(
      'op()(async ({ use }) => {',
      '  await use(core.settle(sub));',
      '});',
      'export const main = async () => {',
      '  await core.run(sub, {});',
      '};',
    ),
    errors: [ignored(2, 3), ignored(5, 3)],
    output: null,
  },
];

runRuleCases(
  'no-ignored-outcome',
  noIgnoredOutcomeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
