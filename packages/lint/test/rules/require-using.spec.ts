import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import {
  LEASE_METHODS,
  PERMIT_METHODS,
  RESOURCE_FACTORIES,
  requireUsingRule,
} from '../../src/rules/require-using.ts';

// The rule fixes automatically (`const` becomes `await using` or `using`), so a case that is fixed carries the
// one-pass `output` (the harness adds each output as an idempotency case); a report-only case has `output: null`.
// The feature shows each source without its import lines (stated in the Background and in the Given steps); every
// case prepends them (`head`) and the positions below are the feature's positions shifted by the head length.
// Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const OP = "import { op, resource } from '@better-effect/core';";
const SEM = ["import { op, semaphore } from '@better-effect/core';", 'const sem = semaphore(2);'];

type Pos = readonly [line: number, column: number];

function fixed(
  name: string,
  head: readonly string[],
  body: readonly string[],
  at: Pos,
  after: readonly string[],
): InvalidCase {
  return {
    name: `[require-using] ${name}`,
    code: lines(...head, ...body),
    errors: [reportAt('requireUsing', head.length + at[0], at[1])],
    output: lines(...head, ...after),
  };
}

function reportOnly(
  name: string,
  head: readonly string[],
  body: readonly string[],
  at: readonly Pos[],
): InvalidCase {
  return {
    name: `[require-using] ${name}`,
    code: lines(...head, ...body),
    errors: at.map(([line, column]) => reportAt('requireUsing', head.length + line, column)),
    output: null,
  };
}

function valid1(name: string, head: readonly string[], body: readonly string[]): ValidCase {
  return { name: `[require-using] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('already await using or using is valid', SEM, [
    'op()(async ({ use }) => {',
    '  await using dir = await use(resource(makeDir, removeDir))',
    '  using permit = await sem.acquire()',
    '})',
  ]),
  valid1(
    'an acquisition returned directly has no binding to flag',
    [OP],
    ['op()(async ({ use }) => {', '  return await use(resource(makeDir, removeDir))', '})'],
  ),
  valid1(
    'a const holding something that is not an acquisition is valid',
    [OP, "import { timer } from 'some-lib';"],
    [
      'op()(async ({ use }) => {',
      '  const user = await use(loadUser(id))',
      '  const t = timer.acquire()',
      '})',
    ],
  ),
  valid1(
    'a resource function from another library is valid',
    ["import { op } from '@better-effect/core';", "import { resource } from 'some-lib';"],
    ['op()(async ({ use }) => {', '  const h = await use(resource(a, r))', '})'],
  ),
];

const invalid: InvalidCase[] = [
  fixed(
    'a resource handle bound with const',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
    [2, 3],
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
  ),
  fixed(
    'the handle is reached through the context object',
    [OP],
    [
      'op()(async (ctx) => {',
      '  const dir = await ctx.use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
    [2, 3],
    [
      'op()(async (ctx) => {',
      '  await using dir = await ctx.use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
  ),
  fixed(
    'a resource op bound earlier in the same file is followed one hop',
    [OP],
    [
      'const tempDir = resource(makeDir, removeDir)',
      'op()(async ({ use }) => {',
      '  const dir = await use(tempDir)',
      '})',
    ],
    [3, 3],
    [
      'const tempDir = resource(makeDir, removeDir)',
      'op()(async ({ use }) => {',
      '  await using dir = await use(tempDir)',
      '})',
    ],
  ),
  fixed(
    'resource imported under an alias',
    ["import { op, resource as scoped } from '@better-effect/core';"],
    ['op()(async ({ use }) => {', '  const h = await use(scoped(a, r))', '})'],
    [2, 3],
    ['op()(async ({ use }) => {', '  await using h = await use(scoped(a, r))', '})'],
  ),
  fixed(
    'a semaphore permit is released with using',
    SEM,
    ['op()(async () => {', '  const permit = await sem.acquire()', '  await work()', '})'],
    [2, 3],
    ['op()(async () => {', '  using permit = await sem.acquire()', '  await work()', '})'],
  ),
  fixed(
    'a synchronous permit acquire is released with using',
    SEM,
    ['const p = sem.acquire()'],
    [1, 1],
    ['using p = sem.acquire()'],
  ),
  fixed(
    'a lease is released with await using',
    ["import { op } from '@better-effect/core';", "import { pool } from '@better-effect/cache';"],
    [
      'op()(async () => {',
      '  const lease = await pool.lease(key)',
      '  await use2(lease.value)',
      '})',
    ],
    [2, 3],
    [
      'op()(async () => {',
      '  await using lease = await pool.lease(key)',
      '  await use2(lease.value)',
      '})',
    ],
  ),
  fixed(
    'comments and formatting around the declaration are preserved',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  // temp dir for the export',
      '  const   dir = await use(resource(makeDir, removeDir)) // released at the end',
      '})',
    ],
    [3, 3],
    [
      'op()(async ({ use }) => {',
      '  // temp dir for the export',
      '  await using   dir = await use(resource(makeDir, removeDir)) // released at the end',
      '})',
    ],
  ),
  reportOnly(
    'a handle that is bound and then returned is reported without a fix',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '  return dir',
      '})',
    ],
    [[2, 3]],
  ),
  reportOnly(
    'a handle stored in an object or a property is reported without a fix',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '  holder.dir = dir',
      '})',
    ],
    [[2, 3]],
  ),
  reportOnly(
    'let, several declarators and destructuring are reported without a fix',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  let a = await use(resource(m1, r1))',
      '  const b = await use(resource(m2, r2)), n = 1',
      '  const { value } = await use(resource(m3, r3))',
      '})',
    ],
    [
      [2, 3],
      [3, 3],
      [4, 3],
    ],
  ),
  fixed(
    'the fix is idempotent',
    [OP],
    ['op()(async ({ use }) => {', '  const dir = await use(resource(makeDir, removeDir))', '})'],
    [2, 3],
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '})',
    ],
  ),
  fixed(
    'identical reports and output on all hosts, no type information',
    [OP],
    ['op()(async ({ use }) => {', '  const tmp = await use(resource(makeDir, removeDir))', '})'],
    [2, 3],
    [
      'op()(async ({ use }) => {',
      '  await using tmp = await use(resource(makeDir, removeDir))',
      '})',
    ],
  ),
];

runRuleCases(
  'require-using',
  requireUsingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('require-using constants', () => {
  it('[require-using] the exported name lists are the documented ones', () => {
    expect(RESOURCE_FACTORIES).toStrictEqual(['resource']);
    expect(LEASE_METHODS).toStrictEqual(['lease']);
    expect(PERMIT_METHODS).toStrictEqual(['acquire']);
  });
});
