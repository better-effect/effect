import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noEscapingLeaseValueRule } from '../../src/rules/no-escaping-lease-value.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends `HEAD` and the positions below are the feature's positions
// shifted by the head length. Each expected report names the text it covers; `invalid1` checks that text at the
// position, so a wrong column fails at load. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-escaping-lease-value';

const HEAD = [
  "import { op, resource } from '@better-effect/core';",
  "import { pool } from '@better-effect/sync';",
  'declare function openConn(): Promise<{ id: number }>;',
  'declare function closeConn(conn: { id: number }): Promise<void>;',
  'declare function work(...args: unknown[]): Promise<void>;',
  'declare function ready(value: unknown): Promise<boolean>;',
  'declare function query(value: unknown, sql: string): Promise<void>;',
  'declare const registry: { current: unknown };',
];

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
    return { messageId: 'escapingLeaseValue', line: head.length + line, column };
  });
}

function invalid1(name: string, body: readonly string[], hits: readonly Hit[]): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...HEAD, ...body),
    errors: reports(HEAD, body, hits),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('reading a member of the value and passing it to a call is valid', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  const id = conn.value.id',
    "  await query(conn.value, 'select 1')",
    '  return id',
    '})',
  ]),
  valid1('copies that stay inside the block are valid', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  const local = conn.value',
    '  let last',
    '  last = conn.value',
    '  const box = {}',
    '  box.current = conn.value',
    '  await work(local, last, box)',
    '})',
  ]),
  valid1('a callback that returns the value is not the owning function', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  const read = () => conn.value',
    '  await work(read)',
    '})',
  ]),
  valid1('a handle bound with const is left to require-using', [
    'let saved',
    'op()(async ({ use }) => {',
    '  const conn = await use(resource(openConn, closeConn))',
    '  saved = conn.value',
    '})',
  ]),
  valid1('only the direct value is recognised, a wrapper object is not followed', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  return { conn: conn.value }',
    '})',
  ]),
  valid1(
    'the value of an object that is not a handle is valid',
    [
      'let saved',
      'op()(async () => {',
      '  const box = makeBox()',
      '  saved = box.value',
      '  return box.value',
      '})',
    ],
    [...HEAD, 'declare function makeBox(): { value: number };'],
  ),
  valid1(
    'a resource function of another library is not a handle',
    [
      'let saved',
      'op()(async ({ use }) => {',
      '  await using h = await use(resource(a, r))',
      '  saved = h.value',
      '})',
    ],
    [
      "import { op } from '@better-effect/core';",
      "import { resource } from 'some-lib';",
      'declare const a: unknown;',
      'declare const r: unknown;',
    ],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'the value is copied to a variable declared outside the block',
    [
      'let saved',
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  saved = conn.value',
      '})',
    ],
    [[4, 11, 'conn.value']],
  ),
  invalid1(
    'the value is stored on a longer-lived object',
    [
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  registry.current = conn.value',
      '})',
    ],
    [[3, 22, 'conn.value']],
  ),
  invalid1(
    'the value is stored on this',
    [
      'class Client {',
      '  start() {',
      '    return op()(async ({ use }) => {',
      '      await using conn = await use(resource(openConn, closeConn))',
      '      this.conn = conn.value',
      '    })',
      '  }',
      '}',
    ],
    [[5, 19, 'conn.value']],
  ),
  invalid1(
    'the value is returned from the function that owns the handle',
    [
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  return conn.value',
      '})',
    ],
    [[3, 10, 'conn.value']],
  ),
  invalid1(
    'a return in a nested block of the owning function is still an escape',
    [
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  if (await ready(conn.value)) {',
      '    return conn.value',
      '  }',
      '  return undefined',
      '})',
    ],
    [[4, 12, 'conn.value']],
  ),
  invalid1(
    'a lease from a pool follows the same rule',
    [
      'const conns = pool({ size: 4 })',
      'let kept',
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  kept = lease.value',
      '})',
    ],
    [[5, 10, 'lease.value']],
  ),
  invalid1(
    'the value read through a string key and a context use is the same property',
    [
      'let saved',
      'op()(async (ctx) => {',
      '  await using conn = await ctx.use(resource(openConn, closeConn))',
      "  saved = conn['value']",
      '})',
    ],
    [[4, 11, "conn['value']"]],
  ),
  invalid1(
    'applying the rule twice changes nothing and reports the same position',
    [
      'let cached',
      'op()(async ({ use }) => {',
      '  await using db = await use(resource(openConn, closeConn))',
      '  cached = db.value',
      '})',
    ],
    [[4, 12, 'db.value']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    [
      'let global',
      'op()(async ({ use }) => {',
      '  await using sock = await use(resource(openConn, closeConn))',
      '  global = sock.value',
      '})',
    ],
    [[4, 12, 'sock.value']],
  ),
];

runRuleCases(NAME, noEscapingLeaseValueRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-escaping-lease-value options', () => {
  it('[no-escaping-lease-value] takes no options', () => {
    expect(acceptsOptions(NAME, noEscapingLeaseValueRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noEscapingLeaseValueRule, [{ any: true }])).toBe(false);
  });
});
