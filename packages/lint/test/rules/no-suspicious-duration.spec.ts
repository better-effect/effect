import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noSuspiciousDurationRule } from '../../src/rules/no-suspicious-duration.ts';

// The header is the feature text verbatim except that every `*/` is written `*\/`, because a block comment
// cannot contain its own terminator (the unit comment `/* ms */` of T-1184).
// The rule never autofixes (`output: null`); the editor suggestions `toMilliseconds` (when the thousandfold is
// whole) and `markMilliseconds` (always, second) are asserted per report. The feature shows each source without
// imports (stated in the Background): every case prepends a head and the positions below are the feature's
// positions shifted by the head length. A hit names its covered text and the replacement the suggestion writes;
// the suggested output is the source with exactly that text replaced, so the position is checked too (a wrong
// column fails at load). Syntax only, so no typed table. The harness adds no idempotency case for suggestions, so
// the second-pass scenario is a valid case with the suggested output.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-suspicious-duration';

const DECLS = [
  'declare const load: unknown;',
  'declare const save: unknown;',
  'declare const call: unknown;',
  'declare const a: unknown;',
  'declare const b: unknown;',
  'declare const sync: unknown;',
  'declare const fetchAll: unknown;',
  'declare const fn: unknown;',
  'declare const ttlMs: number;',
  'declare const seconds: number;',
  'declare function other(options: unknown): void;',
];
const IMPORTS = [
  "import { op, timeout, sleep } from '@better-effect/core';",
  "import { retry, exponential } from '@better-effect/schedule';",
  "import { memo } from '@better-effect/cache';",
];
const HEAD = [...IMPORTS, ...DECLS];

/** One expected report: position, covered text, and the text toMilliseconds writes (omitted: not offered). */
type Hit = readonly [line: number, column: number, covering: string, replacement?: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering, replacement]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    const base = { messageId: 'suspiciousDuration', line: head.length + line, column };
    const rewrite = (written: string): string =>
      lines(
        ...head,
        ...body.map((text, index) =>
          index === line - 1
            ? `${text.slice(0, column - 1)}${written}${text.slice(column - 1 + covering.length)}`
            : text,
        ),
      );
    const marked = { messageId: 'markMilliseconds', output: rewrite(`${covering} /* ms */`) };
    return {
      ...base,
      suggestions:
        replacement === undefined
          ? [marked]
          : [{ messageId: 'toMilliseconds', output: rewrite(replacement) }, marked],
    };
  });
}

