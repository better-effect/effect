import { describe, expect, it } from '@rstest/core';
import { NamedError, unreachable } from '@better-effect/core';
import { ConstraintViolation, UniqueViolation, toDatabaseFailure } from '../src/index.ts';
import type { DatabaseFailure } from '../src/index.ts';

interface Expected {
  readonly name: string;
  readonly code?: string | undefined;
  readonly constraint?: string | undefined;
  readonly kind?: string | undefined;
}

interface Row {
  readonly label: string;
  readonly thrown: Readonly<Record<string, unknown>>;
  readonly expected: Expected;
}

class DriverError extends NamedError('DriverError')<{
  readonly message: string;
  readonly code?: string;
}> {}

const UNIQUE_MESSAGE = 'UNIQUE constraint failed: users.email';
const UNIQUE_NAME = 'users.email';
const DUPLICATE_MESSAGE = "Duplicate entry 'a@b.c' for key 'users.email'";

function pg(code: string, name: string, kind?: string): Row {
  return { label: code, thrown: { code, message: `pg ${code}` }, expected: { name, code, kind } };
}

function mysql(errno: number, name: string, sqlState = 'HY000', kind?: string): Row {
  const code = String(errno);
  const message = `mysql ${code}`;
  return {
    label: code,
    thrown: { errno, sqlState, sqlMessage: message, message },
    expected: { name, code, kind },
  };
}

function mysqlDuplicate(errno: number): Row {
  const thrown = {
    errno,
    sqlState: '23000',
    sqlMessage: DUPLICATE_MESSAGE,
    message: DUPLICATE_MESSAGE,
  };
  const code = String(errno);
  return {
    label: code,
    thrown,
    expected: { name: 'UniqueViolation', code, constraint: UNIQUE_NAME },
  };
}

function sqlite(errcode: number, name: string, kind?: string): Row {
  const code = String(errcode);
  return {
    label: code,
    thrown: { code: 'ERR_SQLITE_ERROR', errcode, message: `sqlite ${code}` },
    expected: { name, code, kind },
  };
}

function sqliteName(code: string, name: string, kind?: string): Row {
  return {
    label: code,
    thrown: { name: 'SqliteError', code, message: `sqlite ${code}` },
    expected: { name, code, kind },
  };
}

function sqliteUnique(label: string, fields: Readonly<Record<string, unknown>>): Row {
  return {
    label,
    thrown: { name: 'SqliteError', message: UNIQUE_MESSAGE, ...fields },
    expected: { name: 'UniqueViolation', code: '2067', constraint: UNIQUE_NAME },
  };
}

function coded(code: string, name: string): Row {
  return { label: code, thrown: { code, message: `driver ${code}` }, expected: { name, code } };
}

function worded(message: string, name: string, more: Omit<Expected, 'name'> = {}): Row {
  return { label: message, thrown: { message }, expected: { name, ...more } };
}

const CONSTRAINT = 'ConstraintViolation';
const TIMEOUT = 'DatabaseTimeout';
const CONNECTION = 'ConnectionFailed';

const PG_TABLE: readonly Row[] = [
  pg('23505', 'UniqueViolation'),
  pg('23502', CONSTRAINT, 'not-null'),
  pg('23503', CONSTRAINT, 'foreign-key'),
  pg('23001', CONSTRAINT, 'foreign-key'),
  pg('23514', CONSTRAINT, 'check'),
  pg('23P01', CONSTRAINT, 'exclusion'),
  pg('40P01', 'Deadlock'),
  pg('40001', 'SerializationFailure'),
  ...['57014', '55P03', '25P03'].map((code) => pg(code, TIMEOUT)),
  ...['57P01', '57P02', '57P03', '53300'].map((code) => pg(code, CONNECTION)),
];

const PG_FALLBACKS: readonly Row[] = [
  ...['08000', '08001', '08003', '08004', '08006', '08P01'].map((code) => pg(code, CONNECTION)),
  ...['23000', '23999'].map((code) => pg(code, CONSTRAINT, 'other')),
  ...['28P01', '42601', '22P02'].map((code) => pg(code, 'DatabaseError')),
];

