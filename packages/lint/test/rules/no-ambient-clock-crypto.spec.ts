import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noAmbientClockRule } from '../../src/rules/no-ambient-clock.ts';

const NAME = 'no-ambient-clock';
const UUID = 'ambientUUID';
const BYTES = 'ambientRandomBytes';
const FIRST_CALL_LINE = 3;

type Call = readonly [text: string, messageId: string];

const opWith = (imports: readonly string[], calls: readonly string[]): string =>
  [
    "import { op } from '@better-effect/core';",
    ...imports,
    'export const make = op()(async ({ deps }) => {',
    ...calls.map((call) => `  ${call};`),
    '});',
  ].join('\n');

const reported = (
  name: string,
  imports: readonly string[],
  calls: readonly Call[],
  options: unknown[] = [],
): InvalidCase => ({
  name,
  code: opWith(
    imports,
    calls.map(([text]) => text),
  ),
  errors: calls.map(([, messageId], index) =>
    reportAt(messageId, imports.length + FIRST_CALL_LINE + index, 3),
  ),
  output: null,
  options,
});

const silent = (name: string, code: string, options: unknown[] = []): ValidCase => ({
  name,
  code,
  options,
});

const invalid: InvalidCase[] = [
  reported(
    '[ACR-01] the global crypto calls each get their own message',
    [],
    [
      ['crypto.randomUUID()', UUID],
      ['crypto.getRandomValues(new Uint8Array(16))', BYTES],
    ],
  ),
  reported(
    '[ACR-02] a call through globalThis, self and an optional chain is the same call',
    [],
    [
      ['globalThis.crypto.randomUUID()', UUID],
      ['self.crypto.getRandomValues(new Uint8Array(16))', BYTES],
      ['crypto?.randomUUID()', UUID],
    ],
  ),
  reported(
    '[ACR-03] the named imports of node:crypto are reported, with an alias too',
    ["import { randomUUID, getRandomValues as fill } from 'node:crypto';"],
    [
      ['randomUUID()', UUID],
      ['fill(new Uint8Array(16))', BYTES],
    ],
  ),
  reported(
    '[ACR-04] the namespace, default and webcrypto imports are reported',
    [
      "import * as all from 'node:crypto';",
      "import nodeCrypto from 'crypto';",
      "import { webcrypto } from 'node:crypto';",
    ],
    [
      ['all.randomUUID()', UUID],
      ['nodeCrypto.getRandomValues(new Uint8Array(16))', BYTES],
      ['webcrypto.randomUUID()', UUID],
    ],
  ),
  reported(
    '[ACR-05] the sources option can name one crypto call',
    [],
    [['crypto.randomUUID()', UUID]],
    [{ sources: ['crypto.randomUUID'] }],
  ),
];

const valid: ValidCase[] = [
  silent(
    '[ACR-06] [regression] calls on an IdSource dep are valid',
    opWith([], ['deps.ids.randomUUID()', 'deps.ids.randomBytes(16)']),
  ),
  silent(
    '[ACR-07] [regression] a local crypto and a function of another module are valid',
    opWith(
      ["import { randomUUID } from './ids.ts';"],
      ['randomUUID()', '((crypto) => crypto.randomUUID())(deps.ids)'],
    ),
  ),
  silent(
    '[ACR-08] [regression] the calls are valid outside an op',
    'export const id = crypto.randomUUID();',
  ),
  silent(
    '[ACR-09] [regression] another node:crypto function is valid',
    opWith(["import { createHash } from 'node:crypto';"], ["createHash('sha256')"]),
  ),
  silent(
    '[ACR-10] [regression] a sources list without the crypto names does not report them',
    opWith([], ['crypto.randomUUID()']),
    [{ sources: ['Date.now'] }],
  ),
];

runRuleCases(NAME, noAmbientClockRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-ambient-clock crypto sources', () => {
  it('[ACR-11] the sources option accepts both crypto names', () => {
    expect(
      acceptsOptions(NAME, noAmbientClockRule, [
        { sources: ['crypto.randomUUID', 'crypto.getRandomValues'] },
      ]),
    ).toBe(true);
  });
});
