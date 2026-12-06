import { ok as assert } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import { sqlTemplate } from '../src/templates/sql.ts';
import type { SqlModule } from '../src/templates/sql.ts';
import type { GeneratedFile, ImportExtension, ImportStyle } from '../src/types.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const FAILURES_ID = 'airlocks/sql-failures.ts';
const DRIVER_MODULES: readonly SqlModule[] = ['pg', 'mysql', 'sqlite'];
const ALL_MODULES: readonly SqlModule[] = ['sql-failures', ...DRIVER_MODULES];
const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const IMPORT_STYLES: readonly ImportStyle[] = ['packages', 'kit'];
const EXTENSIONS: readonly ImportExtension[] = ['.ts', '.js', ''];
const EXISTING_IDS: readonly string[] = [
  'airlocks/unknown.ts',
  'src/migrated/flip.ts',
  'src/migrated/duration.ts',
  'src/migrated/log.ts',
  'airlocks/lambda.ts',
  'airlocks/main.ts',
];
const NO_RETRY_TEXT = 'retryOnError: false';
const FIXTURE_TIMEOUT_MS = 60_000;
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const moduleId = (module: SqlModule): `airlocks/${SqlModule}.ts` => `airlocks/${module}.ts`;
const importOf = (module: SqlModule): string =>
  `import { ${module} } from '../airlocks/${module}.ts';\nexport const used = ${module};\n`;
const entry = (id: GeneratedFile['module'], status: GeneratedFile['status']): GeneratedFile => ({
  module: id,
  path: id,
  status,
});
const written = (id: GeneratedFile['module']): GeneratedFile => entry(id, 'written');
const present = (id: GeneratedFile['module']): GeneratedFile => entry(id, 'present');

type Fields = Readonly<Record<string, unknown>>;

interface Expected {
  readonly name: string;
  readonly code?: string;
  readonly codeIn?: readonly string[];
  readonly constraint?: string;
  readonly kind?: string;
  readonly noCode?: true;
}

interface Row {
  readonly id: string;
  readonly fields: Fields;
  readonly as?: 'error';
  readonly commitSent?: boolean;
}

interface Case {
  readonly row: Row;
  readonly expected: Expected;
}

function caseOf(
  id: string,
  fields: Fields,
  expected: Expected,
  more: { readonly as?: 'error'; readonly commitSent?: boolean } = {},
): Case {
  return { row: { id, fields, ...more }, expected };
}

function pgCase(
  code: string,
  name: string,
  more: { readonly kind?: string; readonly constraint?: string } = {},
): Case {
  const fields: Fields = {
    code,
    message: `pg ${code}`,
    ...(more.constraint === undefined ? {} : { constraint: more.constraint }),
  };
  return caseOf(`pg:${code}`, fields, { name, code, ...more });
}

function mysqlCase(
  errno: number,
  name: string,
  more: {
    readonly kind?: string;
    readonly constraint?: string;
    readonly sqlState?: string;
    readonly decidingCode?: string;
  } = {},
): Case {
  const duplicate = name === 'UniqueViolation';
  const message = duplicate
    ? "Duplicate entry 'a@b.c' for key 'users.email'"
    : `mysql ${String(errno)}`;
  const fields: Fields = {
    errno,
    sqlState: more.sqlState ?? 'HY000',
    sqlMessage: message,
    message,
  };
  return caseOf(`mysql:${String(errno)}`, fields, {
    name,
    code: more.decidingCode ?? String(errno),
    ...(more.kind === undefined ? {} : { kind: more.kind }),
    ...(more.constraint === undefined ? {} : { constraint: more.constraint }),
  });
}

function sqliteCase(
  id: string,
  fields: Fields,
  name: string,
  more: Omit<Expected, 'name'> = {},
): Case {
  return caseOf(`sqlite:${id}`, fields, { name, ...more });
}

function numberedCase(errcode: number, name: string, kind?: string): Case {
  return sqliteCase(String(errcode), sqliteCode(errcode), name, {
    code: String(errcode),
    ...(kind === undefined ? {} : { kind }),
  });
}

const NODE_SQLITE_SHAPE = 'ERR_SQLITE_ERROR';

