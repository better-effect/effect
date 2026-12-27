import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnboundedRetryRule } from '../../src/rules/no-unbounded-retry.ts';
import { noUnfilteredRetryRule } from '../../src/rules/no-unfiltered-retry.ts';

const NAME = 'no-unbounded-retry';
const LOAD = 'declare const load: unknown;';
const RETRY = "import { retry } from '@better-effect/schedule';";
const HEAD: readonly string[] = [RETRY, LOAD];
const ENDLESS = 'times: Infinity';
const COUNT_KEY = 'times:';
const UNFILTERED = 'retry(load, { times: Infinity });';

function quiet(name: string, body: readonly string[], head = HEAD): ValidCase {
  return { name, code: [...head, ...body].join('\n') };
}

function reported(
  name: string,
  body: readonly string[],
  covering = ENDLESS,
  head = HEAD,
): InvalidCase {
  const errors = body.flatMap((row, index) => {
    const start = row.indexOf(covering);
    if (start === -1) return [];
    return [{ messageId: 'unboundedRetry', line: head.length + index + 1, column: start + 1 }];
  });
  if (errors.length === 0) panic(new Error(`no row holds ${covering}`));
  return { name, code: [...head, ...body].join('\n'), errors, output: null };
}

const valid: readonly ValidCase[] = [
  quiet('[NUR-01] a finite, held or missing count is quiet', [
    'declare const times: number;',
    'retry(load, { times: 5 });',
    'retry(load, { times: Number.MAX_SAFE_INTEGER });',
    'retry(load, { times });',
    'retry(load, { delay: 10 });',
    'retry(load);',
  ]),
  quiet('[NUR-02] a deprecated function, constant, class and method are quiet', [
    '/** @deprecated */',
    'function first() { return retry(load, { times: Infinity }); }',
    '/** @deprecated */',
    'export const second = retry(load, { times: Infinity });',
    '/** @deprecated */',
    'class Third { run() { return retry(load, { times: Infinity }); } }',
    'class Fourth {',
    '  /** @deprecated */',
    '  run() { return retry(load, { times: Infinity }); }',
    '}',
  ]),
  quiet('[NUR-61] a tag with migration guidance is quiet', [
    '/** @deprecated Use the bounded loader instead. */',
    'function first() { return retry(load, { times: Infinity }); }',
  ]),
  quiet('[NUR-62] a tag on its own line below a summary is quiet', [
    '/**',
    ' * Loads until it succeeds.',
    ' *',
    ' * @deprecated',
    ' */',
    'export const second = retry(load, { times: Infinity });',
  ]),
  quiet('[NUR-03] a deprecated object member is quiet', [
    'const api = {',
    '  /** @deprecated */',
    '  load: retry(load, { times: Infinity }),',
    '};',
  ]),
  quiet('[NUR-04] a declaration inside a deprecated one is quiet', [
    '/** @deprecated */',
    'function outer() {',
    '  const inner = () => retry(load, { times: Infinity });',
    '  return inner;',
    '}',
  ]),
  quiet('[NUR-05] a parameter named Infinity is quiet', [
    'const run = (Infinity: number) => retry(load, { times: Infinity });',
  ]),
  quiet('[NUR-06] a held object, a computed key and a held count are not read', [
    'declare const options: object;',
    'declare const key: string;',
    'const ENDLESS = Infinity;',
    'retry(load, options);',
    'retry(load, { [key]: Infinity });',
    'retry(load, { times: ENDLESS });',
  ]),
  quiet(
    '[NUR-07] the retry of another library is quiet',
    ['retry(load, { times: Infinity });'],
    ["import { retry } from 'some-lib';", LOAD],
  ),
  quiet(
    '[NUR-08] repeat is quiet',
    ['repeat(load, { times: Infinity });'],
    ["import { repeat } from '@better-effect/schedule';", LOAD],
  ),
  quiet('[NUR-21] a local retry or Number hides the known one', [
    'const local = (retry: Function) => retry(load, { times: Infinity });',
    'const held = (Number: { POSITIVE_INFINITY: 3 }) =>',
    '  retry(load, { times: Number.POSITIVE_INFINITY });',
  ]),
  quiet('[NUR-23] a type wrapper around the count is not read', [
    'retry(load, { times: Infinity as number });',
    'retry(load, { times: Infinity! });',
    'retry(load, { times: Infinity satisfies number });',
  ]),
  quiet('[NUR-24] a bracketed or renamed retry is not followed', [
    "import * as schedule from '@better-effect/schedule';",
    'const again = retry;',
    "schedule['retry'](load, { times: Infinity });",
    'again(load, { times: Infinity });',
  ]),
  quiet('[NUR-25] the words in a string or a comment are quiet', [
    "const text = 'retry(load, { times: Infinity })';",
    '// retry(load, { times: Infinity })',
  ]),
  quiet('[NUR-26] an empty, a negative or a wrong count is quiet', [
    'retry(load, {});',
    'retry(load, { times: undefined });',
    'retry(load, { times: -Infinity });',
    "retry(load, { times: 'Infinity' });",
  ]),
  quiet('[NUR-27] a deprecated namespace is quiet', [
    '/** @deprecated */',
    'namespace Old { export const a = retry(load, { times: Infinity }); }',
    '/** @deprecated */',
    'export namespace Older { export const b = retry(load, { times: Infinity }); }',
  ]),
  quiet('[NUR-28] a deprecated accessor field, class field, getter and constructor are quiet', [
    'class Old {',
    '  /** @deprecated */',
    '  accessor a = retry(load, { times: Infinity });',
    '  /** @deprecated */',
    '  static b = retry(load, { times: Infinity });',
    '  /** @deprecated */',
    '  get c() { return retry(load, { times: Infinity }); }',
    '  /** @deprecated */',
    '  constructor() { retry(load, { times: Infinity }); }',
    '}',
  ]),
  quiet('[NUR-29] a deprecated second name of one const is quiet', [
    'const first = 1,',
    '  /** @deprecated */',
    '  second = retry(load, { times: Infinity });',
  ]),
  quiet('[NUR-30] a deprecated enum and enum member are quiet', [
    '/** @deprecated */',
    'enum Old { A = Number(retry(load, { times: Infinity })) }',
    'enum Mixed {',
    '  /** @deprecated */',
    '  B = Number(retry(load, { times: Infinity })),',
    '}',
  ]),
  quiet('[NUR-31] a deprecated parameter is quiet', [
    'function run(/** @deprecated */ a = retry(load, { times: Infinity })) { return a; }',
    'class Held {',
    '  constructor(/** @deprecated */ readonly b = retry(load, { times: Infinity })) {}',
    '}',
  ]),
  quiet('[NUR-32] a deprecated default export is quiet', [
    '/** @deprecated */',
    'export default retry(load, { times: Infinity });',
  ]),
  quiet('[NUR-33] a deprecated export assignment is quiet', [
    '/** @deprecated */',
    'export = retry(load, { times: Infinity });',
  ]),
  quiet('[NUR-34] a deprecated class with a decorator is quiet', [
    'declare const mark: ClassDecorator;',
    '/** @deprecated */',
    '@mark',
    'class Old { run() { return retry(load, { times: Infinity }); } }',
  ]),
  quiet('[NUR-35] wrapped options and other spellings of the count are not read', [
    'retry(load, { times: Infinity } as const);',
    'retry(load, { times: Infinity } satisfies object);',
    "retry(load, { times: Number['POSITIVE_INFINITY'] });",
    'retry(load, { times: globalThis.Infinity });',
  ]),
  quiet('[NUR-44] a signed count on a local Infinity is quiet', [
    'const plus = (Infinity: 5) => retry(load, { times: +Infinity });',
    'const twice = (Infinity: 5) => retry(load, { times: -(-Infinity) });',
  ]),
  quiet('[NUR-45] a signed count on a local Number is quiet', [
    'function run(Number: { POSITIVE_INFINITY: 5; NEGATIVE_INFINITY: -5 }) {',
    '  retry(load, { times: +Number.POSITIVE_INFINITY });',
    '  retry(load, { times: -Number.NEGATIVE_INFINITY });',
    '}',
  ]),
  quiet('[NUR-46] a const, a nested var, an enum and a namespace hide the global', [
    'const held = () => {',
    '  const Infinity = 5;',
    '  return retry(load, { times: Infinity });',
    '};',
    'function nested() {',
    '  { var Infinity = 5; }',
    '  return retry(load, { times: Infinity });',
    '}',
    'function counted() {',
    '  enum Infinity { A }',
    '  return retry(load, { times: Infinity });',
    '}',
    'namespace Number { export const POSITIVE_INFINITY = 5; }',
    'retry(load, { times: Number.POSITIVE_INFINITY });',
  ]),
  quiet('[NUR-47] a value behind a type-only namespace still hides the global', [
    'const Infinity = 5;',
    'namespace Outer {',
    '  namespace Infinity { export type A = 1; }',
    '  export const a = retry(load, { times: Infinity });',
    '}',
  ]),
  quiet('[NUR-56] an optional chain, a wrapped operand and a wrapped retry are not read', [
    'retry(load, { times: Number?.POSITIVE_INFINITY });',
    'retry(load, { times: +(Infinity as number) });',
    'retry!(load, { times: Infinity });',
  ]),
];

