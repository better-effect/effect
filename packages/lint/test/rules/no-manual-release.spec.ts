import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noManualReleaseRule } from '../../src/rules/no-manual-release.ts';

// The rule never autofixes (`output: null`); the one editor suggestion `removeManualRelease` is asserted per
// report. The feature shows each source without imports (stated in the Background): every case prepends `HEAD`
// and the positions below are the feature's positions shifted by the head length. Each expected report names the
// text it covers; `invalid1` checks that text at the position, so a wrong column fails at load. Syntax only, so
// no typed table. Idempotency: the harness adds none for suggestions, so the second-pass scenario is a valid case.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-manual-release';

const HEAD = [
  "import { op, resource } from '@better-effect/core';",
  "import { pool, semaphore } from '@better-effect/sync';",
  'declare function work(...args: unknown[]): Promise<void>;',
  'declare function makeDir(): Promise<string>;',
  'declare function removeDir(dir: string): Promise<void>;',
];

/** One expected report: position in the feature source, covered text, and the suggestion output body (if any). */
type Hit = readonly [line: number, column: number, covering: string, fixed?: readonly string[]];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering, fixed]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1))
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    return {
      messageId: 'manualRelease',
      line: head.length + line,
      column,
      ...(fixed === undefined
        ? {}
        : {
            suggestions: [{ messageId: 'removeManualRelease', output: lines(...head, ...fixed) }],
          }),
    };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  extra: { head?: readonly string[]; options?: unknown[] } = {},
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

function valid1(
  name: string,
  body: readonly string[],
  extra: { head?: readonly string[]; options?: unknown[] } = {},
): ValidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...(extra.head ?? HEAD), ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

const poolHead = ['const conns = pool({ size: 4 })'];

const valid: ValidCase[] = [
  valid1(
    'the methods option replaces the default list',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('queue')",
      '  lease.dispose()',
      '})',
    ],
    { options: [{ methods: ['release'] }] },
  ),
  valid1(
    'a handle that the block releases and nobody touches is valid',
    [
      ...poolHead,
      'op()(async ({ use }) => {',
      "  await using lease = await conns.lease('db')",
      '  using permit = gate.acquire()',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  await work(lease.value, dir.value)',
      '})',
    ],
    { head: [...HEAD, 'const gate = semaphore(2)'] },
  ),
  valid1(
    'release on an object that is not a better-effect handle is valid',
    [
      'op()(async () => {',
      '  const lock = makeLock()',
      '  await work()',
      '  lock.release()',
      '  lock[Symbol.dispose]()',
      '})',
    ],
    { head: [...HEAD, "import { makeLock } from 'some-lib';"] },
  ),
  valid1(
    'an acquire of another library is not a permit',
    ['op()(async () => {', '  using t = timer.acquire()', '  t[Symbol.dispose]()', '})'],
    { head: [...HEAD, "import { timer } from 'some-lib';"] },
  ),
  valid1(
    'a call on another binding or on an alias is not followed',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  const same = lease',
      '  same.release()',
      '  other.release()',
      '})',
    ],
    { head: [...HEAD, 'declare const other: { release(): void };'] },
  ),
  valid1('applying the suggestion makes a second pass clean', [
    'const conns = pool({ size: 2 })',
    'op()(async () => {',
    "  await using lease = await conns.lease('jobs')",
    '})',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a lease declared with await using is also released by hand',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  await work(lease.value)',
      '  lease.release()',
      '})',
    ],
    [
      [
        5,
        3,
        'lease.release()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('db')",
          '  await work(lease.value)',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'a permit declared with using is disposed by hand',
    [
      'const gate = semaphore(2)',
      'op()(async () => {',
      '  using permit = gate.acquire()',
      '  await work()',
      '  permit[Symbol.dispose]()',
      '})',
    ],
    [
      [
        5,
        3,
        'permit[Symbol.dispose]()',
        [
          'const gate = semaphore(2)',
          'op()(async () => {',
          '  using permit = gate.acquire()',
          '  await work()',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'an awaited async disposal of a resource handle is removed with its await',
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '  await dir[Symbol.asyncDispose]()',
      '})',
    ],
    [
      [
        4,
        9,
        'dir[Symbol.asyncDispose]()',
        [
          'op()(async ({ use }) => {',
          '  await using dir = await use(resource(makeDir, removeDir))',
          '  await work(dir.value)',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'a permit bound with const is reported without a suggestion',
    [
      'const gate = semaphore(2)',
      'op()(async () => {',
      '  const permit = gate.acquire()',
      '  await work()',
      '  permit[Symbol.dispose]()',
      '})',
    ],
    [[5, 3, 'permit[Symbol.dispose]()']],
  ),
  invalid1(
    'the release is an expression inside another statement',
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  const done = await work(dir.value)',
      '  done && dir.release()',
      '})',
    ],
    [[4, 11, 'dir.release()']],
  ),
  invalid1(
    'a manual release in a callback is reported, the arrow body is not a statement',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  queueMicrotask(() => lease.release())',
      '})',
    ],
    [[4, 24, 'lease.release()']],
  ),
  invalid1(
    'each manual call is reported on its own',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  lease.release()',
      '  lease.release()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.release()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('db')",
          '  lease.release()',
          '})',
        ],
      ],
      [
        5,
        3,
        'lease.release()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('db')",
          '  lease.release()',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'dispose is a default method name',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('cache')",
      '  lease.dispose()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.dispose()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('cache')",
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'the methods option can name another method',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('files')",
      '  lease.close()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.close()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('files')",
          '})',
        ],
      ],
    ],
    { options: [{ methods: ['close'] }] },
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    [
      'const conns = pool({ size: 8 })',
      'op()(async () => {',
      "  await using lease = await conns.lease('search')",
      '  lease.release()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.release()',
        [
          'const conns = pool({ size: 8 })',
          'op()(async () => {',
          "  await using lease = await conns.lease('search')",
          '})',
        ],
      ],
    ],
  ),
];

runRuleCases(NAME, noManualReleaseRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-manual-release options', () => {
  it('[no-manual-release] accepts no option and a list of method names', () => {
    expect(acceptsOptions(NAME, noManualReleaseRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ methods: ['close'] }])).toBe(true);
  });
  it('[no-manual-release] rejects a string, a non-string entry and an unknown key', () => {
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ methods: 'release' }])).toBe(false);
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ methods: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ names: [] }])).toBe(false);
  });
});
