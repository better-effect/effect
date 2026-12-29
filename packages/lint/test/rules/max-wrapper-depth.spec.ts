import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { hiddenSpanCases } from '../support/hidden-span.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { maxWrapperDepthRule } from '../../src/rules/max-wrapper-depth.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  {
    name: '[max-wrapper-depth] [regression] valid, depth 2 and chains split over constants are accepted',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      "import { withSpan } from '@better-effect/opentelemetry';",
      'const base = op()(async () => 1);',
      'export const two = retry(timeout(base, 5_000), { times: 3 });',
      "const t = timeout(withSpan('call', base), 5_000);",
      'export const r = retry(t, { times: 3, delay: 100 });',
    ),
  },
  {
    name: '[max-wrapper-depth] valid, calls that are not better-effect wrappers do not count',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { retry } from 'some-http-lib';",
      "import { timeout } from './local-wrappers';",
      'declare function custom<T>(value: T): T;',
      'const base = op()(async () => 1);',
      'export const a = retry(timeout(retry(timeout(base))));',
      'export const b = custom(custom(custom(base)));',
    ),
  },
  ...hiddenSpanCases(
    { parameter: 'SPW-23', constant: 'SPW-24', namespace: 'SPW-25', nestedVar: 'SPW-26' },
    [
      "import { timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'declare const base: never;',
    ],
    (span) => [`return retry(timeout(${span}('load', base), 500), { times: 2 });`],
  ),
  {
    name: '[SPW-27] valid, a parameter named `retry` hides the import',
    code: lines(
      "import { shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'declare const base: never;',
      'type Local = (value: unknown) => unknown;',
      'export const go = (retry: Local) => retry(timeout(shield(base), 500));',
    ),
  },
];

const SPAN_HEAD = lines(
  "import { op, timeout } from '@better-effect/core';",
  "import { retry } from '@better-effect/schedule';",
  "import { withSpan } from '@better-effect/opentelemetry';",
);
const BASE = "const base = op('load')(async () => 1)";
const DEEP = "retry(timeout(withSpan('load', base), 500), { times: 2 })";

interface EarlierDeclarator {
  readonly name: string;
  readonly before: string;
  readonly call?: string;
  readonly after?: string;
}

const EARLIER_DECLARATORS: readonly EarlierDeclarator[] = [
  { name: '[SPW-79] the second declarator reads the first', before: BASE },
  {
    name: '[SPW-80] the third declarator reads the second',
    before: "const first = 1, base = op('load')(async () => 1)",
  },
  { name: '[SPW-81] an exported declaration', before: `export ${BASE}` },
  { name: '[SPW-82] a local declaration', before: `function make() { ${BASE}`, after: ' }' },
  {
    name: '[SPW-83] an earlier destructuring',
    before: "const { base } = { base: op('load')(async () => 1) }",
  },
  {
    name: '[SPW-84] the span is the outer wrapper',
    before: BASE,
    call: "withSpan('load', retry(timeout(base, 500), { times: 2 }))",
  },
  {
    name: '[SPW-85] the span is the middle wrapper',
    before: BASE,
    call: "retry(withSpan('load', timeout(base, 500)), { times: 2 })",
  },
  {
    name: '[SPW-86] an earlier declarator that the chain does not read',
    before: 'declare const base: never; const key = 1',
  },
];

const earlierDeclaratorCases: readonly InvalidCase[] = EARLIER_DECLARATORS.map(
  ({ name, before, call = DEEP, after = '' }) => {
    const row = `${before}, work = ${call};${after}`;
    const at = reportAt('wrapperTooDeep', 4, row.indexOf(call) + 1, { depth: 3, max: 2 });
    return {
      name: `${name}, reported without a suggestion`,
      code: lines(SPAN_HEAD, row),
      errors: [suggest(at, [])],
      output: null,
    };
  },
);

const ORDER_SETUP = lines(
  "const ops = [op('a')(async () => 1), op('b')(async () => 2)];",
  "const names = ['a', 'b'];",
  'let i = 0;',
);

interface OrderCase {
  readonly name: string;
  readonly call: string;
  readonly inner?: string;
}

