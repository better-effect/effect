import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import {
  DEFAULT_AIRLOCK_DIRS,
  DEFAULT_ALLOW,
  noRawThrowingCallRule,
} from '../../src/rules/no-raw-throwing-call.ts';

// The rule is syntax-subset and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import lines (stated in the Background and in the Given steps); every case
// prepends them (`head`) and the positions below are the feature's positions shifted by the head length.
// No typed table. The schema scenario runs through the ESLint `Linter` (`support/options.ts`).
const lines = (...rows: string[]): string => rows.join('\n');

const OP = "import { airlock, op } from '@better-effect/core';";
const CLIENT = "import { client } from '@aws-sdk/client-dynamodb';";
const DB = "import { db } from 'kysely-app';";

function valid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  options?: unknown[],
): ValidCase {
  return {
    name: `[no-raw-throwing-call] ${name}`,
    code: lines(...head, ...body),
    ...(options === undefined ? {} : { options }),
  };
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: ReadonlyArray<readonly [number, number]>,
  options?: unknown[],
): InvalidCase {
  return {
    name: `[no-raw-throwing-call] ${name}`,
    code: lines(...head, ...body),
    ...(options === undefined ? {} : { options }),
    errors: errors.map(([line, column]) => reportAt('rawThrowingCall', head.length + line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  valid1(
    'the same call inside an inline airlock callback is valid',
    [OP, CLIENT],
    [
      'op()(async ({ use }) => {',
      '  const out = await use(',
      '    airlock({ classify: toAwsError })((signal) => client.send(cmd, { abortSignal: signal })),',
      '  )',
      '  return out',
      '})',
    ],
  ),
  valid1(
    'the callback of an airlock bound in the same file is valid',
    [OP, CLIENT],
    [
      'const dynamo = airlock({ classify: toAwsError })',
      'op()(async ({ use }) => {',
      '  return await use(dynamo((signal) => client.send(cmd, { abortSignal: signal })))',
      '})',
    ],
  ),
  valid1(
    'a call of an airlock imported from the airlocks folder is valid',
    [OP, "import { pg } from '../airlocks/pg.ts';", DB],
    [
      'op()(async ({ use }) => {',
      "  return await use(pg((signal) => db.insertInto('users').values(u).execute()))",
      '})',
    ],
  ),
  valid1(
    'an airlock behind a path alias is recognised by the airlockDirs directory name',
    [OP, "import { pg } from '@app/airlocks/pg';", DB],
    [
      'op()(async ({ use }) => {',
      "  return await use(pg(() => db.insertInto('users').values(u).execute()))",
      '})',
    ],
  ),
  valid1(
    'a function of own code (relative module or own alias) is valid',
    [OP, "import { loadUser } from './users.ts';", "import { format } from '#lib/format';"],
    ['op()(async () => {', '  await loadUser(id)', '  await format(x)', '})'],
  ),
  valid1(
    'Node builtins, better-effect and effect modules are not third party for this rule',
    [OP, "import { readFile } from 'node:fs/promises';", "import fs from 'fs';"],
    ['op()(async () => {', '  await readFile(path)', '  await fs.promises.readFile(path)', '})'],
  ),
  valid1(
    'the allow option exempts a package',
    [OP, CLIENT],
    ['op()(async () => {', '  await client.send(cmd)', '})'],
    [{ allow: ['@aws-sdk/client-dynamodb'] }],
  ),
  valid1(
    'a third-party call outside an op body is valid',
    [OP, CLIENT],
    ['export async function main() {', '  await client.send(cmd)', '}'],
  ),
  valid1(
    'awaiting a value that is not a call is valid',
    [OP, CLIENT, 'declare const deps: { client: { send(c: unknown): Promise<void> } };'],
    ['op()(async () => {', '  await pending', '  await deps.client.send(cmd)', '})'],
  ),
  valid1(
    'an op that is not from better-effect is not an op body',
    ["import { op } from 'some-other-lib';", CLIENT],
    ['op()(async () => {', '  await client.send(cmd)', '})'],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'an awaited SDK call inside an op body',
    [OP, CLIENT],
    ['op()(async () => {', '  const out = await client.send(cmd)', '  return out', '})'],
    [[2, 21]],
  ),
  invalid1(
    'a query-builder chain is one report at the chain start',
    [OP, DB],
    ['op()(async () => {', '  return await db.select().from(users)', '})'],
    [[2, 16]],
  ),
  invalid1(
    'namespace and default imports count as third party',
    [OP, "import * as s3 from '@aws-sdk/client-s3';", "import got from 'got';"],
    [
      'op()(async () => {',
      '  await s3.putObject(input)',
      "  await got('https://example.test')",
      '})',
    ],
    [
      [2, 9],
      [3, 9],
    ],
  ),
  invalid1(
    'a call in a nested function of the op body is still inside the op',
    [OP, CLIENT],
    [
      'op()(async () => {',
      '  await Promise.all(ids.map(async (id) => await client.send(cmd(id))))',
      '})',
    ],
    [[2, 49]],
  ),
  invalid1(
    'the airlockDirs option replaces the default folder name',
    [OP, "import { pg } from '@app/airlocks/pg';", DB],
    [
      'op()(async ({ use }) => {',
      "  return await use(pg(() => db.insertInto('users').values(u).execute()))",
      '})',
    ],
    [[2, 29]],
    [{ airlockDirs: ['gateways'] }],
  ),
  invalid1(
    'allow matches the package of a subpath import and nothing else',
    [OP, "import { z } from 'zod/v4';", CLIENT],
    ['op()(async () => {', '  await z.parseAsync(input)', '  await client.send(cmd)', '})'],
    [[3, 9]],
    [{ allow: ['zod'] }],
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    [OP, CLIENT],
    ['op()(async () => {', '  await client.send(cmd)', '})'],
    [[2, 9]],
  ),
];

runRuleCases(
  'no-raw-throwing-call',
  noRawThrowingCallRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-raw-throwing-call options', () => {
  it('[no-raw-throwing-call] the exported defaults are the documented ones', () => {
    expect(DEFAULT_ALLOW).toStrictEqual([]);
    expect(DEFAULT_AIRLOCK_DIRS).toStrictEqual(['airlocks']);
  });

  it('[no-raw-throwing-call] valid option values are accepted', () => {
    expect(
      acceptsOptions('no-raw-throwing-call', noRawThrowingCallRule, [
        { allow: ['zod'], airlockDirs: ['gateways'] },
      ]),
    ).toBe(true);
  });

  it('[no-raw-throwing-call] an invalid option value is rejected by the schema', () => {
    expect(
      acceptsOptions('no-raw-throwing-call', noRawThrowingCallRule, [
        { allow: '@aws-sdk/client-dynamodb' },
      ]),
    ).toBe(false);
  });

  it('[no-raw-throwing-call] an unknown option key is rejected by the schema', () => {
    expect(acceptsOptions('no-raw-throwing-call', noRawThrowingCallRule, [{ unknown: true }])).toBe(
      false,
    );
  });
});
