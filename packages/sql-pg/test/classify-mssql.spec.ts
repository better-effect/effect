import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { toDatabaseFailure } from '../src/index.ts';
import {
  CONNECTION,
  OTHER,
  TIMEOUT,
  changing,
  client,
  describedOf,
  driverError,
  expectRow,
} from './support/classify-mssql.ts';
import type { Expected, Row } from './support/classify-mssql.ts';

const UNIQUE = 'UniqueViolation';
const CONSTRAINT = 'ConstraintViolation';

const duplicateKey = (quoted: string, kind = 'UNIQUE KEY', value = '1'): string =>
  `Violation of ${kind} constraint ${quoted}. Cannot insert duplicate key in object 'dbo.users'. The duplicate key value is (${value}).`;
const duplicateRow = (quoted: string, object = 'dbo.users', value = '1'): string =>
  `Cannot insert duplicate key row in object '${object}' with unique index ${quoted}. The duplicate key value is (${value}).`;
const conflict = (kind: string, name: string): string =>
  `The INSERT statement conflicted with the ${kind} constraint "${name}". The conflict occurred in database "app", table "dbo.users", column 'id'.`;

function server(id: string, number: number, message: string, expected: Expected): Row {
  const fields = { code: 'EREQUEST', number, message };
  const code = String(number);
  return {
    id,
    label: `the number ${code} with the message "${message}"`,
    thrown: driverError('RequestError', fields),
    expected: { code, ...expected },
  };
}

const SERVER_ROWS: readonly Row[] = [
  server('SQ-22', 2627, duplicateKey("'UQ_users_email'"), {
    name: UNIQUE,
    constraint: 'UQ_users_email',
  }),
  server('SQ-23', 2627, duplicateKey("'PK_users'", 'PRIMARY KEY'), {
    name: UNIQUE,
    constraint: 'PK_users',
  }),
  server('SQ-24', 2601, duplicateRow("'IX_users'"), { name: UNIQUE, constraint: 'IX_users' }),
  server('SQ-25', 547, conflict('FOREIGN KEY', 'FK_orders'), {
    name: CONSTRAINT,
    constraint: 'FK_orders',
    kind: 'foreign-key',
  }),
  server('SQ-26', 547, conflict('REFERENCE', 'FK_orders'), {
    name: CONSTRAINT,
    constraint: 'FK_orders',
    kind: 'foreign-key',
  }),
  server('SQ-27', 547, conflict('CHECK', 'CK_age'), {
    name: CONSTRAINT,
    constraint: 'CK_age',
    kind: 'check',
  }),
  server('SQ-28', 547, 'text in another language', { name: CONSTRAINT, kind: 'other' }),
  server('SQ-29', 515, "Cannot insert the value NULL into column 'name'", {
    name: CONSTRAINT,
    kind: 'not-null',
  }),
  server('SQ-30', 1205, 'deadlock victim', { name: 'Deadlock' }),
  server('SQ-31', 3960, 'snapshot update conflict', { name: 'SerializationFailure' }),
  server('SQ-32', 1222, 'lock request time out', { name: TIMEOUT }),
  server('SQ-39', 18_456, 'login failed', { name: OTHER }),
  server('SQ-53', 2627, duplicateKey(`'UQ_a"b'`), { name: UNIQUE, constraint: 'UQ_a"b' }),
  server('SQ-54', 2601, duplicateRow(`'IX_a"b'`), { name: UNIQUE, constraint: 'IX_a"b' }),
  server('SQ-55', 2627, duplicateKey(`'UQ_a"`), { name: UNIQUE }),
  server('SQ-56', 2601, duplicateRow(`'IX_a"`), { name: UNIQUE }),
  server('SQ-64', 2627, duplicateKey("'UQ_O'Brien'"), { name: UNIQUE, constraint: "UQ_O'Brien" }),
  server('SQ-65', 2601, duplicateRow("'UQ_O'Brien'"), { name: UNIQUE, constraint: "UQ_O'Brien" }),
  server('SQ-66', 2627, "Violation of UNIQUE KEY constraint 'UQ_O'Brien'.", {
    name: UNIQUE,
    constraint: "UQ_O'Brien",
  }),
  server('SQ-67', 2601, "Cannot insert duplicate key row with unique index 'UQ_O'Brien'.", {
    name: UNIQUE,
    constraint: "UQ_O'Brien",
  }),
  server(
    'SQ-68',
    2627,
    `Violation of UNIQUE KEY constraint 'UQ_a". Cannot insert duplicate key in object 'dbo.users'.`,
    { name: UNIQUE },
  ),
];