const sqliteCode = (errcode: number): Fields => ({
  code: NODE_SQLITE_SHAPE,
  errcode,
  message: `sqlite ${String(errcode)}`,
});

const UNIQUE_SQLITE_MESSAGE = 'UNIQUE constraint failed: users.email';
const UNIQUE_SQLITE_NAME = 'users.email';

const PG_CASES: readonly Case[] = [
  pgCase('23505', 'UniqueViolation', { constraint: 'users_email_key' }),
  pgCase('23502', 'ConstraintViolation', { kind: 'not-null' }),
  pgCase('23503', 'ConstraintViolation', { kind: 'foreign-key' }),
  pgCase('23514', 'ConstraintViolation', { kind: 'check' }),
  pgCase('23P01', 'ConstraintViolation', { kind: 'exclusion' }),
  pgCase('23001', 'ConstraintViolation', { kind: 'foreign-key' }),
  pgCase('23000', 'ConstraintViolation', { kind: 'other' }),
  pgCase('23999', 'ConstraintViolation', { kind: 'other' }),
  pgCase('40P01', 'Deadlock'),
  pgCase('40001', 'SerializationFailure'),
  ...['57014', '55P03', '25P03'].map((code) => pgCase(code, 'DatabaseTimeout')),
  ...['08000', '08001', '08003', '08004', '08006', '08P01'].map((code) =>
    pgCase(code, 'ConnectionFailed'),
  ),
  ...['57P01', '57P02', '57P03', '53300'].map((code) => pgCase(code, 'ConnectionFailed')),
  ...['28P01', '42601', '22P02'].map((code) => pgCase(code, 'DatabaseError')),
];

const POOL_CASES: readonly Case[] = [
  caseOf(
    'pg:pool-timeout',
    { message: 'timeout exceeded when trying to connect' },
    { name: 'ConnectionFailed', noCode: true },
    { as: 'error' },
  ),
  caseOf(
    'pg:pool-terminated',
    { message: 'Connection terminated' },
    { name: 'ConnectionFailed', noCode: true },
    { as: 'error' },
  ),
];

const MYSQL_CASES: readonly Case[] = [
  mysqlCase(1062, 'UniqueViolation', { constraint: 'users.email', sqlState: '23000' }),
  mysqlCase(1586, 'UniqueViolation', { constraint: 'users.email', sqlState: '23000' }),
  mysqlCase(1451, 'ConstraintViolation', { kind: 'foreign-key', sqlState: '23000' }),
  mysqlCase(1452, 'ConstraintViolation', { kind: 'foreign-key', sqlState: '23000' }),
  mysqlCase(1216, 'ConstraintViolation', { kind: 'foreign-key', sqlState: '23000' }),
  mysqlCase(1217, 'ConstraintViolation', { kind: 'foreign-key', sqlState: '23000' }),
  mysqlCase(1048, 'ConstraintViolation', { kind: 'not-null', sqlState: '23000' }),
  mysqlCase(3819, 'ConstraintViolation', { kind: 'check', sqlState: '23000' }),
  mysqlCase(1213, 'Deadlock', { sqlState: '40001' }),
  mysqlCase(1180, 'SerializationFailure', { sqlState: '40001', decidingCode: '40001' }),
  mysqlCase(1205, 'DatabaseTimeout'),
  mysqlCase(3024, 'DatabaseTimeout'),
  mysqlCase(1969, 'DatabaseTimeout'),
  caseOf(
    'mysql:PROTOCOL_SEQUENCE_TIMEOUT',
    { code: 'PROTOCOL_SEQUENCE_TIMEOUT', message: 'sequence timeout' },
    { name: 'DatabaseTimeout', code: 'PROTOCOL_SEQUENCE_TIMEOUT' },
  ),
  caseOf(
    'mysql:PROTOCOL_CONNECTION_LOST',
    { code: 'PROTOCOL_CONNECTION_LOST', message: 'connection lost' },
    { name: 'ConnectionFailed', code: 'PROTOCOL_CONNECTION_LOST' },
  ),
  ...[1040, 1053, 2002, 2003, 2006, 2013].map((errno) => mysqlCase(errno, 'ConnectionFailed')),
  mysqlCase(1045, 'DatabaseError'),
  mysqlCase(1064, 'DatabaseError'),
];

