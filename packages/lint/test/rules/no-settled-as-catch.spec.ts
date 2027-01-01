import { describe, expect, it } from '@rstest/core';
import tseslint from 'typescript-eslint';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { eslintMessages } from '../support/options.ts';
import { noPromiseAllInOpRule } from '../../src/rules/no-promise-all-in-op.ts';
import { noSettledAsCatchRule } from '../../src/rules/no-settled-as-catch.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const inOp = (...rows: string[]): string =>
  lines(
    "import { op } from '@better-effect/core';",
    'export const load = op()(async ({ use }) => {',
    ...rows.map((row) => `  ${row}`),
    '});',
  );
const sync = (value: string): string =>
  `await Promise.allSettled([new Promise((resolve) => resolve(${value}))]);`;

const CLASSIFY = 'declare function classify(thrown: unknown): never;';
const DIRECT_IN_OP = inOp('await Promise.allSettled([use(read)]);');
const IN_AIRLOCK = lines(
  "import { airlock } from '@better-effect/core';",
  CLASSIFY,
  'export const load = airlock({ classify })(async () => Promise.allSettled([work()]));',
);
const AIRLOCK_IN_OP = lines(
  "import { airlock, op } from '@better-effect/core';",
  CLASSIFY,
  'export const load = op()(async ({ use }) => {',
  '  return use(airlock({ classify })(async () => Promise.allSettled([work()])));',
  '});',
);