const PHRASED_NAMES: readonly string[] = [
  'UQ. Cannot insert duplicate key seed',
  'UQ. The duplicate key value v2',
  'UQ. The conflict occurred v2',
  'UQ. The duplicate key values',
];
const IX_EMAIL: Expected = { name: UNIQUE, constraint: 'IX_email' };
const KEY_VALUE = "x'. Cannot insert duplicate key in object 'y";
const ROW_VALUE = "x' with unique index 'b'. The duplicate key value is (y";
const NAME_ROWS: readonly Row[] = [
  ...PHRASED_NAMES.flatMap((constraint) => [
    server('SQ-76', 2627, duplicateKey(`'${constraint}'`), { name: UNIQUE, constraint }),
    server('SQ-77', 2601, duplicateRow(`'${constraint}'`), { name: UNIQUE, constraint }),
  ]),
  ...["dbo.constraint 'a", "dbo.unique index 'b"].map((object) =>
    server('SQ-78', 2601, duplicateRow("'IX_email'", object), IX_EMAIL),
  ),
  server('SQ-79', 547, conflict('CHECK', 'CK. The conflict occurred v2'), {
    name: CONSTRAINT,
    constraint: 'CK. The conflict occurred v2',
    kind: 'check',
  }),
  server('SQ-80', 2627, duplicateKey("'UQ_a'", 'UNIQUE KEY', KEY_VALUE), {
    name: UNIQUE,
    constraint: 'UQ_a',
  }),
  server('SQ-80', 2601, duplicateRow("'IX_email'", 'dbo.users', ROW_VALUE), IX_EMAIL),
  server('SQ-81', 515, "Cannot insert the value NULL into column 'constraint 'a''", {
    name: CONSTRAINT,
    kind: 'not-null',
  }),
];

const CLIENT_ROWS: readonly Row[] = [
  client('SQ-33', 'RequestError', { code: 'ETIMEOUT' }, { name: TIMEOUT }),
  client('SQ-34', 'ConnectionError', { code: 'ETIMEOUT' }, { name: CONNECTION }),
  client('SQ-35', 'ConnectionError', { code: 'ESOCKET' }, { name: CONNECTION }),
  client('SQ-36', 'ConnectionError', { code: 'ECONNCLOSED' }, { name: CONNECTION }),
  client('SQ-37', 'RequestError', { code: 'ECLOSE' }, { name: CONNECTION }),
  client('SQ-40', 'ConnectionError', { code: 'ELOGIN' }, { name: OTHER }),
  client('SQ-42', 'Error', { code: 'EREQUEST', number: 1205 }, { name: 'Deadlock', code: '1205' }),
  client('SQ-50', 'ConnectionError', { code: 'ESOCKET', number: 1205 }, { name: CONNECTION }),
  client('SQ-57', 'RequestError', { name: 'Error', code: 'ETIMEOUT' }, { name: TIMEOUT }),
  client('SQ-58', 'ConnectionError', { name: 'Error', code: 'ETIMEOUT' }, { name: CONNECTION }),
  client('SQ-59', 'RequestError', { name: 'Error', code: 'ECLOSE' }, { name: CONNECTION }),
  {
    id: 'SQ-41',
    label: 'an own name RequestError and a message with no quoted name',
    thrown: { name: 'RequestError', number: 2627, message: 'duplicate' },
    expected: { name: UNIQUE, code: '2627' },
  },
];

