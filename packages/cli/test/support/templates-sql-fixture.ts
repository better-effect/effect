import { ok as assert } from 'node:assert/strict';
import { expect, it } from '@rstest/core';
import { generateModules } from '../../src/generate.ts';
import { sqlTemplate } from '../../src/templates/sql.ts';
import type { GeneratedFile } from '../../src/types.ts';
import { makeProject, linkWorkspace, realPorts, projectInfo } from './project.ts';
import {
  ALL_MODULES,
  moduleId,
  PACKAGES_STYLE,
  tscPath,
  FIXTURE_TIMEOUT_MS,
} from './templates-sql-cases.ts';
import type { Case, Expected } from './templates-sql-cases.ts';
import { ALL_CASES, falseId } from './templates-sql-derived-cases.ts';
import { policyFiles } from './policies.ts';

const PROBE_IMPORTS = String.raw`
import { airlock, isTransient, run } from '@better-effect/core';
import type { Airlock } from '@better-effect/core';
import {
  CommitOutcomeUnknown, ConnectionFailed, ConstraintViolation, DatabaseError, DatabaseTimeout,
  Deadlock, SerializationFailure, UniqueViolation, toDatabaseFailure,
} from './airlocks/sql-failures.ts';
import type { DatabaseFailure } from './airlocks/sql-failures.ts';
import { mysql } from './airlocks/mysql.ts';
import { pg } from './airlocks/pg.ts';
import { sqlite } from './airlocks/sqlite.ts';
import { ROWS } from './rows.ts';
import type { Row } from './rows.ts';

declare const process: { stdout: { write(text: string): void }; exit(code: number): never };
`;

