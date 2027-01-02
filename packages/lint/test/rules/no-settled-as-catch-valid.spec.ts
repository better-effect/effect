import { runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
import { CLASSIFY, DIRECT_IN_OP, lines } from '../support/settled-as-catch.ts';
import { noSettledAsCatchRule } from '../../src/rules/no-settled-as-catch.ts';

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

runRuleCases(
  'no-settled-as-catch',
  noSettledAsCatchRule,
  { valid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
