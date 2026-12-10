import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { DEFAULT_AIRLOCK_DIRS, DEFAULT_ALLOW } from '../../src/rules/no-raw-library-call.ts';
import { rules } from '../../src/rules/index.ts';
import { defineYagniRule } from '../../src/kit/create-rule.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';

const ID = 'no-raw-library-call';

const MISSING_RULE: YagniRule = defineYagniRule({
  name: ID,
  meta: {
    type: 'problem',
    schema: false,
    messages: { missing: 'the rule no-raw-library-call is not registered' },
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(node) {
      context.report({ node, messageId: 'missing' });
    },
  }),
});

const subject = rules[ID] ?? MISSING_RULE;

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
    name: `[no-raw-library-call] ${name}`,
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
    name: `[no-raw-library-call] ${name}`,
    code: lines(...head, ...body),
    ...(options === undefined ? {} : { options }),
    errors: errors.map(([line, column]) => reportAt('rawLibraryCall', head.length + line, column)),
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

runRuleCases(ID, subject, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

interface Probe {
  readonly label: string;
  readonly from: string;
  readonly names: string;
  readonly call: string;
  readonly before?: readonly string[];
  readonly typeParameters?: string;
}

const sync = (label: string, call: string): Probe => ({
  label,
  from: 'sync-helpers',
  names: call.slice(0, call.indexOf('(')),
  call,
});

const loose = (label: string, call: string): Probe => ({
  label,
  from: 'loose-lib',
  names: call.slice(0, call.search(/[(<]/u)),
  call,
});

const typedAs = (label: string, type: string, before?: readonly string[]): Probe => ({
  ...loose(label, `generic<${type}>()`),
  ...(before === undefined ? {} : { before }),
});

const inside = (probe: Probe, typeParameters: string): Probe => ({ ...probe, typeParameters });

const SKIPPED: readonly Probe[] = [
  sync('a string result', "pick(input, 'key')"),
  sync('a number result', 'count()'),
  sync('a boolean result', 'flag()'),
  sync('a bigint result', 'big()'),
  sync('a void result', 'nothing()'),
  sync('a null or undefined result', 'maybeNull()'),
  sync('an enum with literal members', 'mode()'),
  sync('a branded string', 'branded()'),
  sync('a type that declares then as never', 'locked()'),
  sync('a union of string literals', 'side()'),
  typedAs('a symbol', 'symbol'),
  typedAs('null', 'null'),
  typedAs('undefined', 'undefined'),
  typedAs('a number literal', '42'),
  typedAs('a boolean literal', 'true'),
  typedAs('a union of primitives', 'string | number'),
  typedAs('a union of a bigint, undefined and null', 'bigint | undefined | null'),
  typedAs('an alias of a string', 'Name', ['type Name = string;']),
  typedAs('a number that declares then as never', 'number & { then: never }'),
  typedAs('an optional then that is never', '{ then?: never }'),
  loose('a string with an optional then that is never', 'hollow()'),
  typedAs('an optional never through an alias', '{ then?: Never }', ['type Never = never;']),
];

const REMAP = 'type Remap<T> = { [K in keyof T]: () => void };';

const REPORTED: readonly Probe[] = [
  { label: 'a promise', from: 'http-lib', names: 'get', call: 'get(url)' },
  { label: 'a string or a promise-like', from: 'http-lib', names: 'maybe', call: 'maybe(url)' },
  loose('unknown', 'read()'),
  loose('never', 'never()'),
  typedAs('any', 'any'),
  loose('an optional then method', 'later()'),
  typedAs('a then that is a string', '{ then: string }'),
  typedAs('an optional then that is undefined', '{ then?: undefined }'),
  typedAs('an optional then from a mapped type', "Partial<Record<'then', never>>"),
  typedAs('[regression] a then method that returns never', '{ then(): never }'),
  typedAs('[regression] an optional then method that returns never', '{ then?(): never }'),
  typedAs('[regression] a mapped never that became a method', 'Remap<{ then: never }>', [REMAP]),
  typedAs('[regression] a mapped optional never that became a method', 'Remap<{ then?: never }>', [
    REMAP,
  ]),
  typedAs(
    '[regression] a string with a then method that returns never',
    'string & { then(): never }',
  ),
  loose('object', 'build()'),
  loose('an empty object type', 'empty()'),
  loose('the global Object', 'global()'),
  loose('an object with a property', 'shape()'),
  loose('an array', 'list()'),
  loose('a record', 'table()'),
  loose('an object with a callable string index', 'proxy()'),
  loose('an object with a template-literal index key', 'patterned()'),
  inside(typedAs('a type parameter', 'T'), 'T'),
  inside(loose('a constrained type parameter', 'bounded<T>()'), 'T extends string'),
  inside(loose('an unresolved conditional type', 'branch<T>()'), 'T'),
  loose('a union with an object member', 'mixed()'),
  typedAs('a unique symbol', 'typeof key', ['declare const key: unique symbol;']),
  typedAs('a template-literal string type', '`id-${string}`'),
  loose('a string that shows a then', 'trapped()'),
  loose('a number that is also a promise', 'promised()'),
  loose('two objects of which one has a then method', 'crossed()'),
  loose('a string with a callable record', 'indexed()'),
  inside(loose('a type parameter and a string', 'tagged<T>()'), 'T'),
  loose('an enum without literal values', 'loose()'),
];

function sourceOf(probe: Probe): string {
  const body = ['op()(async () => {', `  await ${probe.call};`, '});'];
  const wrapped =
    probe.typeParameters === undefined
      ? body
      : [`export function load<${probe.typeParameters}>() {`, `  return ${body.join('\n')}`, '}'];
  return lines(
    OP,
    `import { ${probe.names} } from '${probe.from}';`,
    ...(probe.before ?? []),
    ...wrapped,
  );
}

const reported = (name: string, code: string): InvalidCase => ({
  name: `[no-raw-library-call] ${name}`,
  code,
  errors: [report('rawLibraryCall')],
  output: null,
});

const COUNT = "import { count } from 'sync-helpers';";

const CONSUMED: ReadonlyArray<readonly [label: string, body: string]> = [
  ['returned', 'op()(async () => {\n  return count();\n});'],
  ['an arrow body', 'op()(async () => count());'],
];

runRuleCases(
  `${ID}-typed`,
  subject,
  {
    valid: [
      ...SKIPPED.map((probe) => ({
        name: `[no-raw-library-call] typed: ${probe.label} is skipped`,
        code: sourceOf(probe),
      })),
      ...CONSUMED.map(([label, body]) => ({
        name: `[no-raw-library-call] typed: a number result that is ${label} is skipped`,
        code: lines(OP, COUNT, body),
      })),
    ],
    invalid: REPORTED.map((probe) =>
      reported(`typed: ${probe.label} is reported`, sourceOf(probe)),
    ),
  },
  { hosts: ['eslint'], typed: true },
);

runRuleCases(
  `${ID}-without-types`,
  subject,
  {
    valid: [],
    invalid: [
      ...[...SKIPPED, ...REPORTED].map((probe) =>
        reported(`without types: ${probe.label} is reported`, sourceOf(probe)),
      ),
      ...CONSUMED.map(([label, body]) =>
        reported(
          `without types: a number result that is ${label} is reported`,
          lines(OP, COUNT, body),
        ),
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

function registered(): YagniRule {
  const rule = rules[ID];
  expect(rule).toBeDefined();
  return rule ?? MISSING_RULE;
}

describe('no-raw-library-call options', () => {
  it('[no-raw-library-call] the exported defaults are the documented ones', () => {
    expect(DEFAULT_ALLOW).toStrictEqual([]);
    expect(DEFAULT_AIRLOCK_DIRS).toStrictEqual(['airlocks']);
  });

  it('[no-raw-library-call] valid option values are accepted', () => {
    expect(acceptsOptions(ID, registered(), [{ allow: ['zod'], airlockDirs: ['gateways'] }])).toBe(
      true,
    );
  });

  it('[no-raw-library-call] an invalid option value is rejected by the schema', () => {
    expect(acceptsOptions(ID, registered(), [{ allow: '@aws-sdk/client-dynamodb' }])).toBe(false);
  });

  it('[no-raw-library-call] an unknown option key is rejected by the schema', () => {
    expect(acceptsOptions(ID, registered(), [{ unknown: true }])).toBe(false);
  });
});