const PROBE_BODY = String.raw`
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

function report(id: string, input: unknown, failure: DatabaseFailure) {
  return {
    id,
    name: failure.name,
    message: failure.message,
    code: failure.code,
    constraint: Reflect.get(failure, 'constraint') as unknown,
    kind: Reflect.get(failure, 'kind') as unknown,
    causeSame: failure.cause === input,
    isError: failure instanceof Error,
    transient: isTransient(failure),
    json: JSON.parse(JSON.stringify(failure)) as unknown,
  };
}

function errorOf(row: Row): unknown {
  if (row.as !== 'error') return row.fields;
  return Object.assign(new Error(text(row.fields['message']) ?? ''), row.fields);
}

const rows = ROWS.map((row) => {
  const input = errorOf(row);
  const failure = row.commitSent === undefined
    ? toDatabaseFailure(input)
    : toDatabaseFailure(input, { commitSent: row.commitSent });
  const inner = typeof input === 'object' && input !== null ? Reflect.get(input, 'cause') : undefined;
  return { ...report(row.id, input, failure), causeInner: inner !== undefined && failure.cause === inner };
});

let getterRuns = 0;
const withGetter = {};
Object.defineProperty(withGetter, 'code', {
  enumerable: true,
  get() { getterRuns += 1; throw new Error('getter ran'); },
});
const hostile: object = new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap ran'); } }));
const frozen = Object.freeze({ code: '23505', message: 'duplicate', constraint: 'users_email_key' });
const specialInputs: ReadonlyArray<readonly [string, unknown]> = [
  ['null', null], ['undefined', undefined], ['string', 'boom'], ['number', 42],
  ['throwing-getter', withGetter], ['hostile-proxy', hostile], ['frozen-pg', frozen],
];
const specials = specialInputs.map(([id, input]) => report(id, input, toDatabaseFailure(input)));

const NODE_SQLITE: string = 'node:sqlite';
interface SqliteModule { readonly DatabaseSync: new (path: string) => { exec(sql: string): void } }
const sqliteModule = (await import(NODE_SQLITE)) as SqliteModule;
const database = new sqliteModule.DatabaseSync(':memory:');
database.exec('create table users (email text unique)');
database.exec("insert into users values ('a@b.c')");
let thrown: unknown;
try { database.exec("insert into users values ('a@b.c')"); } catch (error) { thrown = error; }
const nodeSqlite = report('node:sqlite', thrown, toDatabaseFailure(thrown));

const transient = Object.fromEntries([
  new UniqueViolation({ cause: 0 }),
  new ConstraintViolation({ cause: 0, kind: 'other' }),
  new Deadlock({ cause: 0 }),
  new SerializationFailure({ cause: 0 }),
  new DatabaseTimeout({ cause: 0 }),
  new ConnectionFailed({ cause: 0 }),
  new CommitOutcomeUnknown({ cause: 0 }),
  new DatabaseError({ cause: 0 }),
].map((failure) => [failure.name, isTransient(failure)]));

async function attempts(guarded: Airlock<DatabaseFailure>, error: unknown) {
  let calls = 0;
  const waits: number[] = [];
  const clock = {
    now: () => 0,
    sleep: async (ms: number): Promise<void> => { waits.push(ms); },
  };
  const outcome = await run(guarded(() => { calls += 1; return Promise.reject(error); }), {}, { clock, random: () => 1 });
  return { calls, waits, kind: outcome.kind, name: outcome.kind === 'failure' ? outcome.error.name : undefined };
}

const pgLost = { code: '08006', message: 'connection lost' };
const pgDeadlock = { code: '40P01', message: 'deadlock detected' };
const mysqlLost = { errno: 2013, sqlState: '08S01', sqlMessage: 'lost', message: 'lost' };
const mysqlDeadlock = { errno: 1213, sqlState: '40001', sqlMessage: 'deadlock', message: 'deadlock' };
const sqliteOpen = { name: 'LibsqlError', rawCode: 14, message: 'cannot open' };
const sqliteBusy = { name: 'LibsqlError', rawCode: 5, message: 'busy' };
const plain = airlock({ classify: toDatabaseFailure });
const afterCommit = airlock({ classify: (thrown: unknown) => toDatabaseFailure(thrown, { commitSent: true }) });
const tries = {
  pgLost: await attempts(pg, pgLost),
  pgDeadlock: await attempts(pg, pgDeadlock),
  mysqlLost: await attempts(mysql, mysqlLost),
  mysqlDeadlock: await attempts(mysql, mysqlDeadlock),
  sqliteOpen: await attempts(sqlite, sqliteOpen),
  sqliteBusy: await attempts(sqlite, sqliteBusy),
  plainLost: await attempts(plain, pgLost),
  plainDeadlock: await attempts(plain, pgDeadlock),
  afterCommitLost: await attempts(afterCommit, pgLost),
};

process.stdout.write(JSON.stringify({ rows, specials, getterRuns, nodeSqlite, transient, tries }));
process.exit(0);
`;

interface Described {
  readonly id: string;
  readonly name: string;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
  readonly kind?: string;
  readonly causeSame: boolean;
  readonly causeInner?: boolean;
  readonly isError: boolean;
  readonly transient: boolean;
  readonly json: Readonly<Record<string, unknown>>;
}

export interface Attempt {
  readonly calls: number;
  readonly waits: readonly number[];
  readonly kind: string;
  readonly name?: string;
}

interface Probe {
  readonly rows: readonly Described[];
  readonly specials: readonly Described[];
  readonly getterRuns: number;
  readonly nodeSqlite: Described;
  readonly transient: Readonly<Record<string, boolean>>;
  readonly tries: Readonly<Record<string, Attempt>>;
}

interface Fixture {
  readonly tsc: { readonly code: number; readonly output: string };
  readonly probe: Probe;
}

const ROWS_SOURCE = [
  'export interface Row {',
  '  readonly id: string;',
  '  readonly fields: Readonly<Record<string, unknown>>;',
  "  readonly as?: 'error';",
  '  readonly commitSent?: boolean;',
  '}',
  `export const ROWS: readonly Row[] = ${JSON.stringify(ALL_CASES.map((entry) => entry.row))};`,
  '',
].join('\n');

const PROBE_KEYS: readonly string[] = [
  'rows',
  'specials',
  'getterRuns',
  'nodeSqlite',
  'transient',
  'tries',
];