const UNIQUE_2067: Omit<Expected, 'name'> = { code: '2067', constraint: UNIQUE_SQLITE_NAME };

const SQLITE_CASES: readonly Case[] = [
  sqliteCase(
    'unique-by-name',
    { name: 'SqliteError', code: 'SQLITE_CONSTRAINT_UNIQUE', message: UNIQUE_SQLITE_MESSAGE },
    'UniqueViolation',
    { codeIn: ['SQLITE_CONSTRAINT_UNIQUE', '2067'], constraint: UNIQUE_SQLITE_NAME },
  ),
  sqliteCase(
    'unique-errcode',
    { ...sqliteCode(2067), message: UNIQUE_SQLITE_MESSAGE },
    'UniqueViolation',
    UNIQUE_2067,
  ),
  sqliteCase(
    'unique-rawCode',
    { name: 'LibsqlError', rawCode: 2067, message: UNIQUE_SQLITE_MESSAGE },
    'UniqueViolation',
    UNIQUE_2067,
  ),
  sqliteCase(
    'unique-extendedCode',
    { name: 'SqliteError', extendedCode: 2067, message: UNIQUE_SQLITE_MESSAGE },
    'UniqueViolation',
    UNIQUE_2067,
  ),
  sqliteCase(
    'unique-errno',
    { name: 'SqliteError', errno: 2067, message: UNIQUE_SQLITE_MESSAGE },
    'UniqueViolation',
    UNIQUE_2067,
  ),
  sqliteCase(
    'unique-code-number',
    { name: 'SqliteError', code: 2067, message: UNIQUE_SQLITE_MESSAGE },
    'UniqueViolation',
    UNIQUE_2067,
  ),
  sqliteCase(
    'unique-under-generic',
    { name: 'SqliteError', code: 19, errcode: 2067, message: UNIQUE_SQLITE_MESSAGE },
    'UniqueViolation',
    UNIQUE_2067,
  ),
  numberedCase(1555, 'UniqueViolation'),
  numberedCase(1299, 'ConstraintViolation', 'not-null'),
  numberedCase(787, 'ConstraintViolation', 'foreign-key'),
  numberedCase(275, 'ConstraintViolation', 'check'),
  numberedCase(1811, 'ConstraintViolation', 'trigger'),
  numberedCase(19, 'ConstraintViolation', 'other'),
  numberedCase(5, 'DatabaseTimeout'),
  numberedCase(6, 'DatabaseTimeout'),
  numberedCase(517, 'DatabaseTimeout'),
  numberedCase(262, 'DatabaseTimeout'),
  numberedCase(14, 'ConnectionFailed'),
  numberedCase(270, 'ConnectionFailed'),
  sqliteCase(
    'cantopen-by-name',
    { name: 'SqliteError', code: 'SQLITE_CANTOPEN', message: 'unable to open database file' },
    'ConnectionFailed',
    { codeIn: ['SQLITE_CANTOPEN', '14'] },
  ),
  numberedCase(1, 'DatabaseError'),
];

const CONSTRAINT_NAME_CASES: readonly Case[] = [
  caseOf(
    'name:from-field',
    { ...sqliteCode(2067), constraint: '  orders.number  ', message: UNIQUE_SQLITE_MESSAGE },
    { name: 'UniqueViolation', code: '2067', constraint: 'orders.number' },
  ),
  caseOf(
    'name:from-message',
    { ...sqliteCode(2067), message: UNIQUE_SQLITE_MESSAGE },
    { name: 'UniqueViolation', code: '2067', constraint: UNIQUE_SQLITE_NAME },
  ),
];

const SOCKET_CODES: readonly string[] = [
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
];

const SOCKET_CASES: readonly Case[] = SOCKET_CODES.map((code) =>
  caseOf(
    `socket:${code}`,
    { code, message: `connect ${code}` },
    { name: 'ConnectionFailed', code },
    { as: 'error' },
  ),
);