const ORDER_CASES: readonly OrderCase[] = [
  {
    name: '[SPW-116] an outer span name that advances the index gets no suggestion',
    call: 'withSpan(names[i++], retry(timeout(ops[i], 500), { times: 2 }))',
  },
  {
    name: '[SPW-117] a middle span name that advances the index gets no suggestion',
    call: 'retry(withSpan(names[i++], timeout(ops[i], 500)), { times: 2 })',
  },
  {
    name: '[SPW-118] a span name read before the op advances the index gets no suggestion',
    call: 'withSpan(names[i], retry(timeout(ops[i++], 500), { times: 2 }))',
  },
  {
    name: '[SPW-119] a span name that is not a literal gets no suggestion',
    call: 'withSpan(names[0], retry(timeout(ops[0], 500), { times: 2 }))',
  },
  {
    name: '[SPW-120] a template span name with an expression gets no suggestion',
    call: 'withSpan(`load-${i}`, retry(timeout(ops[i++], 500), { times: 2 }))',
  },
  {
    name: '[SPW-121] [regression] a literal span name keeps the suggestion',
    call: "withSpan('load', retry(timeout(ops[i++], 500), { times: 2 }))",
    inner: 'timeout(ops[i++], 500)',
  },
  {
    name: '[SPW-122] [regression] an innermost span that moves as a whole keeps the suggestion',
    call: 'retry(timeout(withSpan(names[i++], ops[i]), 500), { times: 2 })',
    inner: 'withSpan(names[i++], ops[i])',
  },
  {
    name: '[SPW-123] [regression] a template span name with no expression keeps the suggestion',
    call: 'withSpan(`load`, retry(timeout(ops[i], 500), { times: 2 }))',
    inner: 'timeout(ops[i], 500)',
  },
  {
    name: '[SPW-124] [regression] an argument after the inner call keeps the suggestion',
    call: "withSpan('load', retry(timeout(ops[i], 500), { times: i++ }))",
    inner: 'timeout(ops[i], 500)',
  },
  {
    name: '[SPW-133] a span name whose object conversion throws gets no suggestion',
    call: 'withSpan(typeof +{ __proto__: null }, retry(timeout(ops[i++], 500), { times: 2 }))',
  },
  {
    name: '[SPW-134] a span name whose bigint conversion throws gets no suggestion',
    call: 'withSpan(typeof +1n, retry(timeout(ops[i++], 500), { times: 2 }))',
  },
  {
    name: '[SPW-135] a number as the span name gets no suggestion',
    call: 'withSpan(1, retry(timeout(ops[i++], 500), { times: 2 }))',
  },
];

const orderCases: readonly InvalidCase[] = ORDER_CASES.map(({ name, call, inner }) => {
  const suggestions =
    inner === undefined
      ? []
      : [
          {
            messageId: 'extractInner',
            output: lines(
              SPAN_HEAD,
              ORDER_SETUP,
              `const workInner = ${inner};`,
              `const work = ${call.replace(inner, 'workInner')};`,
            ),
          },
        ];
  return {
    name,
    code: lines(SPAN_HEAD, ORDER_SETUP, `const work = ${call};`),
    errors: [suggest(reportAt('wrapperTooDeep', 7, 14, { depth: 3, max: 2 }), suggestions)],
    output: null,
  };
});