const invalid: readonly InvalidCase[] = [
  reported('[NUR-09] an endless count is reported at the option', [
    'retry(load, { times: Infinity, delay: 10 });',
  ]),
  reported(
    '[NUR-10] the named constant is reported',
    ['retry(load, { times: Number.POSITIVE_INFINITY });'],
    'times: Number.POSITIVE_INFINITY',
  ),
  reported(
    '[NUR-41] the bracketed key is reported',
    ["retry(load, { ['times']: Infinity });"],
    "['times']: Infinity",
  ),
  reported('[NUR-42] the count beside a spread is reported', [
    'declare const base: object;',
    'retry(load, { ...base, times: Infinity });',
  ]),
  reported(
    '[NUR-11] an import alias of the kit is followed',
    ['again(load, { times: Infinity });'],
    ENDLESS,
    ["import { retry as again } from '@better-effect/kit/schedule';", LOAD],
  ),
  reported(
    '[NUR-12] a retry in an op body is reported',
    ['op()(async ({ use }) => {', '  await use(retry(load, { times: Infinity }));', '});'],
    ENDLESS,
    [RETRY, "import { op } from '@better-effect/core';", LOAD],
  ),
  reported('[NUR-13] the mark of a neighbour does not count', [
    '/** @deprecated */',
    'const old = 1;',
    'const fresh = retry(load, { times: Infinity });',
  ]),
  reported('[NUR-14] a plain comment or a longer tag does not count', [
    '// @deprecated',
    'const first = retry(load, { times: Infinity });',
    '/* @deprecated */',
    'const second = retry(load, { times: Infinity });',
    '/** @deprecatedSince 2 */',
    'const third = retry(load, { times: Infinity });',
  ]),
  reported('[NUR-15] the tag on the option does not count', [
    'retry(load, { /** @deprecated */ times: Infinity });',
  ]),
  reported(
    '[NUR-20] a namespace import is followed, also in an optional call',
    ['schedule.retry(load, { times: Infinity });', 'schedule?.retry(load, { times: Infinity });'],
    ENDLESS,
    ["import * as schedule from '@better-effect/schedule';", LOAD],
  ),
  reported(
    '[NUR-57] an optional call of a namespace member is followed',
    ['schedule.retry?.(load, { times: Infinity });'],
    ENDLESS,
    ["import * as schedule from '@better-effect/schedule';", LOAD],
  ),
  reported('[NUR-58] an optional call of a named import is followed', [
    'retry?.(load, { times: Infinity });',
  ]),
  reported('[NUR-22] a retry inside a retry gives one report each', [
    'retry(',
    '  retry(load, { times: Infinity }),',
    '  { times: Infinity },',
    ');',
  ]),
  reported('[NUR-36] the same declarations with no mark are reported', [
    'namespace Fresh { export const a = retry(load, { times: Infinity }); }',
    'class Held {',
    '  accessor b = retry(load, { times: Infinity });',
    '}',
    'enum Count { C = Number(retry(load, { times: Infinity })) }',
    'function run(d = retry(load, { times: Infinity })) { return d; }',
  ]),
  reported('[NUR-37] the mark of another name, member or parameter does not count', [
    'const /** @deprecated */ first = 1,',
    '  second = retry(load, { times: Infinity });',
    'class Held {',
    '  /** @deprecated */',
    '  accessor old = 1;',
    '  accessor fresh = retry(load, { times: Infinity });',
    '}',
    'function run(',
    '  /** @deprecated */ a = 1,',
    '  b = retry(load, { times: Infinity }),',
    ') { return [a, b]; }',
  ]),
  reported('[NUR-38] a mark on a statement or an expression does not count', [
    '/** @deprecated */',
    'retry(load, { times: Infinity });',
    'const held = /** @deprecated */ () => retry(load, { times: Infinity });',
  ]),
  reported('[NUR-39] the mark of an overload does not cover the implementation', [
    '/** @deprecated */',
    'function run(name: string): unknown;',
    'function run(name: unknown): unknown {',
    '  return retry(load, { times: Infinity });',
    '}',
  ]),
  reported('[NUR-40] a retry with no filter is reported at the count', [UNFILTERED]),
  reported('[NUR-59] a filter before the count is no bound', [
    "retry(load, { retryOnError: 'TimeoutLimitError', times: Infinity });",
  ]),
  reported('[NUR-60] a filter after the count is no bound', [
    'retry(load, { times: Infinity, retryOnError: () => true });',
  ]),
  reported(
    '[NUR-48] a signed endless count is reported',
    [
      'retry(load, { times: +Infinity });',
      'retry(load, { times: -(-Infinity) });',
      'retry(load, { times: +Number.POSITIVE_INFINITY });',
      'retry(load, { times: -Number.NEGATIVE_INFINITY });',
    ],
    COUNT_KEY,
  ),
  reported(
    '[NUR-49] a number that overflows is reported',
    ['retry(load, { times: 1e999 });'],
    COUNT_KEY,
  ),
  reported(
    '[NUR-50] a type alias or an interface does not hide the global',
    [
      'type Infinity = 5;',
      'interface Number { readonly a: 1 }',
      'retry(load, { times: Infinity });',
      'retry(load, { times: Number.POSITIVE_INFINITY });',
      'function run() {',
      '  type Number = 5;',
      '  return retry(load, { times: Number.POSITIVE_INFINITY });',
      '}',
    ],
    COUNT_KEY,
  ),
  reported(
    '[NUR-51] a type parameter does not hide the global',
    [
      'function first<Infinity>() { return retry(load, { times: Infinity }); }',
      'function second<Number>() {',
      '  return retry(load, { times: Number.POSITIVE_INFINITY });',
      '}',
    ],
    COUNT_KEY,
  ),
  reported(
    '[NUR-52] a type-only namespace does not hide the global',
    [
      'namespace Infinity { export type A = 1; }',
      'namespace Number { export type B = 1; }',
      'retry(load, { times: Infinity });',
      'retry(load, { times: Number.POSITIVE_INFINITY });',
      'namespace Outer {',
      '  namespace Infinity { export type C = 1; }',
      '  export const a = retry(load, { times: Infinity });',
      '}',
    ],
    COUNT_KEY,
  ),
  reported('[NUR-53] a const of the body does not hide the global in a parameter', [
    'function run(a = retry(load, { times: Infinity })) {',
    '  const Infinity = 5;',
    '  return [a, Infinity];',
    '}',
  ]),
  reported('[NUR-54] a type alias named retry does not hide the import', [
    'function run() {',
    '  type retry = 1;',
    '  return retry(load, { times: Infinity });',
    '}',
  ]),
  reported(
    '[NUR-55] a comment, a type argument and a later spread do not stop the report',
    [
      'declare const base: object;',
      'const pair = [',
      '  retry(load, { times: /* note */ Infinity }),',
      '  retry<unknown>(load, { times: Infinity, ...base }),',
      '];',
    ],
    COUNT_KEY,
  ),
];

runRuleCases(NAME, noUnboundedRetryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

const CALL_REPORT = { messageId: 'unfilteredRetry', line: HEAD.length + 1, column: 1 };
const unfiltered: InvalidCase = {
  name: '[NUR-43] [regression] no-unfiltered-retry reports the call, not the count',
  code: [...HEAD, UNFILTERED].join('\n'),
  errors: [CALL_REPORT],
  output: null,
};

runRuleCases(
  'no-unfiltered-retry',
  noUnfilteredRetryRule,
  { valid: [], invalid: [unfiltered] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-unbounded-retry options', () => {
  it('[NUR-16] [no-unbounded-retry] the rule accepts no options', () => {
    expect(acceptsOptions(NAME, noUnboundedRetryRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnboundedRetryRule, [{ max: 3 }])).toBe(false);
  });
});
