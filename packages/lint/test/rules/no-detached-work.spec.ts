import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noDetachedWorkRule } from '../../src/rules/no-detached-work.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] valid: owned work and timers that start no op',
    code: lines(
      "import { op, run, scope } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'const task = op()(async () => 2);',
      "setTimeout(() => console.log('tick'), 0);",
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '  const outcome = run(job, {});',
      '  await outcome;',
      '}',
      'export const owned = scope(async (s) => {',
      '  s.spawn(task);',
      "}, { onExit: 'join' });",
      'export const nested = op()(async ({ use }) => {',
      '  const value = await use(task);',
      '  return value;',
      '});',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] valid: a dropped `run(...)` statement belongs to `no-floating-op`, not to this rule',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  run(job, {});',
      '}',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] valid: a `run` or `use` of another library, and a timer callback passed by reference',
    code: lines(
      "import { use } from 'react';",
      "import { run } from 'some-runner';",
      "import { op } from '@better-effect/core';",
      'declare function go(): void;',
      'declare const resource: Promise<number>;',
      'export function view(): number {',
      '  void use(resource);',
      '  void run(() => 1);',
      '  setTimeout(() => run(() => 2), 0);',
      '  setTimeout(go, 0);',
      '  return 1;',
      '}',
      'export const main = op()(async () => 1);',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: "[no-detached-work] exceptional: `void use(...)` outside an op body is not the op context's `use`",
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function use(x: unknown): Promise<void>;',
      'const task = op()(async () => 1);',
      'export async function plain(): Promise<void> {',
      '  void use(task);',
      '  queueMicrotask(() => { void use(task); });',
      '}',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] exceptional: `void run(...).then(...)` is a documented blind spot',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export function start(): void {',
      '  void run(job, {}).then(() => undefined);',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] `void run(...)` at module level and inside a function is reported',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      '',
      'void run(job, {});',
      'export function start(): void {',
      '  void run(job, {});',
      '}',
    ),
    errors: [
      suggest(reportAt('detachedWork', 4, 6), []),
      suggest(reportAt('detachedWork', 6, 8), []),
    ],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] a timer callback that calls `run` is reported on the `run` call',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'setTimeout(() => run(job, {}), 0);',
    ),
    errors: [suggest(reportAt('detachedWork', 3, 18), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] `queueMicrotask(() => { void use(task) })` inside an op body gives one report',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(task);',
      '  queueMicrotask(() => { void use(task); });',
      '});',
    ),
    errors: [suggest(reportAt('detachedWork', 5, 31), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] `setInterval` and `setImmediate` callbacks, through `ctx.use` and an aliased `run`',
    code: lines(
      "import { op, run as go } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'const task = op()(async () => 2);',
      'export const main = op()(async (ctx) => {',
      '  setInterval(() => { go(job, {}); }, 1000);',
      '  await ctx.use(task);',
      '  setImmediate(() => ctx.use(task));',
      '});',
    ),
    errors: [
      suggest(reportAt('detachedWork', 5, 23), []),
      suggest(reportAt('detachedWork', 7, 22), []),
    ],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] an op built inside a timer callback is reported on the build call',
    code: lines(
      "import { op } from '@better-effect/core';",
      'setTimeout(() => { op()(async () => 1); }, 0);',
    ),
    errors: [suggest(reportAt('detachedWork', 2, 20), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] an op build that is an argument of a reported `run` is not reported twice',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'setTimeout(() => run(op()(async () => 1), {}), 0);',
    ),
    errors: [suggest(reportAt('detachedWork', 2, 18), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] same output in all hosts',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "const report = op()(async () => 'done');",
      'void run(report, { ok: true });',
    ),
    errors: [suggest(reportAt('detachedWork', 3, 6), [])],
    output: null,
  },
];

runRuleCases(
  'no-detached-work',
  noDetachedWorkRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