const MYSQL_ROWS: readonly Row[] = [
  ...[1062, 1586].map((errno) => mysqlDuplicate(errno)),
  ...[1451, 1452, 1216, 1217].map((errno) => mysql(errno, CONSTRAINT, '23000', 'foreign-key')),
  mysql(1048, CONSTRAINT, '23000', 'not-null'),
  mysql(3819, CONSTRAINT, '23000', 'check'),
  mysql(1213, 'Deadlock', '40001'),
  ...[1205, 3024, 1969].map((errno) => mysql(errno, TIMEOUT)),
  ...[1040, 1053, 2002, 2003, 2006, 2013].map((errno) => mysql(errno, CONNECTION)),
  ...[1045, 1064].map((errno) => mysql(errno, 'DatabaseError')),
  coded('PROTOCOL_SEQUENCE_TIMEOUT', TIMEOUT),
  coded('PROTOCOL_CONNECTION_LOST', CONNECTION),
  coded('PROTOCOL_PACKETS_OUT_OF_ORDER', 'DatabaseError'),
];

const SQLITE_ROWS: readonly Row[] = [
  sqlite(1555, 'UniqueViolation'),
  sqlite(1299, CONSTRAINT, 'not-null'),
  sqlite(787, CONSTRAINT, 'foreign-key'),
  sqlite(275, CONSTRAINT, 'check'),
  sqlite(1811, CONSTRAINT, 'trigger'),
  sqlite(19, CONSTRAINT, 'other'),
  ...[5, 6, 517, 262].map((errcode) => sqlite(errcode, TIMEOUT)),
  ...[14, 270].map((errcode) => sqlite(errcode, CONNECTION)),
  sqlite(1, 'DatabaseError'),
  sqliteName('SQLITE_CONSTRAINT_PRIMARYKEY', 'UniqueViolation'),
  sqliteName('SQLITE_CONSTRAINT_NOTNULL', CONSTRAINT, 'not-null'),
  sqliteName('SQLITE_CONSTRAINT_FOREIGNKEY', CONSTRAINT, 'foreign-key'),
  sqliteName('SQLITE_CONSTRAINT_CHECK', CONSTRAINT, 'check'),
  sqliteName('SQLITE_CONSTRAINT_TRIGGER', CONSTRAINT, 'trigger'),
  sqliteName('SQLITE_CONSTRAINT', CONSTRAINT, 'other'),
  sqliteName('SQLITE_BUSY', TIMEOUT),
  sqliteName('SQLITE_LOCKED', TIMEOUT),
  sqliteName('SQLITE_CANTOPEN', CONNECTION),
  sqliteName('SQLITE_MISUSE', 'DatabaseError'),
  sqliteUnique('2067 in errcode', { errcode: 2067 }),
  sqliteUnique('2067 in rawCode', { rawCode: 2067 }),
  sqliteUnique('2067 in extendedCode', { extendedCode: 2067 }),
  sqliteUnique('2067 in errno', { errno: 2067 }),
  sqliteUnique('2067 in code', { code: 2067 }),
  sqliteUnique('2067 beside the generic code 19', { code: 19, errcode: 2067 }),
];

const SOCKET_ROWS: readonly Row[] = [
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
].map((code) => coded(code, CONNECTION));

const MESSAGE_ROWS: readonly Row[] = [
  worded('timeout exceeded when trying to connect', CONNECTION),
  worded('Connection terminated', CONNECTION),
  worded(UNIQUE_MESSAGE, 'UniqueViolation', { constraint: UNIQUE_NAME }),
  worded('NOT NULL constraint failed: users.name', CONSTRAINT, { kind: 'not-null' }),
  worded('FOREIGN KEY constraint failed', CONSTRAINT, { kind: 'foreign-key' }),
  worded('CHECK constraint failed: positive', CONSTRAINT, { kind: 'check' }),
  worded('database is locked', TIMEOUT),
  worded('database table is locked', TIMEOUT),
  worded('something else', 'DatabaseError'),
];

const LOST_ROWS: readonly Row[] = [
  pg('08006', CONNECTION),
  pg('57P01', CONNECTION),
  mysql(2013, CONNECTION),
  sqlite(14, CONNECTION),
  coded('ECONNRESET', CONNECTION),
  worded('Connection terminated', CONNECTION),
];

const KEPT_ROWS: readonly Row[] = [
  pg('23505', 'UniqueViolation'),
  pg('40P01', 'Deadlock'),
  pg('57014', TIMEOUT),
  pg('42601', 'DatabaseError'),
];