const invalid: InvalidCase[] = [
  {
    name: '[max-wrapper-depth] three nested wrappers are reported on the outermost call with a suggestion',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      "import { withSpan } from '@better-effect/opentelemetry';",
      'const base = op()(async () => 1);',
      '',
      "const charge = retry(timeout(withSpan('charge', base), 5_000), { times: 3, delay: 100 });",
      'export { charge };',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 6, 16, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            "import { withSpan } from '@better-effect/opentelemetry';",
            'const base = op()(async () => 1);',
            '',
            "const chargeInner = withSpan('charge', base);",
            'const charge = retry(timeout(chargeInner, 5_000), { times: 3, delay: 100 });',
            'export { charge };',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[max-wrapper-depth] a chain of four is reported once, and the suggestion moves the part below the limit',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      "import { memo } from '@better-effect/cache';",
      "import { withSpan } from '@better-effect/opentelemetry';",
      'export const base = op()(async () => 1);',
      "export const pay = retry(timeout(memo(withSpan('pay', base)), 5_000), { times: 2 });",
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 6, 20, { depth: 4, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            "import { memo } from '@better-effect/cache';",
            "import { withSpan } from '@better-effect/opentelemetry';",
            'export const base = op()(async () => 1);',
            "const payInner = memo(withSpan('pay', base));",
            'export const pay = retry(timeout(payInner, 5_000), { times: 2 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[max-wrapper-depth] the new constant name is made unique',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'const callInner = 0;',
      'export { callInner };',
      'const call = retry(timeout(shield(base), 1_000), { times: 1 });',
      'export { call };',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 6, 14, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, shield, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            'const base = op()(async () => 1);',
            'const callInner = 0;',
            'export { callInner };',
            'const callInner1 = shield(base);',
            'const call = retry(timeout(callInner1, 1_000), { times: 1 });',
            'export { call };',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[max-wrapper-depth] inside a function body the constant is placed in the same block',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'export function make() {',
      '  const local = retry(timeout(shield(base), 1_000), { times: 1 });',
      '  return local;',
      '}',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 5, 17, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, shield, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            'const base = op()(async () => 1);',
            'export function make() {',
            '  const localInner = shield(base);',
            '  const local = retry(timeout(localInner, 1_000), { times: 1 });',
            '  return local;',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[max-wrapper-depth] a non-wrapper call in the middle breaks the chain, so each part is judged alone',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'declare function custom<T>(value: T): T;',
      'const base = op()(async () => 1);',
      'export const x = retry(custom(timeout(timeout(shield(base), 1_000), 2_000)), { times: 1 });',
    ),
    errors: [suggest(reportAt('wrapperTooDeep', 5, 31, { depth: 3, max: 2 }), [])],
    output: null,
  },
  {
    name: '[max-wrapper-depth] option max: 1 reports depth 2',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'const slow = timeout(retry(base, { times: 2 }), 5_000);',
      'export { slow };',
    ),
    options: [{ max: 1 }],
    errors: [
      suggest(reportAt('wrapperTooDeep', 4, 14, { depth: 2, max: 1 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            'const base = op()(async () => 1);',
            'const slowInner = retry(base, { times: 2 });',
            'const slow = timeout(slowInner, 5_000);',
            'export { slow };',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[max-wrapper-depth] exceptional, a chain inside a call argument is reported without a suggestion',
    code: lines(
      "import { op, run, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'declare const deps: object;',
      'const base = op()(async () => 1);',
      'export const out = run(retry(timeout(shield(base), 1_000), { times: 1 }), deps);',
    ),
    errors: [suggest(reportAt('wrapperTooDeep', 5, 24, { depth: 3, max: 2 }), [])],
    output: null,
  },
  {
    name: '[max-wrapper-depth] exceptional, a returned chain is reported without a suggestion',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'export function build() {',
      '  return retry(timeout(shield(base), 2_000), { times: 2 });',
      '}',
    ),
    errors: [suggest(reportAt('wrapperTooDeep', 5, 10, { depth: 3, max: 2 }), [])],
    output: null,
  },
  {
    name: '[max-wrapper-depth] same output in all hosts',
    code: lines(
      "import { op, recover, shield, timeout } from '@better-effect/core';",
      'const core = op()(async () => 2);',
      'export const safe = recover(timeout(shield(core), 500), {});',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 3, 21, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, recover, shield, timeout } from '@better-effect/core';",
            'const core = op()(async () => 2);',
            'const safeInner = shield(core);',
            'export const safe = recover(timeout(safeInner, 500), {});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[SPW-58] [regression] a default uses the import before a const of the body',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import { retry } from '@better-effect/schedule';",
      "import { timeout } from '@better-effect/core';",
      'declare const work: never;',
      "function go(x = retry(timeout(withSpan('load', work), 500), { times: 2 })) { const withSpan = 0; }",
    ),
    errors: [reportAt('wrapperTooDeep', 5, 17, { depth: 3, max: 2 })],
    output: null,
  },
  {
    name: '[SPW-59] [regression] a default uses the import before a const of another name',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import { retry } from '@better-effect/schedule';",
      "import { timeout } from '@better-effect/core';",
      'declare const work: never;',
      "function go(x = retry(timeout(withSpan('load', work), 500), { times: 2 })) { const other = 0; }",
    ),
    errors: [reportAt('wrapperTooDeep', 5, 17, { depth: 3, max: 2 })],
    output: null,
  },
  ...earlierDeclaratorCases,
  {
    name: '[SPW-87] [regression] the first declarator keeps the suggestion',
    code: lines(SPAN_HEAD, `${BASE};`, `const work = ${DEEP}, other = 0;`),
    errors: [
      suggest(reportAt('wrapperTooDeep', 5, 14, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            SPAN_HEAD,
            `${BASE};`,
            "const workInner = withSpan('load', base);",
            'const work = retry(timeout(workInner, 500), { times: 2 }), other = 0;',
          ),
        },
      ]),
    ],
    output: null,
  },
  ...orderCases,
];

runRuleCases(
  'max-wrapper-depth',
  maxWrapperDepthRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('max-wrapper-depth options', () => {
  it('[max-wrapper-depth] accepts no option and an integer max of at least 1', () => {
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [])).toBe(true);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: 3 }])).toBe(true);
  });
  it('[max-wrapper-depth] rejects zero, a fraction, a string and an unknown property', () => {
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: 0 }])).toBe(false);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: 1.5 }])).toBe(false);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: '2' }])).toBe(false);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ other: true }])).toBe(false);
  });
});
