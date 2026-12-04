import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noFloatingSpawnRule } from '../../src/rules/no-floating-spawn.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] valid: `s.spawn` directly in the body, in a loop, and in a synchronous callback',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'const jobs = [task, task];',
      'export const main = op()(async ({ use }) => {',
      '  return use(',
      '    scope(async (s) => {',
      '      s.spawn(task);',
      '      for (const job of jobs) {',
      '        s.spawn(job);',
      '      }',
      '      jobs.forEach((job) => s.spawn(job));',
      '      const t = s.spawn(task);',
      '      return (await t.done).kind;',
      "    }, { onExit: 'abort' }),",
      '  );',
      '});',
    ),
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] valid: a helper call that receives the handle, a local alias, and member reads',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      "import type { Scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'declare function startAll(s: Scope<never, {}>): void;',
      'export const main = scope(async (s) => {',
      '  startAll(s);',
      '  const alias = s;',
      '  alias.spawn(task);',
      "  s.signal.addEventListener('abort', () => console.log(s.size));",
      '  return s.size;',
      "}, { onExit: 'abort' });",
    ),
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] valid: a `scope` of another library and a body with no parameter',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      "import { scope as otherScope } from 'some-lib';",
      'const task = op()(async () => 1);',
      'export const a = otherScope(async (s) => {',
      '  setTimeout(() => s.spawn(task), 10);',
      '  return s;',
      '});',
      'export const b = scope(async () => {',
      '  setTimeout(() => task, 10);',
      '  return 1;',
      "}, { onExit: 'abort' });",
    ),
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: "[no-floating-spawn] exceptional: a return inside a nested function is not the body's return",
    code: lines(
      "import { scope } from '@better-effect/core';",
      'export const main = scope(async (s) => {',
      '  const pick = (other: unknown) => {',
      '    return other;',
      '  };',
      '  return pick(s.size);',
      "}, { onExit: 'abort' });",
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] `return s` hands the handle to the caller',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'export const leak = scope(async (s) => {',
      '  s.spawn(task);',
      '  return s;',
      "}, { onExit: 'abort' });",
    ),
    errors: [suggest(reportAt('escapingScope', 5, 10), [])],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] an arrow body that is the handle itself and a handle inside a returned literal',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "export const a = scope(async (s) => s, { onExit: 'abort' });",
      "export const b = scope(async (s) => ({ handle: s }), { onExit: 'abort' });",
      "export const c = scope(async (s) => [s], { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 2, 37), []),
      suggest(reportAt('escapingScope', 3, 48), []),
      suggest(reportAt('escapingScope', 4, 38), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] storing the handle in an outer variable or on an object member',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'let outer: unknown;',
      'const holder: { scope?: unknown } = {};',
      'export const main = scope(async (s) => {',
      '  outer = s;',
      '  holder.scope = s;',
      '  s.spawn(task);',
      '  return outer === holder.scope;',
      "}, { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 6, 11), []),
      suggest(reportAt('escapingScope', 7, 18), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] `s.spawn` inside a timer callback and a promise callback is reported on the spawn call',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'declare const p: Promise<void>;',
      'export const main = scope(async (s) => {',
      '  s.spawn(task);',
      '  setTimeout(() => s.spawn(task), 10);',
      '  void p.then(() => s.spawn(task));',
      "}, { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 6, 20), []),
      suggest(reportAt('escapingScope', 7, 21), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] every callback kind of the closed list counts',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'declare const p: Promise<void>;',
      'declare const target: EventTarget;',
      'export const main = scope(async (s) => {',
      '  setInterval(() => { s.spawn(task); }, 10);',
      '  setImmediate(() => { s.spawn(task); });',
      '  queueMicrotask(() => { s.spawn(task); });',
      '  void p.catch(() => { s.spawn(task); });',
      '  void p.finally(() => { s.spawn(task); });',
      "  target.addEventListener('abort', () => { s.spawn(task); });",
      "}, { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 6, 23), []),
      suggest(reportAt('escapingScope', 7, 24), []),
      suggest(reportAt('escapingScope', 8, 26), []),
      suggest(reportAt('escapingScope', 9, 24), []),
      suggest(reportAt('escapingScope', 10, 26), []),
      suggest(reportAt('escapingScope', 11, 44), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] exceptional: a destructured `spawn` is judged the same way',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'export const main = scope(async ({ spawn }) => {',
      '  spawn(task);',
      '  setTimeout(() => spawn(task), 10);',
      "}, { onExit: 'abort' });",
    ),
    errors: [suggest(reportAt('escapingScope', 5, 20), [])],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] same output in all hosts',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const job = op()(async () => 2);',
      'export const main = scope(async (s) => {',
      '  s.spawn(job);',
      '  setTimeout(() => s.spawn(job), 5);',
      "}, { onExit: 'join' });",
    ),
    errors: [suggest(reportAt('escapingScope', 5, 20), [])],
    output: null,
  },
];

runRuleCases(
  'no-floating-spawn',
  noFloatingSpawnRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
