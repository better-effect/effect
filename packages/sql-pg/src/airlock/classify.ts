import { settleSync } from '@better-effect/core';
import { CommitOutcomeUnknown, ConnectionFailed, ConstraintViolation } from './failures.ts';
import { DatabaseError, DatabaseTimeout, Deadlock } from './failures.ts';
import { SerializationFailure, UniqueViolation } from './failures.ts';
import { mssqlClassOf, mssqlRestVerdict, mssqlVerdict } from './mssql.ts';
import { CHECK, CONNECTION, DEADLOCK, EXCLUSION, FOREIGN_KEY, NOT_NULL } from './verdict.ts';
import { OTHER_CONSTRAINT, SERIALIZATION, TIMEOUT, TRIGGER, UNIQUE } from './verdict.ts';
import { nameIn, otherVerdict, ownValue, textOf, verdictOf } from './verdict.ts';
import type { Rule, Verdict } from './verdict.ts';
import type { ClassifyOptions, DatabaseFailure } from './failures.ts';
import type { DatabaseFailureFields } from './failures.ts';

const POSTGRES_CODES: ReadonlyMap<string, Rule> = new Map<string, Rule>([
  ['23505', UNIQUE],
  ['23502', NOT_NULL],
  ['23503', FOREIGN_KEY],
  ['23001', FOREIGN_KEY],
  ['23514', CHECK],
  ['23P01', EXCLUSION],
  ['40P01', DEADLOCK],
  ['40001', SERIALIZATION],
  ['57014', TIMEOUT],
  ['55P03', TIMEOUT],
  ['25P03', TIMEOUT],
  ['57P01', CONNECTION],
  ['57P02', CONNECTION],
  ['57P03', CONNECTION],
  ['53300', CONNECTION],
]);
const POSTGRES_CLASSES: ReadonlyMap<string, Rule> = new Map<string, Rule>([
  ['08', CONNECTION],
  ['23', OTHER_CONSTRAINT],
]);
const SQLSTATE_LENGTH = 5;
const SQLSTATE_CLASS_LENGTH = 2;

const MYSQL_ERRNOS: ReadonlyMap<number, Rule> = new Map<number, Rule>([
  [1062, UNIQUE],
  [1586, UNIQUE],
  [1451, FOREIGN_KEY],
  [1452, FOREIGN_KEY],
  [1216, FOREIGN_KEY],
  [1217, FOREIGN_KEY],
  [1048, NOT_NULL],
  [3819, CHECK],
  [1213, DEADLOCK],
  [1205, TIMEOUT],
  [3024, TIMEOUT],
  [1969, TIMEOUT],
  [1040, CONNECTION],
  [1053, CONNECTION],
  [2002, CONNECTION],
  [2003, CONNECTION],
  [2006, CONNECTION],
  [2013, CONNECTION],
]);
const MYSQL_PROTOCOL_PREFIX = 'PROTOCOL_';
const MYSQL_PROTOCOL_CODES: ReadonlyMap<string, Rule> = new Map<string, Rule>([
  ['PROTOCOL_SEQUENCE_TIMEOUT', TIMEOUT],
  ['PROTOCOL_CONNECTION_LOST', CONNECTION],
]);
const MYSQL_SERIALIZATION_STATE = '40001';

