import type { ImportExtension, ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';

const BODY = `
/** Which rule of the database a ConstraintViolation broke. */
export type ConstraintKind =
  'foreign-key' | 'not-null' | 'check' | 'exclusion' | 'trigger' | 'other';

/** What every database failure carries: the driver error, its message and the deciding code. */
export interface DatabaseFailureFields {
  readonly cause: unknown;
  readonly message?: string;
  readonly code?: string;
}

/** Fields of a failure that can name the broken constraint. */
export interface ConstraintFields extends DatabaseFailureFields {
  readonly constraint?: string;
}

/** Fields of a ConstraintViolation. */
export interface ConstraintViolationFields extends ConstraintFields {
  readonly kind: ConstraintKind;
}

/** A database failure as it is serialised: no cause, no stack. */
export type DatabaseFailureJson<Tag extends string> = {
  readonly name: Tag;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
};

/** How toDatabaseFailure reads a lost connection. */
export interface ClassifyOptions {
  readonly commitSent?: boolean;
}

function wireOf<Tag extends string>(failure: DatabaseFailureJson<Tag>): DatabaseFailureJson<Tag> {
  const { name, message, code, constraint } = failure;
  return {
    name,
    message,
    ...(code === undefined ? {} : { code }),
    ...(constraint === undefined ? {} : { constraint }),
  };
}

/** A unique or primary key already holds the value. */
export class UniqueViolation extends NamedError('UniqueViolation')<ConstraintFields> {
  override toJSON(): DatabaseFailureJson<'UniqueViolation'> {
    return wireOf(this);
  }
}

/** Another constraint of the database was broken. */
export class ConstraintViolation extends NamedError(
  'ConstraintViolation',
)<ConstraintViolationFields> {
  override toJSON(): DatabaseFailureJson<'ConstraintViolation'> {
    return wireOf(this);
  }
}

/** The database ended this transaction to break a deadlock. */
export class Deadlock extends NamedError('Deadlock')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'Deadlock'> {
    return wireOf(this);
  }
}

/** The transaction could not be serialised with the others. */
export class SerializationFailure extends NamedError(
  'SerializationFailure',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'SerializationFailure'> {
    return wireOf(this);
  }
}

/** A statement or a lock wait ran out of time; safe to repeat. */
export class DatabaseTimeout extends NamedError('DatabaseTimeout')<DatabaseFailureFields> {
  readonly transient = true;
  override toJSON(): DatabaseFailureJson<'DatabaseTimeout'> {
    return wireOf(this);
  }
}

/** The database could not be reached or the connection was lost; safe to repeat. */
export class ConnectionFailed extends NamedError('ConnectionFailed')<DatabaseFailureFields> {
  readonly transient = true;
  override toJSON(): DatabaseFailureJson<'ConnectionFailed'> {
    return wireOf(this);
  }
}

/** The connection was lost after COMMIT was sent: check whether it landed before repeating. */
export class CommitOutcomeUnknown extends NamedError(
  'CommitOutcomeUnknown',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'CommitOutcomeUnknown'> {
    return wireOf(this);
  }
}

/** Every other database failure. */
export class DatabaseError extends NamedError('DatabaseError')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'DatabaseError'> {
    return wireOf(this);
  }
}

/** The failures of the database airlocks. */
export type DatabaseFailure =
  | UniqueViolation
  | ConstraintViolation
  | Deadlock
  | SerializationFailure
  | DatabaseTimeout
  | ConnectionFailed
  | CommitOutcomeUnknown
  | DatabaseError;

type Verdict =
  | { readonly tag: 'UniqueViolation'; readonly code?: string; readonly constraint?: string }
  | {
      readonly tag: 'ConstraintViolation';
      readonly kind: ConstraintKind;
      readonly code?: string;
      readonly constraint?: string;
    }
  | {
      readonly tag: 'Deadlock' | 'SerializationFailure' | 'DatabaseTimeout';
      readonly code?: string;
    }
  | { readonly tag: 'ConnectionFailed' | 'DatabaseError'; readonly code?: string };

type Rule =
  | { readonly tag: 'ConstraintViolation'; readonly kind: ConstraintKind }
  | {
      readonly tag:
        | 'UniqueViolation'
        | 'Deadlock'
        | 'SerializationFailure'
        | 'DatabaseTimeout'
        | 'ConnectionFailed';
    };

const UNIQUE: Rule = Object.freeze({ tag: 'UniqueViolation' });
const DEADLOCK: Rule = Object.freeze({ tag: 'Deadlock' });
const SERIALIZATION: Rule = Object.freeze({ tag: 'SerializationFailure' });
const TIMEOUT: Rule = Object.freeze({ tag: 'DatabaseTimeout' });
const CONNECTION: Rule = Object.freeze({ tag: 'ConnectionFailed' });
const FOREIGN_KEY: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'foreign-key' });
const NOT_NULL: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'not-null' });
const CHECK: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'check' });
const EXCLUSION: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'exclusion' });
const TRIGGER: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'trigger' });
const OTHER_CONSTRAINT: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'other' });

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
const SQLITE_FIELDS: readonly string[] = ['code', 'errno', 'errcode', 'rawCode', 'extendedCode'];
const SQLITE_NUMBER_FIELDS: readonly string[] = ['errcode', 'rawCode'];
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
const MESSAGE_PREFIXES: ReadonlyArray<readonly [string, Rule]> = [
  [UNIQUE_MESSAGE_PREFIX, UNIQUE],
  ['NOT NULL constraint failed: ', NOT_NULL],
  ['CHECK constraint failed: ', CHECK],
];

function ownValue(source: unknown, key: string): unknown {
  if (typeof source !== 'object' || source === null) return undefined;
  try {
    const value: unknown = Object.getOwnPropertyDescriptor(source, key)?.value;
    return value;
  } catch {
    return undefined;
  }
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function nameIn(value: unknown): string | undefined {
  return typeof value === 'string' ? textOf(value.trim()) : undefined;
}

function verdictOf(rule: Rule, code: string | undefined, constraint?: string): Verdict {
  const coded = code === undefined ? {} : { code };
  const named = constraint === undefined ? {} : { constraint };
  if (rule.tag === 'ConstraintViolation') return { ...rule, ...coded, ...named };
  if (rule.tag === 'UniqueViolation') return { ...rule, ...coded, ...named };
  return { ...rule, ...coded };
}

function otherVerdict(code: string): Verdict {
  return { tag: 'DatabaseError', code };
}

function protocolVerdict(code: string | undefined): Verdict | undefined {
  if (code === undefined || !code.startsWith(MYSQL_PROTOCOL_PREFIX)) return undefined;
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
  if (state === MYSQL_SERIALIZATION_STATE) return verdictOf(SERIALIZATION, String(errno));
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
  if (code === undefined || code.length !== SQLSTATE_LENGTH || !/^[0-9A-Z]+$/.test(code)) {
    return undefined;
  }
  const rule = POSTGRES_CODES.get(code) ?? POSTGRES_CLASSES.get(code.slice(0, SQLSTATE_CLASS_LENGTH));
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

function driverErrorOf(thrown: unknown): unknown {
  const wrapped = ownValue(thrown, 'cause');
  if (wrapped === undefined) return thrown;
  const named = ownValue(thrown, 'name') === 'DrizzleQueryError';
  const shaped =
    typeof ownValue(thrown, 'query') === 'string' &&
    typeof ownValue(ownValue(thrown, 'params'), 'length') === 'number';
  return named || shaped ? wrapped : thrown;
}

function failureOf(cause: unknown, verdict: Verdict, commitSent: boolean): DatabaseFailure {
  const message = textOf(ownValue(cause, 'message'));
  const fields: DatabaseFailureFields = {
    cause,
    ...(message === undefined ? {} : { message }),
    ...(verdict.code === undefined ? {} : { code: verdict.code }),
  };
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
      return commitSent ? new CommitOutcomeUnknown(fields) : new ConnectionFailed(fields);
    case 'DatabaseError':
      return new DatabaseError(fields);
  }
}

function constraintOf(constraint: string | undefined): { readonly constraint?: string } {
  return constraint === undefined ? {} : { constraint };
}

/** The failure for what a Postgres, MySQL or SQLite driver threw; it never throws itself. */
export function toDatabaseFailure(cause: unknown, options?: ClassifyOptions): DatabaseFailure {
  const error = driverErrorOf(cause);
  const verdict = mysqlVerdict(error) ??
    sqliteVerdict(error) ??
    socketVerdict(error) ??
    postgresVerdict(error) ??
    messageVerdict(error) ?? { tag: 'DatabaseError' };
  return failureOf(error, verdict, options?.commitSent === true);
}
`;

/** The text of `airlocks/sql-failures.ts`: the database failure classes and their classifier. */
export function sqlFailuresText(options: {
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}): string {
  const imports = importLines(options.importStyle, [{ from: 'core', values: ['NamedError'] }]);
  return `${imports.join('\n')}\n${BODY}`;
}
