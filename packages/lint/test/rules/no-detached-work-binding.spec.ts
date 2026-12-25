import { noDetachedWorkRule } from '../../src/rules/no-detached-work.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const HEAD: readonly string[] = [
  "import * as core from '@better-effect/core';",
  "import { airlock, op, run } from '@better-effect/core';",
  'const task = op()(async () => 1);',
  'type Call = (value: number) => void;',
  'type Build = (name: string) => (body: (ctx: { use: Call }) => Promise<unknown>) => void;',
];

const code = (...rows: readonly string[]): string => [...HEAD, ...rows].join('\n');

const detached = (row: number, column: number) =>
  reportAt('detachedWork', HEAD.length + row, column);

const valid: readonly ValidCase[] = [
  {
    name: '[DW-01] a parameter named use that shadows the context use is not claimed',
    code: code(
      'op()(async ({ use }) => {',
      '  const later = (use: Call) => {',
      '    void use(1);',
      '    setTimeout(() => use(2), 0);',
      '  };',
      '  return later;',
      '});',
    ),
  },
  {
    name: '[DW-02] a parameter named ctx that shadows the whole context is not claimed',
    code: code(
      'op()(async (ctx) => {',
      '  const later = (ctx: { use: Call }) => {',
      '    void ctx.use(1);',
      '    setTimeout(() => ctx.use(2), 0);',
      '  };',
      '  return later;',
      '});',
    ),
  },
  {
    name: '[DW-03] [regression] parameters named run and core that shadow the imports are not claimed',
    code: code(
      'export const later = (run: Call, core: { run: Call }) => {',
      '  void run(1);',
      '  void core.run(2);',
      '  setTimeout(() => run(3), 0);',
      '};',
    ),
  },
  {
    name: '[DW-04] the callback of a parameter named op is no op body',
    code: code(
      'export function helper(op: Build) {',
      "  op('work')(async ({ use }) => {",
      '    void use(1);',
      '  });',
      '}',
    ),
  },
  {
    name: '[DW-05] a timer callback that calls parameters named op and airlock starts no op',
    code: code(
      'export function helper(op: Build, airlock: Build) {',
      '  setTimeout(() => {',
      "    op('work')(async () => 1);",
      "    airlock('read')(async () => 2);",
      '  }, 0);',
      '}',
    ),
  },
];

const invalid: readonly InvalidCase[] = [
  {
    name: '[DW-06] [regression] names that resolve to core or to the op context are reported as before',
    code: code(
      'op()(async ({ use }) => {',
      '  const later = () => {',
      '    void use(task);',
      '  };',
      '  setTimeout(() => use(task), 0);',
      '  return later;',
      '});',
      'op()(async (ctx) => {',
      '  void ctx.use(task);',
      '});',
      'void run(task, {});',
      'void core.run(task, {});',
      'setTimeout(() => {',
      '  op()(async () => 2);',
      '}, 0);',
    ),
    errors: [
      detached(3, 10),
      detached(5, 20),
      detached(9, 8),
      detached(11, 6),
      detached(12, 6),
      detached(14, 3),
    ],
    output: null,
  },
  {
    name: '[DW-07] an optional call of the context use in a timer callback is reported',
    code: code('op()(async (ctx) => {', '  setTimeout(() => ctx?.use(task), 0);', '});'),
    errors: [detached(2, 20)],
    output: null,
  },
];

runRuleCases(
  'no-detached-work',
  noDetachedWorkRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