const SQLITE_PREFIX = 'SQLITE_';
const SQLITE_GENERIC_ERROR = 'ERR_SQLITE_ERROR';
const SQLITE_ERROR_NAMES: ReadonlySet<unknown> = new Set([
  'SqliteError',
  'SQLiteError',
  'LibsqlError',
]);
const SQLITE_FIELDS: readonly string[] = Object.freeze([
  'code',
  'errno',
  'errcode',
  'rawCode',
  'extendedCode',
]);
const SQLITE_NUMBER_FIELDS: readonly string[] = Object.freeze(['errcode', 'rawCode']);
const SQLITE_PRIMARY_NAMES: ReadonlyMap<string, number> = new Map<string, number>([
  ['SQLITE_BUSY', 5],
  ['SQLITE_LOCKED', 6],
  ['SQLITE_CANTOPEN', 14],
  ['SQLITE_CONSTRAINT', 19],
]);
const SQLITE_EXTENDED_NAMES: ReadonlyMap<string, number> = new Map<string, number>([
  ['SQLITE_CONSTRAINT_CHECK', 275],
  ['SQLITE_CONSTRAINT_FOREIGNKEY', 787],
  ['SQLITE_CONSTRAINT_NOTNULL', 1299],
  ['SQLITE_CONSTRAINT_PRIMARYKEY', 1555],
  ['SQLITE_CONSTRAINT_TRIGGER', 1811],
  ['SQLITE_CONSTRAINT_UNIQUE', 2067],
]);
const SQLITE_OTHER_CODE = 1;
const SQLITE_PRIMARY_MASK = 0xff;
const SQLITE_UNIQUE_CODES: ReadonlySet<number> = new Set([2067, 1555]);
const SQLITE_EXTENDED_RULES: ReadonlyMap<number, Rule> = new Map<number, Rule>([
  [275, CHECK],
  [787, FOREIGN_KEY],
  [1299, NOT_NULL],
  [1811, TRIGGER],
]);
const SQLITE_PRIMARY_RULES: ReadonlyMap<number, Rule> = new Map<number, Rule>([
  [5, TIMEOUT],
  [6, TIMEOUT],
  [14, CONNECTION],
  [19, OTHER_CONSTRAINT],
]);

const SOCKET_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

const UNIQUE_MESSAGE_PREFIX = 'UNIQUE constraint failed: ';
const EXACT_MESSAGES: ReadonlyMap<string, Rule> = new Map<string, Rule>([
  ['timeout exceeded when trying to connect', CONNECTION],
  ['Connection terminated', CONNECTION],
  ['FOREIGN KEY constraint failed', FOREIGN_KEY],
  ['database is locked', TIMEOUT],
  ['database table is locked', TIMEOUT],
]);
const MESSAGE_PREFIXES: readonly (readonly [string, Rule])[] = Object.freeze([
  Object.freeze<[string, Rule]>([UNIQUE_MESSAGE_PREFIX, UNIQUE]),
  Object.freeze<[string, Rule]>(['NOT NULL constraint failed: ', NOT_NULL]),
  Object.freeze<[string, Rule]>(['CHECK constraint failed: ', CHECK]),
]);

function protocolVerdict(code: string | undefined): Verdict | undefined {
  if (code?.startsWith(MYSQL_PROTOCOL_PREFIX) !== true) return undefined;
  const rule = MYSQL_PROTOCOL_CODES.get(code);
  return rule === undefined ? otherVerdict(code) : verdictOf(rule, code);
}

function duplicateKeyOf(error: unknown): string | undefined {
  const text = textOf(ownValue(error, 'sqlMessage')) ?? textOf(ownValue(error, 'message'));
  return nameIn(/for key '([^']*)'/.exec(text ?? '')?.[1]);
}

function mysqlVerdict(error: unknown): Verdict | undefined {
  const errno = ownValue(error, 'errno');
  const state = textOf(ownValue(error, 'sqlState'));
  const protocol = protocolVerdict(textOf(ownValue(error, 'code')));
  const described = state ?? textOf(ownValue(error, 'sqlMessage'));
  if (typeof errno !== 'number' || described === undefined) return protocol;
  const rule = MYSQL_ERRNOS.get(errno);
  if (rule !== undefined) {
    const constraint = rule === UNIQUE ? duplicateKeyOf(error) : undefined;
    return verdictOf(rule, String(errno), constraint);
  }
  if (state === MYSQL_SERIALIZATION_STATE) return verdictOf(SERIALIZATION, state);
  return protocol ?? otherVerdict(String(errno));
}