function describedOf(failure: DatabaseFailure): Expected {
  const named = failure instanceof UniqueViolation || failure instanceof ConstraintViolation;
  return {
    name: failure.name,
    code: failure.code,
    constraint: named ? failure.constraint : undefined,
    kind: failure instanceof ConstraintViolation ? failure.kind : undefined,
  };
}

function expectRow(row: Row): void {
  const failure = toDatabaseFailure(row.thrown);
  expect(describedOf(failure)).toEqual(row.expected);
  expect(failure.cause).toBe(row.thrown);
  expect(failure.message).toBe(row.thrown['message']);
}

describe('sql-pg/classify', () => {
  it('[SQK-01] [regression] a pg 23505 error is a UniqueViolation with its code, constraint, cause and message', () => {
    const thrown = { code: '23505', constraint: 'users_email_key', message: 'duplicate key value' };
    const failure = toDatabaseFailure(thrown);
    expect(failure).toBeInstanceOf(UniqueViolation);
    expect(describedOf(failure)).toEqual({
      name: 'UniqueViolation',
      code: '23505',
      constraint: 'users_email_key',
    });
    expect(failure.cause).toBe(thrown);
    expect(failure.message).toBe('duplicate key value');
  });

  for (const row of PG_TABLE) {
    it(`[SQK-02] [regression] the listed SQLSTATE ${row.label} gives ${row.expected.name}`, () => {
      expectRow(row);
    });
  }

  for (const row of PG_FALLBACKS) {
    it(`[SQK-03] [regression] the unlisted SQLSTATE ${row.label} gives ${row.expected.name} by its class`, () => {
      expectRow(row);
    });
  }

  for (const row of MYSQL_ROWS) {
    it(`[SQK-04] [regression] the MySQL code ${row.label} gives ${row.expected.name}`, () => {
      expectRow(row);
    });
  }

  it('[SQK-05] [regression] an unlisted MySQL number with SQLSTATE 40001 is a SerializationFailure', () => {
    const failure = toDatabaseFailure({ errno: 1180, sqlState: '40001', message: 'commit failed' });
    expect(describedOf(failure)).toEqual({ name: 'SerializationFailure', code: '40001' });
  });

  for (const row of SQLITE_ROWS) {
    it(`[SQK-06] [regression] the SQLite code ${row.label} gives ${row.expected.name}`, () => {
      expectRow(row);
    });
  }

  it('[SQK-07] [regression] the constraint field wins over the name in the message and is trimmed', () => {
    const failure = toDatabaseFailure({
      code: 'ERR_SQLITE_ERROR',
      errcode: 2067,
      constraint: '  orders.number  ',
      message: UNIQUE_MESSAGE,
    });
    expect(describedOf(failure)).toEqual({
      name: 'UniqueViolation',
      code: '2067',
      constraint: 'orders.number',
    });
  });

  for (const row of SOCKET_ROWS) {
    it(`[SQK-08] [regression] the socket code ${row.label} gives ${row.expected.name}`, () => {
      expectRow(row);
    });
  }

  it('[SQK-09] [regression] an Error instance is read in the same way as a plain object', () => {
    const thrown = new DriverError({ code: 'ECONNRESET', message: 'read ECONNRESET' });
    const failure = toDatabaseFailure(thrown);
    expect(describedOf(failure)).toEqual({ name: CONNECTION, code: 'ECONNRESET' });
    expect(failure.cause).toBe(thrown);
    expect(failure.message).toBe('read ECONNRESET');
  });

  for (const row of MESSAGE_ROWS) {
    it(`[SQK-10] [regression] with no code, the message "${row.label}" gives ${row.expected.name}`, () => {
      expectRow(row);
    });
  }
});