interface Extra {
  readonly head?: readonly string[];
  readonly options?: unknown[];
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  extra: Extra = {},
): InvalidCase {
  const head = extra.head ?? HEAD;
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

function valid1(name: string, body: readonly string[], extra: Extra = {}): ValidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...(extra.head ?? HEAD), ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

const valid: ValidCase[] = [
  valid1('zero, large values, non-time keys and computed values are valid', [
    'timeout(load, 30_000)',
    'retry(call, { times: 3, delay: 0 })',
    'retry(call, { times: 3, delay: 250 })',
    'memo(load, { ttl: ttlMs })',
    'timeout(load, -5)',
    'timeout(load, seconds * 1000)',
  ]),
  valid1('minMs of zero accepts every number', ['timeout(load, 1)'], {
    options: [{ minMs: 0 }],
  }),
  valid1('a timeout of another library is valid', ['timeout(fn, 30)', 'other({ delay: 5 })'], {
    head: [
      "import { op, sleep } from '@better-effect/core';",
      "import { timeout } from 'some-lib';",
      ...DECLS,
    ],
  }),
  valid1('a sleep that is not the op context and not imported is valid', [
    'function pause({ sleep }) {',
    '  return sleep(2)',
    '}',
  ]),
  valid1('applying the suggestion makes a second pass clean', [
    'retry(sync, { times: 2, delay: 3_000 })',
  ]),
  valid1('a block unit comment right after the number marks intended milliseconds', [
    'retry(call, { times: 3, delay: 10 /* ms */ })',
    'timeout(load, 5 /*ms*/)',
    'await sleep(2/*  ms  */)',
    'memo(load, { ttl: 30\t/* ms */, idleTtl: 1 /* ms */ })',
  ]),
  valid1('applying the markMilliseconds suggestion makes a second pass clean', [
    'retry(sync, { times: 2, delay: 3 /* ms */ })',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a timeout of 30 is thirty milliseconds',
    ['const guarded = timeout(load, 30)'],
    [[1, 31, '30', '30_000']],
  ),
  invalid1(
    'the delay key of retry options',
    ['retry(call, { times: 3, delay: 5 })'],
    [[1, 32, '5', '5_000']],
  ),
  invalid1(
    'the sleep of the op context',
    ['op()(async ({ sleep }) => {', '  await sleep(2)', '})'],
    [[2, 15, '2', '2_000']],
  ),
  invalid1('the imported sleep of core', ['await sleep(10)'], [[1, 13, '10', '10_000']]),
  invalid1(
    'every millisecond key of the list is checked',
    [
      'const a = memo(load, { ttl: 30, idleTtl: 5 })',
      'const b = exponential({ base: 2, max: 20 })',
    ],
    [
      [1, 29, '30', '30_000'],
      [1, 42, '5', '5_000'],
      [2, 31, '2', '2_000'],
      [2, 39, '20', '20_000'],
    ],
    {
      head: [...IMPORTS, ...DECLS.filter((line) => !line.includes(' a:') && !line.includes(' b:'))],
    },
  ),
  invalid1(
    'a fraction becomes whole milliseconds without grouping below 1000',
    ['timeout(load, 0.5)', 'timeout(save, 1.1)'],
    [
      [1, 15, '0.5', '500'],
      [2, 15, '1.1', '1_100'],
    ],
  ),
  invalid1(
    'a value whose thousandfold is not whole offers only the unit comment',
    ['timeout(load, 0.0004)'],
    [[1, 15, '0.0004']],
  ),
  invalid1(
    '49 is suspicious and 50 is not',
    ['timeout(a, 49)', 'timeout(b, 50)'],
    [[1, 12, '49', '49_000']],
  ),
  invalid1(
    'the minMs option lowers the threshold',
    ['timeout(a, 30)', 'timeout(b, 5)'],
    [[2, 12, '5', '5_000']],
    { options: [{ minMs: 10 }] },
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['timeout(fetchAll, 12)'],
    [[1, 19, '12', '12_000']],
  ),
  invalid1(
    'the markMilliseconds suggestion writes the unit comment',
    ['retry(call, { times: 3, maxDelay: 7 })'],
    [[1, 35, '7', '7_000']],
  ),
  invalid1(
    'a comment with another unit or text is no mark',
    ['timeout(load, 10 /* s */)', 'timeout(save, 10 /* ms, see retry */)'],
    [
      [1, 15, '10', '10_000'],
      [2, 15, '10', '10_000'],
    ],
  ),
  invalid1(
    'a line comment is no mark',
    ['timeout(', '  load,', '  10 // ms', ')'],
    [[3, 3, '10', '10_000']],
  ),
  invalid1(
    'a unit comment before the number is no mark',
    ['timeout(load, /* ms */ 10)'],
    [[1, 24, '10', '10_000']],
  ),
  invalid1(
    'a unit comment that is not directly after the number is no mark',
    [
      'retry(call, { delay: 10, /* ms */ times: 3 })',
      'timeout(',
      '  load,',
      '  20',
      '  /* ms */',
      ')',
    ],
    [
      [1, 22, '10', '10_000'],
      [4, 3, '20', '20_000'],
    ],
  ),
];

runRuleCases(NAME, noSuspiciousDurationRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-suspicious-duration options', () => {
  it('[no-suspicious-duration] accepts no option and a non-negative minMs', () => {
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: 10 }])).toBe(true);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: 0 }])).toBe(true);
  });
  it('[no-suspicious-duration] rejects a negative number, a string and an unknown key', () => {
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: -1 }])).toBe(false);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: '50' }])).toBe(false);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ max: 50 }])).toBe(false);
  });
});