interface SqliteCode {
  readonly value: number;
  readonly text: string;
}

function sqliteNumberOf(name: string): number {
  const primary = name.split('_', 2).join('_');
  return SQLITE_EXTENDED_NAMES.get(name) ?? SQLITE_PRIMARY_NAMES.get(primary) ?? SQLITE_OTHER_CODE;
}

function sqliteCodeOf(field: unknown): readonly SqliteCode[] {
  if (typeof field === 'number' && Number.isInteger(field) && field > 0) {
    return [{ value: field, text: String(field) }];
  }
  if (typeof field !== 'string' || !field.startsWith(SQLITE_PREFIX)) return [];
  return [{ value: sqliteNumberOf(field), text: field }];
}

function isSqliteError(error: unknown): boolean {
  if (ownValue(error, 'code') === SQLITE_GENERIC_ERROR) return true;
  if (SQLITE_ERROR_NAMES.has(ownValue(error, 'name'))) return true;
  if (SQLITE_NUMBER_FIELDS.some((key) => typeof ownValue(error, key) === 'number')) return true;
  return SQLITE_FIELDS.some((key) => {
    const field = ownValue(error, key);
    return typeof field === 'string' && field.startsWith(SQLITE_PREFIX);
  });
}

function mostSpecificCodeOf(error: unknown): SqliteCode | undefined {
  const codes = SQLITE_FIELDS.flatMap((key) => sqliteCodeOf(ownValue(error, key)));
  return (
    codes.find((code) => SQLITE_UNIQUE_CODES.has(code.value)) ??
    codes.find((code) => code.value > SQLITE_PRIMARY_MASK) ??
    codes[0]
  );
}

function uniqueNameOf(error: unknown): string | undefined {
  const given = nameIn(ownValue(error, 'constraint'));
  if (given !== undefined) return given;
  const message = textOf(ownValue(error, 'message')) ?? '';
  const start = message.indexOf(UNIQUE_MESSAGE_PREFIX);
  return start < 0 ? undefined : nameIn(message.slice(start + UNIQUE_MESSAGE_PREFIX.length));
}

function sqliteVerdict(error: unknown): Verdict | undefined {
  if (!isSqliteError(error)) return undefined;
  const code = mostSpecificCodeOf(error);
  if (code === undefined) return undefined;
  if (SQLITE_UNIQUE_CODES.has(code.value)) {
    return verdictOf(UNIQUE, code.text, uniqueNameOf(error));
  }
  const rule =
    SQLITE_EXTENDED_RULES.get(code.value) ??
    SQLITE_PRIMARY_RULES.get(code.value & SQLITE_PRIMARY_MASK);
  if (rule === undefined) return otherVerdict(code.text);
  return verdictOf(rule, code.text, nameIn(ownValue(error, 'constraint')));
}

function socketVerdict(error: unknown): Verdict | undefined {
  const code = textOf(ownValue(error, 'code'));
  return code !== undefined && SOCKET_CODES.has(code) ? verdictOf(CONNECTION, code) : undefined;
}

function postgresVerdict(error: unknown): Verdict | undefined {
  const code = textOf(ownValue(error, 'code'));
  if (code?.length !== SQLSTATE_LENGTH || !/^[0-9A-Z]+$/.test(code)) return undefined;
  const rule =
    POSTGRES_CODES.get(code) ?? POSTGRES_CLASSES.get(code.slice(0, SQLSTATE_CLASS_LENGTH));
  if (rule === undefined) return otherVerdict(code);
  return verdictOf(rule, code, nameIn(ownValue(error, 'constraint')));
}

function messageVerdict(error: unknown): Verdict | undefined {
  const message = textOf(ownValue(error, 'message'));
  if (message === undefined) return undefined;
  const rule =
    EXACT_MESSAGES.get(message) ??
    MESSAGE_PREFIXES.find(([prefix]) => message.startsWith(prefix))?.[1];
  if (rule === undefined) return undefined;
  return verdictOf(rule, undefined, rule === UNIQUE ? uniqueNameOf(error) : undefined);
}

