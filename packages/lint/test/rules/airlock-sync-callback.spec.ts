import { cwd } from 'node:process';
import { expect, it } from '@rstest/core';
import { rowOf } from '../../src/catalogue.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { noPromiseAllInOpRule } from '../../src/rules/no-promise-all-in-op.ts';
import { noRawLibraryCallRule } from '../../src/rules/no-raw-library-call.ts';
import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, RunOptions } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { checkFixFormat } from '../support/catalogue-fix-format.ts';
import { missing } from '../support/forward-signal.ts';

const HOSTS: RunOptions = { hosts: ['eslint', 'oxlint'] };
const BORDER_FILE = 'src/airlocks/payments.ts';
const CLIENT_FILE = 'src/clients/payments.ts';
const TO_UNDEFINED = '() => undefined';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const PARSE = "import { parse } from 'yaml';";

const inOp = (head: string, ...body: readonly string[]): string =>
  lines(head, PARSE, 'export const load = op()(async () => {', ...body, '});');

const unwrapping = (door: string): string =>
  lines(
    "import { airlockSync, unwrap } from '@better-effect/core';",
    'declare const last: never;',
    `export const total = ${door};`,
  );

const IN_CALLBACK = unwrapping(`airlockSync(() => unwrap(last), ${TO_UNDEFINED})`);

const reported = (
  name: string,
  code: string,
  call: string,
  messageId: string,
  data?: Record<string, unknown>,
): InvalidCase => {
  const before = code.slice(0, code.indexOf(call)).split('\n');
  const column = (before.at(-1) ?? '').length + 1;
  return { name, code, errors: [reportAt(messageId, before.length, column, data)], output: null };
};

const IN_TO_FAILURE = inOp(
  "import { airlockSync, op } from '@better-effect/core';",
  '  return airlockSync(() => 1, (thrown) => parse(thrown));',
);

const LOCAL_DOOR = inOp(
  "import { op } from '@better-effect/core';",
  '  const airlockSync = (call: () => unknown, toFailure: () => unknown) => call() ?? toFailure();',
  `  return airlockSync(() => parse('x'), ${TO_UNDEFINED});`,
);

const SEND = 'client.send(cmd)';
const SEND_WITH_SIGNAL = 'client.send(cmd, { abortSignal: signal })';
const CANCELLABLE = lines(
  "import { airlockSync, op } from '@better-effect/core';",
  "import { client } from '@aws-sdk/client-dynamodb';",
  'declare const cmd: object;',
  'export const probe = op()(async ({ signal }) => {',
  `  return airlockSync(() => ${SEND}, ${TO_UNDEFINED});`,
  '});',
);
const beforeSend = CANCELLABLE.slice(0, CANCELLABLE.indexOf(SEND)).split('\n');

runRuleCases(
  'no-raw-library-call',
  noRawLibraryCallRule,
  {
    valid: [
      {
        name: '[ASC-01] a third-party call in an airlockSync callback is not reported',
        code: inOp(
          "import { airlockSync, op } from '@better-effect/core';",
          `  return airlockSync(() => parse('x'), ${TO_UNDEFINED});`,
        ),
      },
      {
        name: '[ASC-02] a renamed airlockSync is followed',
        code: inOp(
          "import { airlockSync as door, op } from '@better-effect/core';",
          `  return door(() => parse('x'), ${TO_UNDEFINED});`,
        ),
      },
      {
        name: '[ASC-03] airlockSync of a namespace import is followed',
        code: inOp(
          lines(
            "import { op } from '@better-effect/core';",
            "import * as core from '@better-effect/core';",
          ),
          `  return core.airlockSync(() => parse('x'), ${TO_UNDEFINED});`,
        ),
      },
      {
        name: '[ASC-14] a cancellable third-party call in an airlockSync callback is left to forward-signal',
        code: CANCELLABLE,
      },
    ],
    invalid: [
      reported(
        '[ASC-04][regression] a third-party call in toFailure is still reported',
        IN_TO_FAILURE,
        'parse(thrown)',
        'rawLibraryCall',
      ),
      reported(
        '[ASC-05][regression] a local function named airlockSync is not the door',
        LOCAL_DOOR,
        "parse('x')",
        'rawLibraryCall',
      ),
    ],
  },
  HOSTS,
);