const MESSAGE_ROWS: readonly (readonly [string, string])[] = [
  [UNIQUE_SQLITE_MESSAGE, 'UniqueViolation'],
  ['NOT NULL constraint failed: users.name', 'ConstraintViolation'],
  ['FOREIGN KEY constraint failed', 'ConstraintViolation'],
  ['CHECK constraint failed: positive', 'ConstraintViolation'],
  ['database is locked', 'DatabaseTimeout'],
  ['database table is locked', 'DatabaseTimeout'],
  ['other', 'DatabaseError'],
];

const MESSAGE_CASES: readonly Case[] = MESSAGE_ROWS.map(([message, name]) =>
  caseOf(
    `message:${message}`,
    { message },
    {
      name,
      noCode: true,
      ...(name === 'UniqueViolation' ? { constraint: UNIQUE_SQLITE_NAME } : {}),
    },
    { as: 'error' },
  ),
);

const COMMIT_BASES: readonly string[] = [
  'pg:08006',
  'pg:08P01',
  'pg:57P01',
  'pg:pool-terminated',
  'socket:ECONNRESET',
  'mysql:PROTOCOL_CONNECTION_LOST',
  'mysql:2013',
  'sqlite:14',
];

const COMMIT_UNCHANGED: readonly string[] = ['pg:23505', 'pg:40P01', 'pg:57014', 'pg:42601'];

const BASE_CASES: readonly Case[] = [
  ...PG_CASES,
  ...POOL_CASES,
  ...MYSQL_CASES,
  ...SQLITE_CASES,
  ...CONSTRAINT_NAME_CASES,
  ...SOCKET_CASES,
  ...MESSAGE_CASES,
];

const baseCase = (id: string): Case => {
  const found = BASE_CASES.find((candidate) => candidate.row.id === id);
  assert(found !== undefined, `no base case ${id}`);
  return found;
};

const commitId = (id: string): string => `${id}+commit`;

const COMMIT_CASES: readonly Case[] = [...COMMIT_BASES, ...COMMIT_UNCHANGED].map((id) => {
  const base = baseCase(id);
  const unchanged = COMMIT_UNCHANGED.includes(id);
  return {
    row: { ...base.row, id: commitId(id), commitSent: true },
    expected: unchanged
      ? base.expected
      : {
          name: 'CommitOutcomeUnknown',
          ...(base.expected.code === undefined ? {} : { code: base.expected.code }),
          ...(base.expected.noCode === true ? { noCode: true as const } : {}),
        },
  };
});

const falseId = (id: string): string => `${id}+false`;

const FALSE_CASES: readonly Case[] = BASE_CASES.map((base) => ({
  row: { ...base.row, id: falseId(base.row.id), commitSent: false },
  expected: base.expected,
}));

const DRIZZLE_INNER: Fields = {
  code: '23505',
  message: 'duplicate key value',
  constraint: 'users_email_key',
};

const FIELD_CASES: readonly Case[] = [
  caseOf(
    'fields:empty-message',
    { code: '42601', message: '' },
    { name: 'DatabaseError', code: '42601' },
  ),
  caseOf(
    'fields:number-message',
    { code: '42601', message: 42 },
    { name: 'DatabaseError', code: '42601' },
  ),
  caseOf(
    'fields:drizzle',
    { name: 'DrizzleQueryError', query: 'insert', params: [], cause: DRIZZLE_INNER },
    { name: 'UniqueViolation', code: '23505', constraint: 'users_email_key' },
  ),
  caseOf(
    'fields:wire',
    { code: '23503', message: 'fk', constraint: 'orders_user_fk' },
    {
      name: 'ConstraintViolation',
      kind: 'foreign-key',
      code: '23503',
      constraint: 'orders_user_fk',
    },
  ),
];

const ALL_CASES: readonly Case[] = [...BASE_CASES, ...COMMIT_CASES, ...FALSE_CASES, ...FIELD_CASES];

const CLASS_ROWS: Readonly<Record<string, string>> = {
  UniqueViolation: 'pg:23505',
  ConstraintViolation: 'fields:wire',
  Deadlock: 'pg:40P01',
  SerializationFailure: 'pg:40001',
  DatabaseTimeout: 'pg:57014',
  ConnectionFailed: 'pg:08006',
  CommitOutcomeUnknown: commitId('pg:08006'),
  DatabaseError: 'pg:42601',
};

const caseById = (id: string): Case => {
  const found = ALL_CASES.find((candidate) => candidate.row.id === id);
  assert(found !== undefined, `no case ${id}`);
  return found;
};

