import { ok as assert } from 'node:assert/strict';
import { createRequire } from 'node:module';
import type { sqlTemplate } from '../../src/templates/sql.ts';
import { TEMPLATES } from '../../src/generate.ts';
import type { ImportStyle, ImportExtension, GeneratedFile } from '../../src/types.ts';

type SQLModule = Parameters<typeof sqlTemplate>[0];

export const FAILURES_ID = 'airlocks/sql-failures.ts';
export const DRIVER_MODULES: readonly SQLModule[] = ['pg', 'mysql', 'sqlite'];
export const ALL_MODULES: readonly SQLModule[] = ['sql-failures', ...DRIVER_MODULES];
export const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;
export const IMPORT_STYLES: readonly ImportStyle[] = ['packages', 'kit'];
export const EXTENSIONS: readonly ImportExtension[] = ['.ts', '.js', ''];
export const EXISTING_IDS: readonly string[] = [
  'airlocks/unknown.ts',
  'src/migrated/flip.ts',
  'src/migrated/duration.ts',
  'src/migrated/log.ts',
  'airlocks/lambda.ts',
  'airlocks/main.ts',
];
export const NO_RETRY_TEXT = 'retryOnError: false';
export const FIXTURE_TIMEOUT_MS = 60_000;
export const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

export const moduleId = (module: SQLModule): string => `airlocks/${module}.ts`;
export const importOf = (module: SQLModule): string =>
  `import { ${module} } from '../airlocks/${module}.ts';\nexport const used = ${module};\n`;
const isGeneratedModuleId = (value: string): value is GeneratedFile['module'] =>
  Object.hasOwn(TEMPLATES, value);
const entry = (id: string, status: GeneratedFile['status']): GeneratedFile => {
  assert(isGeneratedModuleId(id), `unknown module ${id}`);
  return { module: id, path: id, status };
};
export const written = (id: string): GeneratedFile => entry(id, 'written');
export const present = (id: string): GeneratedFile => entry(id, 'present');

export type Fields = Readonly<Record<string, unknown>>;

export interface Expected {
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

export interface Case {
  readonly row: Row;
  readonly expected: Expected;
}

export function caseOf(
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
export const UNIQUE_SQLITE_NAME = 'users.email';

export const PG_CASES: readonly Case[] = [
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

export const POOL_CASES: readonly Case[] = [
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

export const MYSQL_CASES: readonly Case[] = [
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

export const SQLITE_CASES: readonly Case[] = [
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

export const CONSTRAINT_NAME_CASES: readonly Case[] = [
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

export const SOCKET_CASES: readonly Case[] = SOCKET_CODES.map((code) =>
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

export const MESSAGE_CASES: readonly Case[] = MESSAGE_ROWS.map(([message, name]) =>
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

export const COMMIT_BASES: readonly string[] = [
  'pg:08006',
  'pg:08P01',
  'pg:57P01',
  'pg:pool-terminated',
  'socket:ECONNRESET',
  'mysql:PROTOCOL_CONNECTION_LOST',
  'mysql:2013',
  'sqlite:14',
];

export const COMMIT_UNCHANGED: readonly string[] = ['pg:23505', 'pg:40P01', 'pg:57014', 'pg:42601'];

export const BASE_CASES: readonly Case[] = [
  ...PG_CASES,
  ...POOL_CASES,
  ...MYSQL_CASES,
  ...SQLITE_CASES,
  ...CONSTRAINT_NAME_CASES,
  ...SOCKET_CASES,
  ...MESSAGE_CASES,
];