const SEEN_FIELDS: readonly string[] = Object.freeze([
  'name',
  'message',
  'code',
  'number',
  'constraint',
  'errno',
  'sqlState',
  'sqlMessage',
  'errcode',
  'rawCode',
  'extendedCode',
  'cause',
  'query',
  'params',
]);

interface DriverError {
  readonly cause: unknown;
  readonly seen: Readonly<Record<string, unknown>>;
}

function seenIn(source: unknown): DriverError {
  const fields = Object.fromEntries(SEEN_FIELDS.map((key) => [key, ownValue(source, key)]));
  const seen = { ...fields, className: mssqlClassOf(source, fields['name']) };
  return { cause: source, seen };
}

function driverErrorOf(thrown: unknown): DriverError {
  const outer = seenIn(thrown);
  const { cause, name, query, params } = outer.seen;
  if (cause === undefined || cause === thrown) return outer;
  const shaped = typeof query === 'string' && typeof ownValue(params, 'length') === 'number';
  return name === 'DrizzleQueryError' || shaped ? seenIn(cause) : outer;
}

function fieldsOf(
  cause: unknown,
  seen: Readonly<Record<string, unknown>>,
  code: string | undefined,
): DatabaseFailureFields {
  const message = textOf(seen['message']);
  return {
    cause,
    ...(message === undefined ? {} : { message }),
    ...(code === undefined ? {} : { code }),
  };
}

function constraintOf(constraint: string | undefined): { readonly constraint?: string } {
  return constraint === undefined ? {} : { constraint };
}

function lostConnectionOf(fields: DatabaseFailureFields, commitSent: boolean): DatabaseFailure {
  return commitSent ? new CommitOutcomeUnknown(fields) : new ConnectionFailed(fields);
}

function failureOf(error: DriverError, verdict: Verdict, commitSent: boolean): DatabaseFailure {
  const fields = fieldsOf(error.cause, error.seen, verdict.code);
  switch (verdict.tag) {
    case 'UniqueViolation':
      return new UniqueViolation({ ...fields, ...constraintOf(verdict.constraint) });
    case 'ConstraintViolation':
      return new ConstraintViolation({
        ...fields,
        ...constraintOf(verdict.constraint),
        kind: verdict.kind,
      });
    case 'Deadlock':
      return new Deadlock(fields);
    case 'SerializationFailure':
      return new SerializationFailure(fields);
    case 'DatabaseTimeout':
      return new DatabaseTimeout(fields);
    case 'ConnectionFailed':
      return lostConnectionOf(fields, commitSent);
    case 'DatabaseError':
      return new DatabaseError(fields);
    default:
      return verdict satisfies never;
  }
}

function commitSentIn(options: ClassifyOptions | undefined): boolean {
  const sent = settleSync(() => options?.commitSent);
  return sent.kind !== 'ok' || sent.value === true;
}

function restVerdict(seen: unknown): Verdict | undefined {
  return isSqliteError(seen) ? undefined : mssqlRestVerdict(seen);
}

function verdictIn(seen: unknown): Verdict {
  return (
    mssqlVerdict(seen) ??
    mysqlVerdict(seen) ??
    sqliteVerdict(seen) ??
    socketVerdict(seen) ??
    postgresVerdict(seen) ??
    restVerdict(seen) ??
    messageVerdict(seen) ?? { tag: 'DatabaseError' }
  );
}

/** The failure for what a Postgres, MySQL, SQLite or SQL Server driver threw; it never throws itself. @see https://better-effect.dev/api/sql-pg/toDatabaseFailure */
export function toDatabaseFailure(thrown: unknown, options?: ClassifyOptions): DatabaseFailure {
  const error = driverErrorOf(thrown);
  return failureOf(error, verdictIn(error.seen), commitSentIn(options));
}
