import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnboundedCapacityRule } from '../../src/rules/no-unbounded-capacity.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. Dormant branches (`channel`, `topic`, `semaphore`) use the documented module name
// `@better-effect/sync`. Each expected report names the text it covers; `invalid1` checks that text at the
// position, so a wrong column fails at load. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-unbounded-capacity';

const SYNC = "import { channel, topic, semaphore } from '@better-effect/sync';";
const CORE = "import { all } from '@better-effect/core';";
const DECLS = ['declare const limit: number;'];
const LISTS = ['declare const jobs: unknown;', 'declare const tasks: unknown;'];
const HEAD = [SYNC, CORE, ...DECLS, ...LISTS];
const HEAD_NO_JOBS = [SYNC, CORE, ...DECLS];

/** One expected report: position in the feature source and covered text. */
type Hit = readonly [line: number, column: number, covering: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    return { messageId: 'unboundedCapacity', line: head.length + line, column };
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

const flag = [{ flagConcurrency: true }];

const valid: ValidCase[] = [
  valid1('finite capacities are valid', [
    'const a = channel({ capacity: 100 })',
    'const b = topic({ capacity: limit })',
    'const c = semaphore(4)',
    'const d = channel()',
    'const e = semaphore(Number.MAX_SAFE_INTEGER)',
  ]),
  valid1('an unreadable computed key is not a capacity', [
    'declare const key: string;',
    'const q = channel({ [key]: Infinity })',
  ]),
  valid1('a comment on the same line justifies the value', [
    'const gate = semaphore(Infinity) // fan-out is bounded upstream',
  ]),
  valid1('a comment on the line above justifies the value', [
    'const events = channel({',
    '  // the producer is rate limited by the broker',
    '  capacity: Infinity,',
    '})',
  ]),
  valid1('a local binding named Infinity is not the global', [
    'function make(Infinity) {',
    '  return channel({ capacity: Infinity })',
    '}',
  ]),
  valid1(
    'with flagConcurrency a numeric concurrency or a justified one is valid',
    [
      'all(jobs, { concurrency: 8 })',
      "all(tasks, { concurrency: 'unbounded' }) // the list has three items",
    ],
    { options: flag },
  ),
  valid1('by default the concurrency option is not checked', [
    "all(jobs, { concurrency: 'unbounded' })",
    'all(tasks, { concurrency: Infinity })',
  ]),
  valid1('a channel of another library is valid', ['const q = channel({ capacity: Infinity })'], {
    head: ["import { channel } from 'some-queue-lib';", ...DECLS],
  }),
  valid1(
    'a capacity key of a call that is not channel or topic is not checked',
    ['const m = memo(load, { capacity: Infinity })'],
    {
      head: [SYNC, "import { memo } from '@better-effect/cache';", 'declare const load: unknown;'],
    },
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a bracketed capacity key is read like the plain key',
    ["const events = channel({ ['capacity']: Infinity })"],
    [[1, 40, 'Infinity']],
  ),
  invalid1(
    'a channel with infinite capacity',
    ['const events = channel({ capacity: Infinity })'],
    [[1, 36, 'Infinity']],
  ),
  invalid1(
    'a topic with infinite capacity',
    ["const feed = topic({ name: 'prices', capacity: Infinity })"],
    [[1, 48, 'Infinity']],
  ),
  invalid1(
    'a semaphore with POSITIVE_INFINITY',
    ['const gate = semaphore(Number.POSITIVE_INFINITY)'],
    [[1, 24, 'Number.POSITIVE_INFINITY']],
  ),
  invalid1(
    'a comment two lines away does not justify the value',
    [
      '// channel for the audit stream',
      'const audit = channel({',
      "  name: 'audit',",
      '  capacity: Infinity,',
      '})',
    ],
    [[4, 13, 'Infinity']],
  ),
  invalid1(
    'with flagConcurrency an unbounded concurrency option is reported',
    ["all(jobs, { concurrency: 'unbounded' })", 'all(tasks, { concurrency: Infinity })'],
    [
      [1, 26, "'unbounded'"],
      [2, 27, 'Infinity'],
    ],
    { options: flag },
  ),
  invalid1(
    'the same report on a second run of the same source',
    ["const mail = channel({ capacity: Infinity, name: 'mail' })"],
    [[1, 34, 'Infinity']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['const jobs = topic({ capacity: Infinity })'],
    [[1, 32, 'Infinity']],
    { head: HEAD_NO_JOBS },
  ),
];

runRuleCases(NAME, noUnboundedCapacityRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unbounded-capacity options', () => {
  it('[no-unbounded-capacity] accepts no option and flagConcurrency', () => {
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [{ flagConcurrency: true }])).toBe(true);
  });
  it('[no-unbounded-capacity] rejects a string value and an unknown key', () => {
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [{ flagConcurrency: 'yes' }])).toBe(false);
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [{ flagCapacity: true }])).toBe(false);
  });
});
