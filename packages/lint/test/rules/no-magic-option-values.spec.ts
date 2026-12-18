import { describe, expect, it } from '@rstest/core';
import { noMagicOptionValuesRule } from '../../src/rules/no-magic-option-values.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'no-magic-option-values';
const OPTION = 'magicOptionValue';
const TIMEOUT = 'magicTimeout';

const HEADER: readonly string[] = [
  "import { timeout } from '@better-effect/core';",
  "import { retry } from '@better-effect/schedule';",
  "import * as schedule from '@better-effect/schedule';",
];

function source(...lines: readonly string[]): string {
  return [...HEADER, ...lines].join('\n');
}

const OPTION_LINES: readonly string[] = [
  'retry(op, { times: 3 });',
  'retry(op, { delay: 5 * 60_000 });',
  'retry(op, { times: -2 });',
  'retry(op, { factor: 0.5 });',
  'schedule.breaker({ policy: { cooldown: 30_000 } })(op);',
  "retry(op, { ['times']: 3 });",
  'retry(op, { 3: 7 });',
  'retry(op, { [KEY]: 3 });',
  'schedule.breaker({ policy: { [KEY]: 30_000 } })(op);',
  "schedule['retry'](op, { times: 3 });",
  'retry(op, { times: 3 as const });',
  'retry(op, { delay: <number>250 });',
  'retry(op, { times: 4 } as const);',
  '(retry as typeof retry)(op, { times: 3 });',
  '(schedule as typeof schedule).breaker({ policy: { cooldown: 30_000 } })(op);',
  "(schedule satisfies object)['retry' as const](op, { times: 3 });",
  '(retry<number>)(op, { times: 3 });',
];

const OPTION_REPORTS: readonly (readonly [number, number, string])[] = [
  [4, 20, 'times'],
  [5, 20, 'delay'],
  [6, 20, 'times'],
  [7, 21, 'factor'],
  [8, 40, 'policy.cooldown'],
  [9, 24, 'times'],
  [10, 16, '3'],
  [11, 20, '[KEY]'],
  [12, 37, 'policy[KEY]'],
  [13, 32, 'times'],
  [14, 20, 'times'],
  [15, 20, 'delay'],
  [16, 20, 'times'],
  [17, 38, 'times'],
  [18, 61, 'policy.cooldown'],
  [19, 60, 'times'],
  [20, 30, 'times'],
];

const TIMEOUT_LINES: readonly string[] = [
  'timeout(op, 5000);',
  'timeout(op, 2 * 1000, { orElse: () => op });',
  'timeout(op, 5000 as number);',
  '(timeout as typeof timeout)(op, 5000);',
];

const SKIPPED_FILES: readonly string[] = [
  'src/retry.spec.ts',
  'test/retry.ts',
  'src/__tests__/retry.ts',
];

const valid: readonly ValidCase[] = [
  {
    name: `[${NAME}] [NMO-03] valid: 0, 1, named constants and values that are not numbers are accepted`,
    code: source(
      'retry(op, { times: 0 });',
      'retry(op, { times: 1 });',
      'const TIMES = 3;',
      'retry(op, { times: TIMES });',
      'retry(op, { times: TIMES as number });',
      'const POLICY = { times: 3 };',
      'retry(op, { times: POLICY.times });',
      'retry(op, { times: Infinity });',
      'retry(op, { delay: Number.MAX_SAFE_INTEGER });',
      'const DEADLINE = 5000;',
      'timeout(op, DEADLINE);',
      'retry(op, { ...BASE });',
      "retry(op, { label: 'three', when: () => 3 });",
    ),
  },
  {
    name: `[${NAME}] [NMO-04] valid: only calls that really invoke our imports are judged`,
    code: source(
      "import { retry as other } from 'other-lib';",
      'other(op, { times: 3 });',
      'function setup(options: { size: number }): void {}',
      'setup({ size: 8 });',
      "import type { RetryOptions } from '@better-effect/schedule';",
      'const options: RetryOptions = { times: 3 };',
      'export function shadowed(',
      '  retry: (task: unknown, options: object) => void,',
      '  schedule: { breaker: (options: object) => (task: unknown) => void },',
      '  timeout: (task: unknown, ms: number) => void,',
      '): void {',
      '  retry(op, { times: 3 });',
      '  schedule.breaker({ policy: { cooldown: 30_000 } })(op);',
      '  timeout(op, 5000);',
      '  (retry as typeof retry)(op, { times: 3 });',
      '  (schedule as typeof schedule).breaker({ policy: { cooldown: 30_000 } })(op);',
      '  (timeout as typeof timeout)(op, 5000);',
      '}',
    ),
  },
  ...SKIPPED_FILES.map((filename) => ({
    name: `[${NAME}] [NMO-05] valid: test files are skipped (${filename})`,
    filename,
    code: source(...OPTION_LINES, ...TIMEOUT_LINES),
  })),
];

const invalid: readonly InvalidCase[] = [
  {
    name: `[${NAME}] [NMO-01] invalid: an inline number in an options object of our call is reported`,
    code: source(...OPTION_LINES),
    errors: OPTION_REPORTS.map(([line, column, name]) => reportAt(OPTION, line, column, { name })),
    output: null,
  },
  {
    name: `[${NAME}] [NMO-02] invalid: an inline deadline of timeout is reported`,
    code: source(...TIMEOUT_LINES),
    errors: [
      reportAt(TIMEOUT, 4, 13),
      reportAt(TIMEOUT, 5, 13),
      reportAt(TIMEOUT, 6, 13),
      reportAt(TIMEOUT, 7, 33),
    ],
    output: null,
  },
  {
    name: `[${NAME}] [NMO-07] invalid: the cli and lint packages are ours too`,
    code: [
      "import { check } from '@better-effect/cli';",
      "import { checkFixMessages } from '@better-effect/lint';",
      'check({ batchSize: 50 });',
      'checkFixMessages({ limit: 3 });',
    ].join('\n'),
    errors: [
      reportAt(OPTION, 3, 20, { name: 'batchSize' }),
      reportAt(OPTION, 4, 27, { name: 'limit' }),
    ],
    output: null,
  },
];

runRuleCases(
  'no-magic-option-values',
  noMagicOptionValuesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-magic-option-values options', () => {
  it('[NMO-06] exceptional: the rule takes no options', () => {
    expect(acceptsOptions(NAME, noMagicOptionValuesRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noMagicOptionValuesRule, [{ allow: [2] }])).toBe(false);
  });
});
