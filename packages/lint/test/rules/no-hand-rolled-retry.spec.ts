import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { messagesOf } from '../../src/catalogue.ts';
import { noHandRolledRetryRule } from '../../src/rules/no-hand-rolled-retry.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-hand-rolled-retry';
const DECLS = [
  'declare const load: (value?: unknown) => unknown;',
  'declare const resolve: (root: string) => unknown;',
  'declare const parse: (line: string) => unknown;',
  'declare const roots: string[];',
  'declare const items: string[];',
  'declare const lines: string[];',
  'declare const log: (value: unknown) => void;',
  'declare const n: number;',
  'declare const max: number;',
  'declare const end: number;',
  'declare const ready: boolean;',
  'declare const work: () => void;',
  'declare const retryOnError: unknown;',
];
const RETRY = "import { retry } from '@better-effect/schedule';";
const CORE = "import { op } from '@better-effect/core';";
const HEAD = DECLS;

type Hit = readonly [line: number, column: number, covering: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
  messageId: string,
): ExpectedReport[] {
  return hits.map(([line, column, covering]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      panic(new Error(`bad position ${String(line)}:${String(column)} "${covering}"`));
    }
    return { messageId, line: head.length + line, column };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  messageId: string,
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits, messageId),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const RETRY_ID = 'handRolledRetry';
const SLEEP_ID = 'handRolledSleep';

const valid: ValidCase[] = [
  valid1('[HRR-21][regression] a catch that always throws is not a retry', [
    'for (let i = 0; i < 3; i++) {',
    '  try { load() } catch (e) { throw e }',
    '}',
  ]),
  valid1('[HRR-22][regression] a try with no call is not a retry', [
    'for (let i = 0; i < 3; i++) {',
    '  try { const x = 1 } catch { continue }',
    '}',
  ]),
  valid1('[HRR-23][regression] a try with only finally is not a retry', [
    'for (let i = 0; i < 3; i++) {',
    '  try { load() } finally { work() }',
    '}',
  ]),
  valid1('[HRR-24][regression] a call that reads a for-of name is a walk, not a retry', [
    'for (const root of roots) {',
    '  try { resolve(root) } catch { continue }',
    '}',
  ]),
  valid1('[HRR-25][regression] a kind other than ok is not a retry', [
    'for (;;) {',
    '  const r = await load()',
    "  if (r.kind === 'timeout') break",
    '}',
  ]),
  valid1('[HRR-26][regression] a kind check with no bound call result is not a retry', [
    'for (;;) {',
    "  if (ready.kind === 'ok') break",
    '}',
  ]),
  valid1('[HRR-27][regression] a kind-ok call that reads a loop name is a walk', [
    'for (const item of items) {',
    '  const r = await load(item)',
    "  if (r.kind === 'ok') return r",
    '}',
  ]),
  valid1('[HRR-28][regression] Atomics.waitAsync is not a blocking wait', [
    'void Atomics.waitAsync(new Int32Array(new SharedArrayBuffer(4)), 0, 0)',
  ]),
  valid1('[HRR-29][regression] setTimeout with another callback is not a sleep', [
    'void new Promise((resolve) => { setTimeout(() => { work() }, 250); void resolve })',
  ]),
  valid1('[HRR-30][regression] a Promise that never calls setTimeout is not a sleep', [
    'void new Promise((resolve) => { resolve() })',
  ]),
  valid1('[HRR-31][regression] a clock loop with a body is not a busy wait', [
    'while (Date.now() < end) { work() }',
  ]),
  valid1('[HRR-32][regression] an empty loop with no clock call is not a busy wait', [
    'while (ready) {}',
  ]),
  valid1(
    '[HRR-33][regression] retry and sleep from the libraries are not reported',
    ['retry(load, { times: 3, retryOnError })', 'op()(async ({ sleep }) => { await sleep(250) })'],
    [RETRY, CORE, ...DECLS],
  ),
  valid1(
    '[HRR-34][regression] ctx.sleep and a destructured sleep are not reported',
    [
      'op()(async (ctx) => { await ctx.sleep(250) })',
      'op()(async ({ sleep }) => { await sleep(10) })',
    ],
    [CORE, ...DECLS],
  ),
  valid1('[HRR-35][regression] a name that only looks like a clock is not a wait', [
    'const now = { wait: () => {} }',
    'now.wait()',
  ]),
  valid1('[HRR-36][regression] a local Atomics binding is not the host wait', [
    'const Atomics = { wait: () => {} }',
    'Atomics.wait()',
  ]),
  valid1('[HRR-37][regression] a local Promise binding is not the host wait', [
    'class Promise { constructor(run: unknown) { void run } }',
    'new Promise((resolve: () => void) => { setTimeout(resolve, 0) })',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    '[HRR-01] a for try/catch whose catch continues is a retry',
    ['for (let i = 0; i < 3; i++) {', '  try { load() } catch { continue }', '}'],
    [[1, 1, 'for (let i = 0; i < 3; i++) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-02] a while try/catch whose last catch statement is an if is a retry',
    [
      'while (true) {',
      '  try { load() } catch (e) {',
      '    log(e)',
      '    if (n >= max) throw e',
      '  }',
      '}',
    ],
    [[1, 1, 'while (true) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-03] a do-while try/catch that falls through is a retry',
    ['do {', '  try { load() } catch { log(n) }', '} while (n < max)'],
    [[1, 1, 'do {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-04] a for-of try/catch whose call reads no loop name is a retry',
    ['for (const _ of roots) {', '  try { load() } catch { continue }', '}'],
    [[1, 1, 'for (const _ of roots) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-05] a for-in try/catch whose call reads no loop name is a retry',
    ['for (const key in items) {', '  try { load() } catch { continue }', '}'],
    [[1, 1, 'for (const key in items) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-06] a loop that returns on kind ok is a retry',
    ['for (;;) {', '  const r = await load()', "  if (r.kind === 'ok') return r", '}'],
    [[1, 1, 'for (;;) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-07] a loop whose not-ok side falls through is a retry',
    ['for (;;) {', '  const r = await load()', "  if (r.kind !== 'ok') { log(r) }", '}'],
    [[1, 1, 'for (;;) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-08] nested matching loops each report once',
    [
      'for (;;) {',
      '  try { load() } catch { continue }',
      '  for (;;) {',
      '    try { load() } catch { continue }',
      '  }',
      '}',
    ],
    [
      [1, 1, 'for (;;) {'],
      [3, 3, 'for (;;) {'],
    ],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-09] a catch that ends in continue is a retry',
    ['for (;;) {', '  try { load() } catch { continue }', '}'],
    [[1, 1, 'for (;;) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-10] a catch that logs and throws only inside an if is a retry',
    [
      'for (;;) {',
      '  try { load() } catch (e) {',
      '    log(e)',
      '    if (n >= max) throw e',
      '  }',
      '}',
    ],
    [[1, 1, 'for (;;) {']],
    RETRY_ID,
  ),
  invalid1(
    '[HRR-11] Atomics.wait is a hand-written sleep',
    ['Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)'],
    [[1, 1, 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-12] new Promise that passes resolve to setTimeout is a sleep',
    ['void new Promise((resolve) => { setTimeout(resolve, 250) })'],
    [[1, 6, 'new Promise((resolve) => { setTimeout(resolve, 250) })']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-13] new Promise that calls resolve from the setTimeout callback is a sleep',
    ['void new Promise((resolve) => { setTimeout(() => { resolve() }, 250) })'],
    [[1, 6, 'new Promise((resolve) => { setTimeout(() => { resolve() }, 250) })']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-14] an empty while on Date.now is a busy wait',
    ['while (Date.now() < end) {}'],
    [[1, 1, 'while (Date.now() < end) {}']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-15] an empty while on performance.now is a busy wait',
    ['while (performance.now() < end) {}'],
    [[1, 1, 'while (performance.now() < end) {}']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-16] an empty while on new Date is a busy wait',
    ['while (new Date() < end) {}'],
    [[1, 1, 'while (new Date() < end) {}']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-17] a wait at the top level is reported',
    ['Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)'],
    [[1, 1, 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-18] a wait in an arrow is reported',
    ['const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)'],
    [[1, 21, 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-19] a wait in a class method is reported',
    [
      'class Timer {',
      '  hold() { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0) }',
      '}',
    ],
    [[2, 12, 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)']],
    SLEEP_ID,
  ),
  invalid1(
    '[HRR-20] a wait inside an op body is reported',
    ['op()(async () => {', '  await new Promise((resolve) => { setTimeout(resolve, 250) })', '})'],
    [[2, 9, 'new Promise((resolve) => { setTimeout(resolve, 250) })']],
    SLEEP_ID,
    [CORE, ...DECLS],
  ),
];

runRuleCases(NAME, noHandRolledRetryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-hand-rolled-retry messages and options', () => {
  it('[HRR-38][regression] the retry message has a Fix line that names retry', () => {
    expect(messagesOf(NAME)[RETRY_ID]).toContain(
      'Fix: Use `retry(op, { times: 3, retryOnError })` from `@better-effect/schedule`',
    );
  });

  it('[HRR-39][regression] the sleep message has a Fix line that names sleep', () => {
    expect(messagesOf(NAME)[SLEEP_ID]).toContain(
      'Fix: Use `await sleep(250)` from the op context: `async ({ sleep }) => { await sleep(250); }`',
    );
  });

  it('[HRR-40][regression] the rule takes no options', () => {
    expect(acceptsOptions(NAME, noHandRolledRetryRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noHandRolledRetryRule, [{}])).toBe(false);
  });
});