const isProbe = (value: unknown): value is Probe =>
  typeof value === 'object' && value !== null && PROBE_KEYS.every((key) => key in value);

let fixturePromise: Promise<Fixture> | undefined;

export async function fixture(): Promise<Fixture> {
  fixturePromise ??= (async (): Promise<Fixture> => {
    const templates = Object.fromEntries(
      ALL_MODULES.map((module) => [moduleId(module), sqlTemplate(module).text(PACKAGES_STYLE)]),
    );
    const dir = await makeProject({
      ...policyFiles(),
      'probe.ts': PROBE_IMPORTS + PROBE_BODY,
      'rows.ts': ROWS_SOURCE,
      'package.json': '{"type":"module"}',
      ...templates,
    });
    await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    const ran = await realPorts.exec.run(
      process.execPath,
      ['--conditions=@better-effect/source', 'probe.ts'],
      dir,
    );
    assert(ran.code === 0, `probe failed (${String(ran.code)}): ${ran.stderr}`);
    const probe: unknown = JSON.parse(ran.stdout);
    assert(isProbe(probe), 'the probe printed no probe object');
    return {
      tsc: { code: checked.code, output: checked.stdout + checked.stderr },
      probe,
    };
  })();
  return await fixturePromise;
}

export function rowOf(rows: readonly Described[], id: string): Described {
  const found = rows.find((candidate) => candidate.id === id);
  assert(found !== undefined, `the probe has no row ${id}`);
  return found;
}

const factsOf = (found: Described): readonly unknown[] => [
  found.name,
  found.code,
  found.constraint,
  found.kind,
  found.message,
];

export function expectSameAsPlain(rows: readonly Described[], id: string): void {
  const plain = rowOf(rows, id);
  const explicit = rowOf(rows, falseId(id));
  expect(plain.name, id).not.toBe('CommitOutcomeUnknown');
  expect(factsOf(explicit), id).toStrictEqual(factsOf(plain));
  expect(explicit.causeSame, id).toBe(true);
}

export function expectKeptFields(found: Described, entry: Case): void {
  const id = entry.row.id;
  const message = entry.row.fields['message'];
  const driverMessage = typeof message === 'string' && message !== '' ? message : undefined;
  expect(found.causeSame, id).toBe(true);
  expect(found.message, id).toBe(driverMessage ?? found.name);
  if (entry.expected.code !== undefined) expect(found.code, id).toBe(entry.expected.code);
  if (entry.expected.noCode === true) expect(found.code, id).toBeUndefined();
}

export async function described(id: string): Promise<Described> {
  const found = (await fixture()).probe.rows.find((candidate) => candidate.id === id);
  assert(found !== undefined, `the probe has no row ${id}`);
  return found;
}

export function expectDescribed(found: Described, expected: Expected): void {
  expect(found.name).toBe(expected.name);
  if (expected.code !== undefined) expect(found.code).toBe(expected.code);
  if (expected.codeIn !== undefined) expect(expected.codeIn).toContain(found.code);
  if (expected.constraint !== undefined) expect(found.constraint).toBe(expected.constraint);
  if (expected.kind !== undefined) expect(found.kind).toBe(expected.kind);
  if (expected.noCode === true) {
    expect(found.code).toBeUndefined();
    expect(Object.keys(found.json)).not.toContain('code');
  }
}

export function eachCase(tag: string, family: string, cases: readonly Case[]): void {
  for (const entry of cases) {
    const { name, kind } = entry.expected;
    const title = `[${tag}] ${family} ${entry.row.id} gives ${name}${kind === undefined ? '' : ` of kind ${kind}`} (valid)`;
    it(
      title,
      async () => {
        expectDescribed(await described(entry.row.id), entry.expected);
      },
      FIXTURE_TIMEOUT_MS,
    );
  }
}

export async function generated(imports: Readonly<Record<string, string>>): Promise<{
  readonly dir: string;
  readonly result: readonly GeneratedFile[];
}> {
  const dir = await makeProject(imports);
  const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
  return { dir, result };
}