runRuleCases(
  'unwrap-at-edges',
  unwrapAtEdgesRule,
  {
    valid: [
      {
        name: '[ASC-06][regression] unwrap in an airlockSync callback in a border folder is fine',
        code: IN_CALLBACK,
        filename: BORDER_FILE,
      },
      {
        name: '[ASC-07][regression] unwrap in toFailure is not judged',
        code: unwrapping('airlockSync(() => 1, () => unwrap(last))'),
        filename: CLIENT_FILE,
      },
    ],
    invalid: [
      {
        ...reported(
          '[ASC-08] unwrap in an airlockSync callback outside a border folder is reported',
          IN_CALLBACK,
          'unwrap(last)',
          'unwrapInAirlock',
          { door: 'airlockSync' },
        ),
        filename: CLIENT_FILE,
      },
      {
        ...reported(
          '[ASC-09] with anywhere, unwrap in an airlockSync callback is reported as in that callback',
          IN_CALLBACK,
          'unwrap(last)',
          'unwrapInAirlock',
          { door: 'airlockSync' },
        ),
        filename: CLIENT_FILE,
        options: [{ anywhere: true }],
      },
    ],
  },
  { ...HOSTS, cwd: cwd() },
);

runRuleCases(
  'no-promise-all-in-op',
  noPromiseAllInOpRule,
  {
    valid: [],
    invalid: [
      reported(
        '[ASC-10][regression] Promise.all in an airlockSync callback of an op is still reported',
        lines(
          "import { airlockSync, op } from '@better-effect/core';",
          'declare const first: Promise<number>;',
          'declare const second: Promise<number>;',
          'export const main = op()(async () => {',
          `  return airlockSync(() => Promise.all([first, second]), ${TO_UNDEFINED});`,
          '});',
        ),
        'Promise.all([first, second])',
        'promiseCombinator',
      ),
    ],
  },
  HOSTS,
);

runRuleCases(
  'forward-signal',
  forwardSignalRule,
  {
    valid: [
      {
        name: '[ASC-11][regression] an airlockSync callback outside an op gets no signal to forward',
        code: lines(
          "import { airlockSync } from '@better-effect/core';",
          `export const ping = (url: string) => airlockSync(() => fetch(url), ${TO_UNDEFINED});`,
        ),
      },
    ],
    invalid: [
      {
        name: '[ASC-13] a cancellable third-party call in an airlockSync callback of an op needs the signal',
        code: CANCELLABLE,
        errors: [
          missing(
            beforeSend.length,
            (beforeSend.at(-1) ?? '').length + 1,
            CANCELLABLE.replace(SEND, SEND_WITH_SIGNAL),
            'send',
          ),
        ],
        output: null,
      },
    ],
  },
  HOSTS,
);

it('[ASC-12][regression] the goal of airlock-at-edges names both doors and its messages name airlockSync', () => {
  const row = rowOf('airlock-at-edges');
  const door = '`airlockSync';
  expect(row?.goal).toBe(
    '`airlock` and `airlockSync` are called only in a border folder (`airlocks/**`) or the kernel (DL-196, DL-278)',
  );
  expect(row?.messages['airlockOutsideEdge']?.what).toContain(door);
  expect(row?.messages['borderConfigUnreadable']?.what).toContain(door);
});

it('[ASC-15] the fix of airlockOutsideEdge gives one action', () => {
  const rows = [rowOf('airlock-at-edges')].filter((row) => row !== undefined);
  expect(rows).toHaveLength(1);
  expect(checkFixFormat(rows, new Map<string, ReadonlySet<string>>())).toStrictEqual([]);
});