const KEPT_ROWS: readonly Row[] = [
  client('SQ-38', 'ConnectionError', { code: 'ECONNREFUSED' }, { name: CONNECTION }),
  client(
    'SQ-44',
    'Error',
    { code: 'ETIMEOUT', syscall: 'queryA' },
    { name: OTHER, code: undefined },
  ),
  client('SQ-45', 'ConnectionError', { code: '40P01' }, { name: 'Deadlock' }),
  client(
    'SQ-51',
    'RequestError',
    { code: 'SQLITE_CONSTRAINT_UNIQUE', message: 'UNIQUE constraint failed: users.email' },
    { name: UNIQUE, constraint: 'users.email' },
  ),
  client(
    'SQ-52',
    'RequestError',
    { code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205, sqlState: 'HY000' },
    { name: TIMEOUT, code: '1205' },
  ),
  {
    id: 'SQ-43',
    label: 'the number 2627 on an error of no driver',
    thrown: driverError('Error', { number: 2627 }),
    expected: { name: OTHER },
  },
  {
    id: 'SQ-46',
    label: 'the MySQL errno 1205',
    thrown: driverError('Error', { errno: 1205, sqlState: 'HY000' }),
    expected: { name: TIMEOUT, code: '1205' },
  },
];

const LOST_IDS: readonly string[] = ['SQ-34', 'SQ-35', 'SQ-36', 'SQ-37', 'SQ-50', 'SQ-59'];
const NOT_LOST_IDS: readonly string[] = ['SQ-22', 'SQ-30', 'SQ-33', 'SQ-39'];

function rowsOf(ids: readonly string[]): readonly Row[] {
  return [...SERVER_ROWS, ...CLIENT_ROWS].filter((row) => ids.includes(row.id));
}

describe('sql-pg/classify-mssql', () => {
  for (const row of [...SERVER_ROWS, ...NAME_ROWS, ...CLIENT_ROWS]) {
    it(`[${row.id}] ${row.label} gives ${row.expected.name}`, () => {
      expectRow(row);
    });
  }

  for (const row of KEPT_ROWS) {
    it(`[${row.id}] [regression] ${row.label} gives ${row.expected.name}`, () => {
      expectRow(row);
    });
  }

  for (const row of rowsOf(LOST_IDS)) {
    it(`[SQ-48] ${row.id} after COMMIT was sent gives CommitOutcomeUnknown`, () => {
      const failure = toDatabaseFailure(row.thrown, { commitSent: true });
      expect(describedOf(failure)).toEqual({ ...row.expected, name: 'CommitOutcomeUnknown' });
    });
  }

  for (const row of rowsOf(NOT_LOST_IDS)) {
    it(`[SQ-62] ${row.id} after COMMIT was sent stays ${row.expected.name}`, () => {
      const failure = toDatabaseFailure(row.thrown, { commitSent: true });
      expect(describedOf(failure)).toEqual(row.expected);
    });
  }

  it('[SQ-47] [regression] no getter runs, also on the prototype, and a prototype trap that throws gives DatabaseError', () => {
    let calls = 0;
    const get = (): never => {
      calls += 1;
      return unreachable('the getter ran');
    };
    const parent = Object.defineProperties({}, { constructor: { get }, name: { get } });
    const thrown = Object.defineProperties(
      {},
      { code: { get }, number: { get }, message: { get } },
    );
    Reflect.setPrototypeOf(thrown, parent);
    const trapped = new Proxy({}, { getPrototypeOf: () => unreachable('the trap ran') });
    expect(toDatabaseFailure(thrown).name).toBe(OTHER);
    expect(toDatabaseFailure(trapped).name).toBe(OTHER);
    expect(calls).toBe(0);
  });

  it('[SQ-60] a message that changes between two reads gives one name and the same message', () => {
    const first = duplicateKey("'UQ_A'");
    const { thrown, reads } = changing({
      name: ['RequestError'],
      code: ['EREQUEST'],
      number: [2627],
      message: [first, duplicateKey("'UQ_B'")],
    });
    const failure = toDatabaseFailure(thrown);
    expect(describedOf(failure)).toEqual({ name: UNIQUE, code: '2627', constraint: 'UQ_A' });
    expect(failure.message).toBe(first);
    expect(Object.is(failure.cause, thrown)).toBe(true);
    expect(Math.max(...reads.values())).toBe(1);
  });

  it('[SQ-61] a code that changes between two reads is read once and the Postgres rule gets the first', () => {
    const { thrown, reads } = changing({ code: ['40P01', '23505'], message: ['first', 'second'] });
    const failure = toDatabaseFailure(thrown);
    expect(describedOf(failure)).toEqual({ name: 'Deadlock', code: '40P01' });
    expect(failure.message).toBe('first');
    expect(Object.is(failure.cause, thrown)).toBe(true);
    expect(Math.max(...reads.values())).toBe(1);
  });
});