describe('sql-pg/classify/inputs', () => {
  for (const row of LOST_ROWS) {
    it(`[SQK-11] [regression] ${row.label} after COMMIT was sent gives CommitOutcomeUnknown`, () => {
      const failure = toDatabaseFailure(row.thrown, { commitSent: true });
      expect(describedOf(failure)).toEqual({ ...row.expected, name: 'CommitOutcomeUnknown' });
      expect(failure.cause).toBe(row.thrown);
    });

    it(`[SQK-12] [regression] ${row.label} with commitSent false stays ConnectionFailed`, () => {
      const failure = toDatabaseFailure(row.thrown, { commitSent: false });
      expect(describedOf(failure)).toEqual(row.expected);
    });
  }

  for (const row of KEPT_ROWS) {
    it(`[SQK-13] [regression] commitSent does not change ${row.label}, which is no lost connection`, () => {
      const failure = toDatabaseFailure(row.thrown, { commitSent: true });
      expect(describedOf(failure)).toEqual(row.expected);
    });
  }

  it('[SQK-14] [regression] commitSent is read once', () => {
    let reads = 0;
    const options = {
      get commitSent(): boolean {
        reads += 1;
        return true;
      },
    };
    expect(toDatabaseFailure({ code: '08006' }, options).name).toBe('CommitOutcomeUnknown');
    expect(reads).toBe(1);
  });

  it('[SQK-15] [regression] a DrizzleQueryError is unwrapped: the cause is the inner driver error', () => {
    const cause = { code: '23505', constraint: 'users_email_key', message: 'duplicate key value' };
    const failure = toDatabaseFailure({ name: 'DrizzleQueryError', message: 'failed', cause });
    expect(describedOf(failure)).toEqual({
      name: 'UniqueViolation',
      code: '23505',
      constraint: 'users_email_key',
    });
    expect(failure.cause).toBe(cause);
    expect(failure.message).toBe('duplicate key value');
  });

  it('[SQK-16] [regression] a wrapper with a query and params is unwrapped by its shape', () => {
    const cause = { code: '40P01', message: 'deadlock detected' };
    const failure = toDatabaseFailure({ query: 'update users', params: [], cause });
    expect(failure.name).toBe('Deadlock');
    expect(failure.cause).toBe(cause);
  });

  it('[SQK-17] [regression] any other error with a cause is not unwrapped', () => {
    const thrown = { message: 'request failed', cause: { code: '23505' } };
    const failure = toDatabaseFailure(thrown);
    expect(failure.name).toBe('DatabaseError');
    expect(failure.cause).toBe(thrown);
  });

  for (const thrown of [null, undefined, '23505', 23_505]) {
    it(`[SQK-18] [regression] the thrown ${typeof thrown} ${String(thrown)} is a DatabaseError that keeps it`, () => {
      const failure = toDatabaseFailure(thrown);
      expect(describedOf(failure)).toEqual({ name: 'DatabaseError' });
      expect(failure.cause).toBe(thrown);
      expect(failure.message).toBe('DatabaseError');
    });
  }

  it('[SQK-19] [regression] a throwing getter is never called and gives a DatabaseError', () => {
    let calls = 0;
    const thrown = {
      get code(): string {
        calls += 1;
        return unreachable('the getter ran');
      },
    };
    const failure = toDatabaseFailure(thrown);
    expect(failure.name).toBe('DatabaseError');
    expect(failure.cause).toBe(thrown);
    expect(calls).toBe(0);
  });

  it('[SQK-20] [regression] a Proxy whose traps throw gives a DatabaseError', () => {
    const thrown = new Proxy(
      {},
      {
        get: () => unreachable('the get trap ran'),
        getOwnPropertyDescriptor: () => unreachable('the descriptor trap ran'),
      },
    );
    const failure = toDatabaseFailure(thrown);
    expect(failure.name).toBe('DatabaseError');
    expect(Object.is(failure.cause, thrown)).toBe(true);
  });

  it('[SQK-21] [regression] a frozen object is classified and kept as the cause', () => {
    const plain = Object.freeze({ detail: 'nothing known' });
    const known = Object.freeze({ code: '23505', message: 'duplicate key value' });
    expect(toDatabaseFailure(plain).name).toBe('DatabaseError');
    expect(toDatabaseFailure(plain).cause).toBe(plain);
    expect(toDatabaseFailure(known).name).toBe('UniqueViolation');
    expect(toDatabaseFailure(known).cause).toBe(known);
  });

  for (const message of ['', 42]) {
    it(`[SQK-22] [regression] the unusable message ${JSON.stringify(message)} is replaced by the class name`, () => {
      const failure = toDatabaseFailure({ code: '42601', message });
      expect(describedOf(failure)).toEqual({ name: 'DatabaseError', code: '42601' });
      expect(failure.message).toBe('DatabaseError');
    });
  }
});
