import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import {
  DEFAULT_NETWORK_CALLS,
  noInstantNetworkRetryRule,
} from '../../src/rules/no-instant-network-retry.ts';

// The rule is syntax-subset and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import line (stated in the Background); every case prepends it (`head`) and the
// positions below are the feature's positions shifted by the head length. The option scenario runs through the
// ESLint `Linter` (`support/options.ts`). No typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { airlock, op, retry } from '@better-effect/core';"];

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[no-instant-network-retry] ${name}`, code: lines(...head, ...body) };
}

function invalid1(
  name: string,
  body: readonly string[],
  at: readonly (readonly [number, number])[],
  extra: { readonly head?: readonly string[]; readonly options?: unknown[] } = {},
): InvalidCase {
  const head = extra.head ?? HEAD;
  return {
    name: `[no-instant-network-retry] ${name}`,
    code: lines(...head, ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
    errors: at.map(([line, column]) => reportAt('instantNetworkRetry', head.length + line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  valid1('retry with a delay is valid', [
    'const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, delay: 250 })',
  ]),
  valid1('retry with a policy is valid', [
    'const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, policy })',
  ]),
  valid1('retry of a pure computation op is valid', [
    'const compute = op()(async () => heavyMath(7))',
    'const r = retry(compute, { times: 3 })',
  ]),
  valid1('an options identifier or a spread is valid, the rule cannot know', [
    'const a = retry(airlock({ classify })(() => fetch(url)), options)',
    'const b = retry(airlock({ classify })(() => fetch(url)), { times: 2, ...waits })',
  ]),
  valid1(
    'a target defined in another file is not followed',
    ['const r = retry(loadRemote, { times: 3 })'],
    [HEAD[0] ?? '', "import { loadRemote } from './remote.ts';"],
  ),
  valid1(
    'a retry function from another library is valid',
    ['const r = retry(() => fetch(url), { retries: 3 })'],
    ["import { retry } from 'p-retry';"],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'retry of an inline airlock around fetch without a delay',
    ['const r = retry(airlock({ classify })((signal) => fetch(url, { signal })), { times: 3 })'],
    [[1, 11]],
  ),
  invalid1(
    'retry with no options at all',
    ['const pg = airlock({ classify })', 'const r = retry(pg((signal) => query(signal)))'],
    [[2, 11]],
  ),
  invalid1(
    'an op bound in the same file whose body calls fetch',
    [
      'const fetchUser = op()(async ({ signal }) => {',
      '  const res = await fetch(url, { signal })',
      '  return res.json()',
      '})',
      'const r = retry(fetchUser, { times: 2 })',
    ],
    [[5, 11]],
  ),
  invalid1(
    'a call of an op factory whose body sends an SDK command',
    [
      'const loadItem = (id: string) => op()(async ({ signal }) => client.send(cmd(id), { abortSignal: signal }))',
      "const r = retry(loadItem('a'), { times: 2 })",
    ],
    [[2, 11]],
  ),
  invalid1(
    'an inline op that calls http.request',
    ['const r = retry(op()(async () => http.request(opts)), { times: 2 })'],
    [[1, 11]],
  ),
  invalid1(
    'delay zero is still an instant retry',
    ['const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, delay: 0 })'],
    [[1, 11]],
  ),
  invalid1(
    'the networkCalls option replaces the default function names',
    [
      'const a = retry(op()(async () => db.query(sql)), { times: 2 })',
      'const b = retry(op()(async () => fetch(url)), { times: 2 })',
    ],
    [[1, 11]],
    { options: [{ networkCalls: ['query'] }] },
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    ['const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3 })'],
    [[1, 11]],
  ),
];

runRuleCases(
  'no-instant-network-retry',
  noInstantNetworkRetryRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-instant-network-retry options', () => {
  it('[no-instant-network-retry] the exported default lists the documented network calls', () => {
    expect(DEFAULT_NETWORK_CALLS).toStrictEqual(['fetch', 'send', 'request']);
  });

  it('[no-instant-network-retry] a valid option value is accepted', () => {
    expect(
      acceptsOptions('no-instant-network-retry', noInstantNetworkRetryRule, [
        { networkCalls: ['query'] },
      ]),
    ).toBe(true);
  });

  it('[no-instant-network-retry] an invalid option value is rejected by the schema', () => {
    expect(
      acceptsOptions('no-instant-network-retry', noInstantNetworkRetryRule, [
        { networkCalls: 'fetch' },
      ]),
    ).toBe(false);
  });
});