function wireOf(entry: Case): Readonly<Record<string, string>> {
  const message = entry.row.fields['message'];
  return {
    name: entry.expected.name,
    message: typeof message === 'string' && message !== '' ? message : entry.expected.name,
    ...(entry.expected.code === undefined ? {} : { code: entry.expected.code }),
    ...(entry.expected.constraint === undefined ? {} : { constraint: entry.expected.constraint }),
  };
}

const FLAGGED_CLASSES: readonly string[] = ['ConnectionFailed', 'DatabaseTimeout'];
const PLAIN_AIRLOCK_RETRY_CALLS = 4;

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
  const outcome = await run(guarded(() => { calls += 1; return Promise.reject(error); }));
  return { calls, kind: outcome.kind, name: outcome.kind === 'failure' ? outcome.error.name : undefined };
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

interface Attempt {
  readonly calls: number;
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

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isOptional = (value: unknown, type: 'string' | 'boolean'): boolean =>
  value === undefined || typeof value === type;

const hasDescribedTexts = (value: Readonly<Record<string, unknown>>): boolean =>
  typeof value['id'] === 'string' &&
  typeof value['name'] === 'string' &&
  typeof value['message'] === 'string' &&
  isOptional(value['code'], 'string') &&
  isOptional(value['constraint'], 'string') &&
  isOptional(value['kind'], 'string');

const isDescribed = (value: unknown): value is Described =>
  isRecord(value) &&
  hasDescribedTexts(value) &&
  typeof value['causeSame'] === 'boolean' &&
  isOptional(value['causeInner'], 'boolean') &&
  typeof value['isError'] === 'boolean' &&
  typeof value['transient'] === 'boolean' &&
  isRecord(value['json']);

const isAttempt = (value: unknown): value is Attempt =>
  isRecord(value) &&
  typeof value['calls'] === 'number' &&
  typeof value['kind'] === 'string' &&
  isOptional(value['name'], 'string');

const isFlags = (value: unknown): value is Readonly<Record<string, boolean>> =>
  isRecord(value) && Object.values(value).every((item: unknown) => typeof item === 'boolean');

const isAttempts = (value: unknown): value is Readonly<Record<string, Attempt>> =>
  isRecord(value) && Object.values(value).every(isAttempt);

function probeOf(text: string): Probe {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) return unreachable('the probe did not print an object');
  const { rows, specials, getterRuns, nodeSqlite, transient, tries } = parsed;
  if (
    !Array.isArray(rows) ||
    !rows.every(isDescribed) ||
    !Array.isArray(specials) ||
    !specials.every(isDescribed) ||
    typeof getterRuns !== 'number' ||
    !isDescribed(nodeSqlite) ||
    !isFlags(transient) ||
    !isAttempts(tries)
  ) {
    return unreachable(
      'the probe output lacks rows, specials, getterRuns, nodeSqlite, transient or tries',
    );
  }
  return { rows, specials, getterRuns, nodeSqlite, transient, tries };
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

let fixturePromise: Promise<Fixture> | undefined;

async function fixture(): Promise<Fixture> {
  fixturePromise ??= (async (): Promise<Fixture> => {
    const templates = Object.fromEntries(
      ALL_MODULES.map((module) => [moduleId(module), sqlTemplate(module).text(PACKAGES_STYLE)]),
    );
    const dir = await makeProject({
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
    return {
      tsc: { code: checked.code, output: checked.stdout + checked.stderr },
      probe: probeOf(ran.stdout),
    };
  })();
  return fixturePromise;
}

function rowOf(rows: readonly Described[], id: string): Described {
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

function expectSameAsPlain(rows: readonly Described[], id: string): void {
  const plain = rowOf(rows, id);
  const explicit = rowOf(rows, falseId(id));
  expect(plain.name, id).not.toBe('CommitOutcomeUnknown');
  expect(factsOf(explicit), id).toStrictEqual(factsOf(plain));
  expect(explicit.causeSame, id).toBe(true);
}

function expectKeptFields(found: Described, entry: Case): void {
  const id = entry.row.id;
  const message = entry.row.fields['message'];
  const driverMessage = typeof message === 'string' && message !== '' ? message : undefined;
  expect(found.causeSame, id).toBe(true);
  expect(found.message, id).toBe(driverMessage ?? found.name);
  if (entry.expected.code !== undefined) expect(found.code, id).toBe(entry.expected.code);
  if (entry.expected.noCode === true) expect(found.code, id).toBeUndefined();
}

async function described(id: string): Promise<Described> {
  const found = (await fixture()).probe.rows.find((candidate) => candidate.id === id);
  assert(found !== undefined, `the probe has no row ${id}`);
  return found;
}

function check(found: Described, expected: Expected): void {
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

function eachCase(tag: string, family: string, cases: readonly Case[]): void {
  for (const entry of cases) {
    const { name, kind } = entry.expected;
    const title = `[${tag}] ${family} ${entry.row.id} gives ${name}${kind === undefined ? '' : ` of kind ${kind}`} (valid)`;
    it(
      title,
      async () => {
        check(await described(entry.row.id), entry.expected);
      },
      FIXTURE_TIMEOUT_MS,
    );
  }
}

async function generated(imports: Readonly<Record<string, string>>): Promise<{
  readonly dir: string;
  readonly result: readonly GeneratedFile[];
}> {
  const dir = await makeProject(imports);
  const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
  return { dir, result };
}

afterAll(cleanupProjects);

describe('cli/templates-sql', () => {
  it('[SQ-01] an import of one driver airlock writes sql-failures.ts and that driver, in registry order (valid)', async () => {
    for (const module of DRIVER_MODULES) {
      const { dir, result } = await generated({ 'src/a.ts': importOf(module) });
      expect(result).toStrictEqual([written(FAILURES_ID), written(moduleId(module))]);
      for (const id of [FAILURES_ID, moduleId(module)]) {
        const template = sqlTemplate(id === FAILURES_ID ? 'sql-failures' : module);
        expect(await readFileText(dir, id)).toBe(template.text(PACKAGES_STYLE));
      }
    }
  });

  it('[SQ-02] an import of all three driver airlocks writes airlocks/sql-failures.ts once and airlocks/pg.ts, airlocks/mysql.ts and airlocks/sqlite.ts, four entries in all (valid)', async () => {
    const source = DRIVER_MODULES.map(importOf).join('');
    const { result } = await generated({ 'src/a.ts': source });
    expect(result).toStrictEqual([
      written(FAILURES_ID),
      ...DRIVER_MODULES.map((module) => written(moduleId(module))),
    ]);
  });

  it('[SQ-03] a file that is already there is never overwritten, whichever of the two it is (valid)', async () => {
    const mineFailures = await generated({
      'src/a.ts': importOf('pg'),
      [FAILURES_ID]: '// mine\n',
    });
    expect(mineFailures.result).toStrictEqual([present(FAILURES_ID), written(moduleId('pg'))]);
    expect(await readFileText(mineFailures.dir, FAILURES_ID)).toBe('// mine\n');
    const minePg = await generated({ 'src/a.ts': importOf('pg'), [moduleId('pg')]: '// mine\n' });
    expect(minePg.result).toStrictEqual([written(FAILURES_ID), present(moduleId('pg'))]);
    expect(await readFileText(minePg.dir, moduleId('pg'))).toBe('// mine\n');
  });

  it('[SQ-04] every driver text names sql-failures with the project extension and carries retryOnError: false (valid)', () => {
    for (const importStyle of IMPORT_STYLES) {
      for (const extension of EXTENSIONS) {
        for (const module of DRIVER_MODULES) {
          const text = sqlTemplate(module).text({ importStyle, extension });
          expect(text, `${module} ${importStyle} ${extension}`).toContain(
            `from './sql-failures${extension}'`,
          );
          expect(text, `${module} ${importStyle} ${extension}`).toContain(NO_RETRY_TEXT);
        }
      }
    }
  });

  it(
    '[SQ-04] the four texts of the packages style type-check under strict (valid)',
    async () => {
      const { tsc } = await fixture();
      expect(tsc.output).toBe('');
      expect(tsc.code).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  eachCase('SQ-05', 'pg', PG_CASES);
  eachCase('SQ-05', 'pg-pool', POOL_CASES);
  eachCase('SQ-06', 'mysql', MYSQL_CASES);
  eachCase('SQ-07', 'sqlite', SQLITE_CASES);
  eachCase('SQ-08', 'sqlite constraint name', CONSTRAINT_NAME_CASES);

  it(
    '[SQ-08] a unique violation without a constraint field or a named message has no constraint name (exceptional)',
    async () => {
      const found = await described('sqlite:1555');
      expect(found.name).toBe('UniqueViolation');
      expect(found.constraint).toBeUndefined();
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-09] a real node:sqlite unique violation is a UniqueViolation named users.email with code 2067 (valid)',
    async () => {
      const { nodeSqlite } = (await fixture()).probe;
      expect(nodeSqlite.name).toBe('UniqueViolation');
      expect(nodeSqlite.constraint).toBe(UNIQUE_SQLITE_NAME);
      expect(nodeSqlite.code).toBe('2067');
    },
    FIXTURE_TIMEOUT_MS,
  );

  eachCase('SQ-10', 'socket', SOCKET_CASES);
  eachCase('SQ-10', 'message', MESSAGE_CASES);

  it(
    '[SQ-11] after COMMIT was sent a lost connection is a CommitOutcomeUnknown with the same cause, message and code (valid)',
    async () => {
      for (const id of COMMIT_BASES) {
        const base = await described(id);
        const after = await described(commitId(id));
        expect(after.name, id).toBe('CommitOutcomeUnknown');
        expect(base.name, id).toBe('ConnectionFailed');
        expect(after.code, id).toBe(base.code);
        expect(after.message, id).toBe(base.message);
        expect(after.causeSame, id).toBe(true);
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-11] after COMMIT was sent a deadlock, a unique violation, a timeout and a syntax error keep their class (valid)',
    async () => {
      for (const id of COMMIT_UNCHANGED) {
        const base = await described(id);
        const after = await described(commitId(id));
        expect(after.name, id).toBe(base.name);
        expect(after.code, id).toBe(base.code);
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-11] commitSent false on every approved input gives the class and fields of the call without the option, never CommitOutcomeUnknown (invalid)',
    async () => {
      const { rows } = (await fixture()).probe;
      for (const base of BASE_CASES) expectSameAsPlain(rows, base.row.id);
      for (const entry of FIELD_CASES) {
        expect(rowOf(rows, entry.row.id).name, entry.row.id).not.toBe('CommitOutcomeUnknown');
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-12] every classified error keeps the same cause, the deciding code as text (absent for a message match) and the driver message, or the class name when there is none (valid)',
    async () => {
      const { rows } = (await fixture()).probe;
      for (const entry of ALL_CASES) {
        if (entry.row.id === 'fields:drizzle') continue;
        expectKeptFields(rowOf(rows, entry.row.id), entry);
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-12] an empty or non-text message gives the class name as the message (exceptional)',
    async () => {
      expect((await described('fields:empty-message')).message).toBe('DatabaseError');
      expect((await described('fields:number-message')).message).toBe('DatabaseError');
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-12] a DrizzleQueryError is unwrapped once and the cause is the pg error (valid)',
    async () => {
      const found = await described('fields:drizzle');
      check(found, { name: 'UniqueViolation', code: '23505', constraint: 'users_email_key' });
      expect(found.causeInner).toBe(true);
      expect(found.causeSame).toBe(false);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-13] null, undefined, text, a number, a throwing getter, a hostile Proxy and a frozen pg error never throw (invalid)',
    async () => {
      const { specials, getterRuns } = (await fixture()).probe;
      const byId = new Map(specials.map((entry) => [entry.id, entry]));
      for (const id of [
        'null',
        'undefined',
        'string',
        'number',
        'throwing-getter',
        'hostile-proxy',
      ]) {
        expect(byId.get(id)?.name, id).toBe('DatabaseError');
        expect(byId.get(id)?.causeSame, id).toBe(true);
      }
      expect(byId.get('frozen-pg')?.name).toBe('UniqueViolation');
      expect(byId.get('frozen-pg')?.causeSame).toBe(true);
      expect(getterRuns).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-14] each of the eight classes is an Error named for its class and serialises to exactly its name, message and populated code and constraint (valid)',
    async () => {
      for (const [name, id] of Object.entries(CLASS_ROWS)) {
        const found = await described(id);
        expect(found.name, id).toBe(name);
        expect(found.isError, id).toBe(true);
        expect(found.json, id).toStrictEqual(wireOf(caseById(id)));
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-14] every classified row serialises to exactly its name, message and populated code and constraint, never kind, cause or transient (valid)',
    async () => {
      const { rows } = (await fixture()).probe;
      for (const entry of ALL_CASES) {
        if (entry.row.id === 'fields:drizzle' || entry.expected.codeIn !== undefined) continue;
        expect(rowOf(rows, entry.row.id).json, entry.row.id).toStrictEqual(wireOf(entry));
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-14] a pg 23503 failure serialises to exactly name, message, code and constraint and keeps kind on the instance (valid)',
    async () => {
      const found = await described('fields:wire');
      expect(Object.keys(found.json).sort()).toStrictEqual([
        'code',
        'constraint',
        'message',
        'name',
      ]);
      expect(found.json).toStrictEqual({
        name: 'ConstraintViolation',
        message: 'fk',
        code: '23503',
        constraint: 'orders_user_fk',
      });
      expect(found.kind).toBe('foreign-key');
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-15] isTransient is true for ConnectionFailed and DatabaseTimeout and false for the other six (valid)',
    async () => {
      const { transient } = (await fixture()).probe;
      expect(Object.keys(transient).sort()).toStrictEqual(Object.keys(CLASS_ROWS).sort());
      for (const [name, flagged] of Object.entries(transient)) {
        expect(flagged, name).toBe(FLAGGED_CLASSES.includes(name));
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-16] each generated airlock runs a failing call once and returns the typed failure (valid)',
    async () => {
      const { tries } = (await fixture()).probe;
      const once = (name: string): Attempt => ({ calls: 1, kind: 'failure', name });
      expect(tries['pgLost']).toStrictEqual(once('ConnectionFailed'));
      expect(tries['pgDeadlock']).toStrictEqual(once('Deadlock'));
      expect(tries['mysqlLost']).toStrictEqual(once('ConnectionFailed'));
      expect(tries['mysqlDeadlock']).toStrictEqual(once('Deadlock'));
      expect(tries['sqliteOpen']).toStrictEqual(once('ConnectionFailed'));
      expect(tries['sqliteBusy']).toStrictEqual(once('DatabaseTimeout'));
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-16] a plain core airlock over the classifier retries only the flagged classes (valid)',
    async () => {
      const { tries } = (await fixture()).probe;
      expect(tries['plainLost']).toStrictEqual({
        calls: PLAIN_AIRLOCK_RETRY_CALLS,
        kind: 'failure',
        name: 'ConnectionFailed',
      });
      expect(tries['plainDeadlock']).toStrictEqual({ calls: 1, kind: 'failure', name: 'Deadlock' });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-16] a classifier that passes commitSent runs a lost connection once and returns CommitOutcomeUnknown (exceptional)',
    async () => {
      const { tries } = (await fixture()).probe;
      expect(tries['afterCommitLost']).toStrictEqual({
        calls: 1,
        kind: 'failure',
        name: 'CommitOutcomeUnknown',
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it('[SQ-17] [regression] a file that imports the six existing modules writes exactly those six, in registry order, with the current texts (valid)', async () => {
    const existing = Object.values(TEMPLATES)
      .map((template) => template.path)
      .filter((id) => EXISTING_IDS.includes(id));
    expect(existing).toStrictEqual(EXISTING_IDS);
    const imports = EXISTING_IDS.map(
      (id, index) =>
        `import { v${String(index)} } from '../${id}';\nexport { v${String(index)} };\n`,
    ).join('');
    const { dir, result } = await generated({ 'src/a.ts': imports });
    expect(result.map((entry) => entry.module)).toStrictEqual(EXISTING_IDS);
    expect(result.every((entry) => entry.status === 'written')).toBe(true);
    for (const template of Object.values(TEMPLATES)) {
      if (!EXISTING_IDS.includes(template.path)) continue;
      expect(await readFileText(dir, template.path)).toBe(template.text(PACKAGES_STYLE));
    }
  });
});