const valid: ValidCase[] = [
  {
    name: '[NSC-01] a list of two items is accepted',
    code: 'await Promise.allSettled([first(), second()]);',
  },
  {
    name: '[NSC-02] a list that is not an array literal is accepted',
    code: lines(
      'await Promise.allSettled(tasks);',
      'await Promise.allSettled(jobs.map((job) => job()));',
    ),
  },
  {
    name: '[NSC-03] a spread, an empty list, a hole and a call with no argument are accepted',
    code: lines(
      'await Promise.allSettled([...tasks]);',
      'await Promise.allSettled([]);',
      'await Promise.allSettled([,]);',
      'await Promise.allSettled();',
    ),
  },
  {
    name: '[NSC-04] a local binding named Promise is not the global',
    code: lines(
      "import { Promise } from './own-promise.ts';",
      'await Promise.allSettled([work()]);',
    ),
  },
  {
    name: '[NSC-05] the core allSettled and another Promise static are accepted',
    code: lines(
      "import { allSettled } from '@better-effect/core';",
      'await allSettled([work]);',
      'await Promise.all([work()]);',
      'await Promise.race([work()]);',
    ),
  },
  {
    name: '[NSC-06] a direct call in an op body is left to no-promise-all-in-op',
    code: DIRECT_IN_OP,
  },
  {
    name: '[NSC-25] a text, a comment, a type and a method that is not called are accepted',
    code: lines(
      "const text = 'await Promise.allSettled([work()])';",
      '// await Promise.allSettled([work()]);',
      'type Settle = typeof Promise.allSettled;',
      'const kind = typeof Promise.allSettled;',
      'const settle = Promise.allSettled;',
      'const { allSettled } = Promise;',
    ),
  },
  {
    name: '[NSC-26] a parameter, a nested var, a const and an enum named Promise hide the global',
    code: lines(
      'export function first(Promise) {',
      '  return Promise.allSettled([work()]);',
      '}',
      'export function second() {',
      '  if (ready) {',
      '    var Promise = own;',
      '  }',
      '  return Promise.allSettled([work()]);',
      '}',
      'export function third() {',
      '  const Promise = own;',
      '  return Promise.allSettled([work()]);',
      '}',
      'export function fourth() {',
      '  enum Promise {',
      '    Own,',
      '  }',
      '  return Promise.allSettled([work()]);',
      '}',
    ),
  },
  {
    name: '[NSC-27] a namespace named Promise hides the global',
    code: lines(
      'namespace Promise {',
      '  export const allSettled = own;',
      '}',
      'await Promise.allSettled([work()]);',
    ),
  },
  {
    name: '[NSC-28] the code that each fix asks for is accepted',
    code: lines(
      "import { airlock, op, run, settle, settleSync } from '@better-effect/core';",
      CLASSIFY,
      'export const load = airlock({ classify })(async () => await request());',
      'export const main = op()(async ({ use }) => await use(settle(work)));',
      'await run(work);',
      'settleSync(() => JSON.parse(text));',
    ),
  },
  {
    name: '[NSC-36] [regression] a const that holds another value is accepted',
    code: lines('const Own = other;', 'await Own.allSettled([work()]);'),
  },
  {
    name: '[NSC-37] [regression] a let that is assigned again is accepted',
    code: lines('let Own = Promise;', 'Own = other;', 'await Own.allSettled([work()]);'),
  },
  {
    name: '[NSC-38] [regression] a const bound to a local Promise is accepted',
    code: lines(
      'export function read(Promise) {',
      '  const Own = Promise;',
      '  return Own.allSettled([work()]);',
      '}',
    ),
  },
  {
    name: '[NSC-39] [regression] a let, a var, a written const, a pattern, a call and a conditional are no stable name of Promise',
    code: lines(
      'let Loose = Promise;',
      'await Loose.allSettled([work()]);',
      'var Old = Promise;',
      'await Old.allSettled([work()]);',
      'const Written = Promise;',
      'Written = other;',
      'await Written.allSettled([work()]);',
      'const { Picked } = Promise;',
      'await Picked.allSettled([work()]);',
      'const [First] = Promise;',
      'await First.allSettled([work()]);',
      'const Wrapped = wrap(Promise);',
      'await Wrapped.allSettled([work()]);',
      'const Chosen = ready ? Promise : other;',
      'await Chosen.allSettled([work()]);',
    ),
  },
  {
    name: '[NSC-40] [regression] another method, an extracted method, a dynamic key and a list without one item are accepted through a const',
    code: lines(
      'const Own = Promise;',
      'await Own.all([work()]);',
      'const settle = Own.allSettled;',
      'await settle([work()]);',
      'await Own[key]([work()]);',
      'await Own.allSettled();',
      'await Own.allSettled([]);',
      'await Own.allSettled([...tasks]);',
      'await Own.allSettled([first(), second()]);',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[NSC-07] one item in an array literal is reported',
    code: 'const [settled] = await Promise.allSettled([work()]);',
    errors: [reportAt('settledAsCatch', 1, 25)],
  },
  {
    name: '[NSC-08] a type assertion, a computed key and globalThis do not hide the call',
    code: lines(
      'await Promise.allSettled([work()] as const);',
      "await Promise['allSettled']([work()]);",
      'await globalThis.Promise.allSettled([work()]);',
    ),
    errors: [
      reportAt('settledAsCatch', 1, 7),
      reportAt('settledAsCatch', 2, 7),
      reportAt('settledAsCatch', 3, 7),
    ],
  },
  {
    name: '[NSC-09] a known synchronous call that new Promise only resolves gets the settleSync fix',
    code: lines(
      "import { readFileSync } from 'node:fs';",
      sync('JSON.parse(text)'),
      'await Promise.allSettled([new Promise((resolve) => { resolve(JSON.stringify(value)); })]);',
      sync('readFileSync(path)'),
    ),
    errors: [
      reportAt('settledSyncCall', 2, 7),
      reportAt('settledSyncCall', 3, 7),
      reportAt('settledSyncCall', 4, 7),
    ],
  },
  {
    name: '[NSC-10] a promise that a callback resolves gets the airlock fix',
    code: 'await Promise.allSettled([new Promise((resolve) => { start(() => resolve(1)); })]);',
    errors: [reportAt('settledAsCatch', 1, 7)],
  },
  {
    name: '[NSC-11] a call in an airlock callback gets the classify fix',
    code: IN_AIRLOCK,
    errors: [reportAt('settledInAirlock', 3, 55)],
  },
  {
    name: '[NSC-13] a promise, an unknown return, an async executor and a reviver get the airlock fix',
    code: lines(
      sync('fetch(url)'),
      sync('work()'),
      'await Promise.allSettled([new Promise(async (resolve) => resolve(JSON.parse(text)))]);',
      sync('JSON.parse(text, revive)'),
      sync('JSON.parse(...parts)'),
    ),
    errors: [
      reportAt('settledAsCatch', 1, 7),
      reportAt('settledAsCatch', 2, 7),
      reportAt('settledAsCatch', 3, 7),
      reportAt('settledAsCatch', 4, 7),
      reportAt('settledAsCatch', 5, 7),
    ],
  },
  {
    name: '[NSC-14] a local binding named JSON is no proof of a synchronous call',
    code: lines("import { JSON } from './own-json.ts';", sync('JSON.parse(text)')),
    errors: [reportAt('settledAsCatch', 2, 7)],
  },
  {
    name: '[NSC-15] a run call gets the fix that awaits run itself',
    code: lines(
      "import { run } from '@better-effect/core';",
      'await Promise.allSettled([run(load)]);',
    ),
    errors: [reportAt('settledRun', 2, 7)],
  },
  {
    name: '[NSC-16] a computed and a qualified call around use get the settle fix',
    code: inOp(
      "await Promise['allSettled']([use(read)]);",
      'await globalThis.Promise.allSettled([use(read)]);',
    ),
    errors: [reportAt('settledUse', 3, 9), reportAt('settledUse', 4, 9)],
  },
  {
    name: '[NSC-17] a computed and a qualified call around another call in an op get the use fix',
    code: inOp(
      "await Promise['allSettled']([work()]);",
      'await globalThis.Promise.allSettled([work()]);',
    ),
    errors: [reportAt('settledCallInOp', 3, 9), reportAt('settledCallInOp', 4, 9)],
  },
  {
    name: '[NSC-22] a call in an airlock callback inside an op body gets the classify fix',
    code: AIRLOCK_IN_OP,
    errors: [reportAt('settledInAirlock', 4, 48)],
  },
  {
    name: '[NSC-23] in an airlock callback use and run keep their fix and a synchronous call gets the classify fix',
    code: lines(
      "import { airlock, op, run } from '@better-effect/core';",
      CLASSIFY,
      'export const load = op()(async ({ use }) => {',
      '  const calls = airlock({ classify })(async () => {',
      '    await Promise.allSettled([use(read)]);',
      '    await Promise.allSettled([run(read)]);',
      `    ${sync('JSON.parse(text)')}`,
      '  });',
      '  return calls;',
      '});',
    ),
    errors: [
      reportAt('settledUse', 5, 11),
      reportAt('settledRun', 6, 11),
      reportAt('settledInAirlock', 7, 11),
    ],
  },
  {
    name: '[NSC-30] parentheses, type wrappers, an optional chain, void and a comment do not hide the call',
    code: lines(
      'await (Promise.allSettled)([work()]);',
      'await Promise.allSettled!([work()]);',
      'await (Promise as PromiseConstructor).allSettled([work()]);',
      'await Promise?.allSettled?.([work()!] satisfies readonly unknown[]);',
      'void Promise/* settled */.allSettled([work()]);',
    ),
    errors: [
      reportAt('settledAsCatch', 1, 7),
      reportAt('settledAsCatch', 2, 7),
      reportAt('settledAsCatch', 3, 7),
      reportAt('settledAsCatch', 4, 7),
      reportAt('settledAsCatch', 5, 6),
    ],
  },
  {
    name: '[NSC-31] a call in another call and two calls in one statement are each reported',
    code: lines(
      'await Promise.allSettled([Promise.allSettled([work()])]);',
      'const both = [await Promise.allSettled([a()]), await Promise.allSettled([b()])];',
    ),
    errors: [
      reportAt('settledAsCatch', 1, 7),
      reportAt('settledAsCatch', 1, 27),
      reportAt('settledAsCatch', 2, 21),
      reportAt('settledAsCatch', 2, 54),
    ],
  },
  {
    name: '[NSC-32] a renamed import, a namespace import and a named airlock keep their fix',
    code: lines(
      "import * as core from '@better-effect/core';",
      "import { airlock as door, run as start } from '@better-effect/core';",
      CLASSIFY,
      'await Promise.allSettled([start(load)]);',
      'await Promise.allSettled([core.run(load)]);',
      'const guarded = door({ classify });',
      'export const first = guarded(async () => Promise.allSettled([work()]));',
      'export const second = core.airlock({ classify })(async () => Promise.allSettled([work()]));',
    ),
    errors: [
      reportAt('settledRun', 4, 7),
      reportAt('settledRun', 5, 7),
      reportAt('settledInAirlock', 7, 42),
      reportAt('settledInAirlock', 8, 62),
    ],
  },
  {
    name: '[NSC-33] a run of another module and a parameter named run or use get the default fix',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "import { run as other } from './own-run.ts';",
      'await Promise.allSettled([other(load)]);',
      'export const call = async (run) => Promise.allSettled([run(load)]);',
      'export const load = op()(async ({ use }) => {',
      "  return async (use) => Promise['allSettled']([use(read)]);",
      '});',
    ),
    errors: [
      reportAt('settledAsCatch', 3, 7),
      reportAt('settledAsCatch', 4, 36),
      reportAt('settledCallInOp', 6, 25),
    ],
  },
  {
    name: '[NSC-34] only a named import from a node module proves a synchronous call',
    code: lines(
      "import { promises, readFileSync as read } from 'node:fs';",
      "import * as fs from 'node:fs';",
      "import { readFileSync } from './own-fs.ts';",
      sync('read(path)'),
      sync('fs.readFileSync(path)'),
      sync('promises.readFile(path)'),
      sync('readFileSync(path)'),
      `export const open = async (read) => { ${sync('read(path)')} };`,
    ),
    errors: [
      reportAt('settledSyncCall', 4, 7),
      reportAt('settledAsCatch', 5, 7),
      reportAt('settledAsCatch', 6, 7),
      reportAt('settledAsCatch', 7, 7),
      reportAt('settledAsCatch', 8, 45),
    ],
  },
  {
    name: '[NSC-35] a call in a function inside an op body gets the use fix',
    code: inOp("const each = async () => Promise['allSettled']([work()]);"),
    errors: [reportAt('settledCallInOp', 3, 28)],
  },
  {
    name: '[NSC-29] a call through a const bound to the global Promise is reported',
    code: lines('const Own = Promise;', 'await Own.allSettled([work()]);'),
    errors: [reportAt('settledAsCatch', 2, 7)],
    output: null,
  },
  {
    name: '[NSC-41] a chain of const names with wrappers is followed to the call',
    code: lines(
      'const First = Promise as PromiseConstructor;',
      'const Own = (First)!;',
      "await (Own?.['allSettled']!)([work()]);",
    ),
    errors: [reportAt('settledAsCatch', 3, 7)],
    output: null,
  },
  {
    name: '[NSC-42] a const bound to a global holder or to its Promise is followed, also with a spread in JSON.parse',
    code: lines(
      'const Holder = globalThis;',
      'const Own = Holder.Promise;',
      'await Own.allSettled([work()]);',
      "await Holder['Promise'].allSettled([new Promise((resolve) => resolve(JSON.parse(...parts)))]);",
    ),
    errors: [reportAt('settledAsCatch', 3, 7), reportAt('settledAsCatch', 4, 7)],
    output: null,
  },
  {
    name: '[NSC-43] only the captured outer const is reported, not a name that hides it',
    code: lines(
      'const Own = Promise;',
      'export function first(Own) { return Own.allSettled([work()]); }',
      'export async function second() {',
      '  await Own.allSettled([work()]);',
      '}',
      'export function third() {',
      '  const Own = other;',
      '  return Own.allSettled([work()]);',
      '}',
    ),
    errors: [reportAt('settledAsCatch', 4, 9)],
    output: null,
  },
];

runRuleCases(
  'no-settled-as-catch',
  noSettledAsCatchRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

const reportsOfBothRules = (code: string): unknown[] =>
  eslintMessages(
    {
      'no-promise-all-in-op': noPromiseAllInOpRule,
      'no-settled-as-catch': noSettledAsCatchRule,
    },
    code,
    'sample.ts',
    { parser: tseslint.parser },
  ).map(({ ruleId, messageId, line, column }) => ({ ruleId, messageId, line, column }));

const report = (rule: string, messageId: string, line: number, column: number) => ({
  ruleId: `h/${rule}`,
  messageId,
  line,
  column,
});

describe('no-settled-as-catch with no-promise-all-in-op', () => {
  it('[NSC-12] a direct call in an op body gets one message, from no-promise-all-in-op', () => {
    expect(reportsOfBothRules(DIRECT_IN_OP)).toStrictEqual([
      report('no-promise-all-in-op', 'promiseCombinator', 3, 9),
    ]);
  });

  it('[NSC-18] a computed call in an op body gets one message, from no-settled-as-catch', () => {
    expect(reportsOfBothRules(inOp("await Promise['allSettled']([use(read)]);"))).toStrictEqual([
      report('no-settled-as-catch', 'settledUse', 3, 9),
    ]);
  });

  it('[NSC-19] a qualified call in an op body gets one message, from no-settled-as-catch', () => {
    expect(
      reportsOfBothRules(inOp('await globalThis.Promise.allSettled([use(read)]);')),
    ).toStrictEqual([report('no-settled-as-catch', 'settledUse', 3, 9)]);
  });

  it('[NSC-20] a call in an airlock callback gets one message, from no-settled-as-catch', () => {
    expect(reportsOfBothRules(IN_AIRLOCK)).toStrictEqual([
      report('no-settled-as-catch', 'settledInAirlock', 3, 55),
    ]);
  });

  it('[NSC-21] a direct call in a file with a type named Promise gets one message, from no-settled-as-catch', () => {
    expect(reportsOfBothRules(lines('interface Promise {}', DIRECT_IN_OP))).toStrictEqual([
      report('no-settled-as-catch', 'settledUse', 4, 9),
    ]);
  });

  it('[NSC-24] a call in an airlock callback inside an op body gets one message, from no-settled-as-catch', () => {
    expect(reportsOfBothRules(AIRLOCK_IN_OP)).toStrictEqual([
      report('no-settled-as-catch', 'settledInAirlock', 4, 48),
    ]);
  });

  it('[NSC-44] a call through a const name in an op body gets one message, from no-settled-as-catch', () => {
    const code = inOp('const Own = Promise;', 'await Own.allSettled([use(read)]);');

    expect(reportsOfBothRules(code)).toStrictEqual([
      report('no-settled-as-catch', 'settledUse', 4, 9),
    ]);
  });
});
