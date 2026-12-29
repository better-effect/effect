import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/core';
import { ConstraintViolation, toDatabaseFailure } from '../src/index.ts';
import type { ClassifyOptions } from '../src/index.ts';

interface Wanted {
  readonly name: string;
  readonly code?: string;
  readonly constraint?: string;
  readonly kind?: string;
}

interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly thrown: unknown;
  readonly wanted: Wanted;
  readonly commitSent?: boolean;
  readonly regression?: boolean;
}

function driverError(
  className: string,
  fields: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  function driverConstructor(): void {}
  const constructor = Object.defineProperty(driverConstructor, 'name', { value: className });
  const error: Record<string, unknown> = { ...fields };
  Object.setPrototypeOf(error, { constructor });
  return error;
}

function scenario(
  id: string,
  title: string,
  className: string,
  fields: Readonly<Record<string, unknown>>,
  wanted: Wanted,
  more: Pick<Scenario, 'commitSent' | 'regression'> = {},
): Scenario {
  return { id, title, thrown: driverError(className, fields), wanted, ...more };
}

const conflict = (kind: string, name: string): string =>
  `The INSERT statement conflicted with the ${kind} constraint '${name}'. The conflict occurred in database 'app'.`;
const duplicateKey = (name: string, value = '(email)=(a@b.c)'): string =>
  `Violation of UNIQUE KEY constraint '${name}'. Cannot insert duplicate key in object 'dbo.users'. The duplicate key value is ${value}.`;
const duplicateRow = (name: string, object = 'dbo.users', value = '(email)=(a@b.c)'): string =>
  `Cannot insert duplicate key row in object '${object}' with unique index '${name}'. The duplicate key value is ${value}.`;

const scenarios: readonly Scenario[] = [
  scenario(
    'SQ-22',
    'the 2627 unique key message names its constraint',
    'RequestError',
    { number: 2627, message: duplicateKey('UQ_users_email') },
    { name: 'UniqueViolation', code: '2627', constraint: 'UQ_users_email' },
  ),
  scenario(
    'SQ-23',
    'the 2627 primary key message names its constraint',
    'RequestError',
    {
      number: 2627,
      message:
        "Violation of PRIMARY KEY constraint 'PK_users'. Cannot insert duplicate key in object 'dbo.users'. The duplicate key value is (7).",
    },
    { name: 'UniqueViolation', code: '2627', constraint: 'PK_users' },
  ),
  scenario(
    'SQ-24',
    'the 2601 unique index message names its index',
    'RequestError',
    { number: 2601, message: duplicateRow('IX_users_email') },
    { name: 'UniqueViolation', code: '2601', constraint: 'IX_users_email' },
  ),
  scenario(
    'SQ-25',
    'a foreign key conflict names its constraint',
    'RequestError',
    { number: 547, message: conflict('FOREIGN KEY', 'FK_orders_users') },
    {
      name: 'ConstraintViolation',
      code: '547',
      constraint: 'FK_orders_users',
      kind: 'foreign-key',
    },
  ),
  scenario(
    'SQ-26',
    'a reference conflict is a foreign key violation',
    'RequestError',
    { number: 547, message: conflict('REFERENCE', 'FK_orders_users') },
    {
      name: 'ConstraintViolation',
      code: '547',
      constraint: 'FK_orders_users',
      kind: 'foreign-key',
    },
  ),
  scenario(
    'SQ-27',
    'a check conflict names its constraint',
    'RequestError',
    { number: 547, message: conflict('CHECK', 'CK_positive') },
    { name: 'ConstraintViolation', code: '547', constraint: 'CK_positive', kind: 'check' },
  ),
  scenario(
    'SQ-28',
    'an unrecognized localized conflict has no name',
    'RequestError',
    { number: 547, message: "La instrucción INSERT entró en conflicto con la restricción 'CK_a'." },
    { name: 'ConstraintViolation', code: '547', kind: 'other' },
  ),
  scenario(
    'SQ-29',
    'number 515 is a not null violation',
    'RequestError',
    { number: 515, message: 'Cannot insert the value NULL into column name.' },
    { name: 'ConstraintViolation', code: '515', kind: 'not-null' },
  ),
  scenario(
    'SQ-30',
    'number 1205 is a deadlock',
    'RequestError',
    { number: 1205 },
    { name: 'Deadlock', code: '1205' },
  ),
  scenario(
    'SQ-31',
    'number 3960 is a serialization failure',
    'RequestError',
    { number: 3960 },
    { name: 'SerializationFailure', code: '3960' },
  ),
  scenario(
    'SQ-32',
    'number 1222 is a timeout',
    'RequestError',
    { number: 1222 },
    { name: 'DatabaseTimeout', code: '1222' },
  ),
  scenario(
    'SQ-33',
    'a request timeout is a database timeout',
    'RequestError',
    { code: 'ETIMEOUT' },
    { name: 'DatabaseTimeout', code: 'ETIMEOUT' },
  ),
  scenario(
    'SQ-34',
    'a connection timeout is a connection failure',
    'ConnectionError',
    { code: 'ETIMEOUT' },
    { name: 'ConnectionFailed', code: 'ETIMEOUT' },
  ),
  scenario(
    'SQ-35',
    'ESOCKET is a lost connection',
    'ConnectionError',
    { code: 'ESOCKET' },
    { name: 'ConnectionFailed', code: 'ESOCKET' },
  ),
  scenario(
    'SQ-36',
    'ECONNCLOSED is a lost connection',
    'ConnectionError',
    { code: 'ECONNCLOSED' },
    { name: 'ConnectionFailed', code: 'ECONNCLOSED' },
  ),
  scenario(
    'SQ-37',
    'ECLOSE is a lost request connection',
    'RequestError',
    { code: 'ECLOSE' },
    { name: 'ConnectionFailed', code: 'ECLOSE' },
  ),
  scenario(
    'SQ-38',
    '[regression] an ECONNREFUSED connection is a connection failure',
    'ConnectionError',
    { code: 'ECONNREFUSED' },
    { name: 'ConnectionFailed', code: 'ECONNREFUSED' },
    { regression: true },
  ),
  scenario(
    'SQ-39',
    'number 18456 preserves the login failure code',
    'RequestError',
    { number: 18456 },
    { name: 'DatabaseError', code: '18456' },
  ),
  scenario(
    'SQ-40',
    'ELOGIN preserves the login failure code',
    'ConnectionError',
    { code: 'ELOGIN' },
    { name: 'DatabaseError', code: 'ELOGIN' },
  ),
  scenario(
    'SQ-41',
    'an own driver name with no quoted constraint keeps no name',
    'RequestError',
    { name: 'RequestError', number: 2627, message: 'duplicate key, name unavailable' },
    { name: 'UniqueViolation', code: '2627' },
  ),
  scenario(
    'SQ-42',
    'EREQUEST with number 1205 is a deadlock',
    'RequestError',
    { code: 'EREQUEST', number: 1205 },
    { name: 'Deadlock', code: '1205' },
  ),
  {
    id: 'SQ-43',
    title: 'a number without SQL Server evidence does not classify',
    thrown: { number: 2627, message: 'plain error' },
    wanted: { name: 'DatabaseError' },
  },
  {
    id: 'SQ-44',
    title: 'ETIMEOUT on a plain error does not classify as SQL Server',
    thrown: new Error('DNS timed out'),
    wanted: { name: 'DatabaseError' },
  },
  scenario(
    'SQ-45',
    'a SQL Server class does not hide a PostgreSQL deadlock',
    'ConnectionError',
    { code: '40P01' },
    { name: 'Deadlock', code: '40P01' },
  ),
  {
    id: 'SQ-46',
    title: 'MySQL errno 1205 remains a timeout',
    thrown: { errno: 1205, sqlState: 'HY000', message: 'lock wait timeout' },
    wanted: { name: 'DatabaseTimeout', code: '1205' },
  },
  scenario(
    'SQ-48-1',
    'commit sent changes a connection timeout to an unknown outcome',
    'ConnectionError',
    { code: 'ETIMEOUT' },
    { name: 'CommitOutcomeUnknown', code: 'ETIMEOUT' },
    { commitSent: true },
  ),
  scenario(
    'SQ-48-2',
    'commit sent changes ESOCKET to an unknown outcome',
    'ConnectionError',
    { code: 'ESOCKET' },
    { name: 'CommitOutcomeUnknown', code: 'ESOCKET' },
    { commitSent: true },
  ),
  scenario(
    'SQ-48-3',
    'commit sent changes ECONNCLOSED to an unknown outcome',
    'ConnectionError',
    { code: 'ECONNCLOSED' },
    { name: 'CommitOutcomeUnknown', code: 'ECONNCLOSED' },
    { commitSent: true },
  ),
  scenario(
    'SQ-48-4',
    'commit sent changes ECLOSE to an unknown outcome',
    'RequestError',
    { code: 'ECLOSE' },
    { name: 'CommitOutcomeUnknown', code: 'ECLOSE' },
    { commitSent: true },
  ),
  scenario(
    'SQ-48-5',
    'commit sent changes a lost connection with a number to an unknown outcome',
    'ConnectionError',
    { code: 'ESOCKET', number: 1205 },
    { name: 'CommitOutcomeUnknown', code: 'ESOCKET' },
    { commitSent: true },
  ),
  scenario(
    'SQ-48-6',
    'commit sent changes ECLOSE with own Error name to an unknown outcome',
    'RequestError',
    { name: 'Error', code: 'ECLOSE' },
    { name: 'CommitOutcomeUnknown', code: 'ECLOSE' },
    { commitSent: true },
  ),
  scenario(
    'SQ-50',
    'a connection code wins over an SQL Server deadlock number',
    'ConnectionError',
    { code: 'ESOCKET', number: 1205 },
    { name: 'ConnectionFailed', code: 'ESOCKET' },
  ),
  scenario(
    'SQ-51',
    'a SQLite marker keeps its unique violation rule',
    'RequestError',
    { code: 'SQLITE_CONSTRAINT_UNIQUE', message: 'UNIQUE constraint failed: users.email' },
    { name: 'UniqueViolation', code: '2067', constraint: 'users.email' },
  ),
  scenario(
    'SQ-52',
    'a MySQL request marker keeps its timeout rule',
    'RequestError',
    { code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205, sqlState: 'HY000' },
    { name: 'DatabaseTimeout', code: '1205' },
  ),
  scenario(
    'SQ-53',
    '2627 retains a double quote inside its constraint name',
    'RequestError',
    { number: 2627, message: duplicateKey('UQ_a"b') },
    { name: 'UniqueViolation', code: '2627', constraint: 'UQ_a"b' },
  ),
  scenario(
    'SQ-54',
    '2601 retains a double quote inside its index name',
    'RequestError',
    { number: 2601, message: duplicateRow('IX_a"b') },
    { name: 'UniqueViolation', code: '2601', constraint: 'IX_a"b' },
  ),
  scenario(
    'SQ-55',
    '2627 rejects a name without its closing quote',
    'RequestError',
    {
      number: 2627,
      message:
        "Violation of UNIQUE KEY constraint 'UQ_a\". Cannot insert duplicate key in object 'dbo.users'.",
    },
    { name: 'UniqueViolation', code: '2627' },
  ),
  scenario(
    'SQ-56',
    '2601 rejects a name without its closing quote',
    'RequestError',
    {
      number: 2601,
      message:
        "Cannot insert duplicate key row in object 'dbo.users' with unique index 'IX_a\". The duplicate key value is (x).",
    },
    { name: 'UniqueViolation', code: '2601' },
  ),
  scenario(
    'SQ-57',
    'own Error name still identifies a request timeout',
    'RequestError',
    { name: 'Error', code: 'ETIMEOUT' },
    { name: 'DatabaseTimeout', code: 'ETIMEOUT' },
  ),
  scenario(
    'SQ-58',
    'own Error name still identifies a connection timeout',
    'ConnectionError',
    { name: 'Error', code: 'ETIMEOUT' },
    { name: 'ConnectionFailed', code: 'ETIMEOUT' },
  ),
  scenario(
    'SQ-59',
    'own Error name still identifies ECLOSE',
    'RequestError',
    { name: 'Error', code: 'ECLOSE' },
    { name: 'ConnectionFailed', code: 'ECLOSE' },
  ),
  scenario(
    'SQ-62-1',
    'commit sent preserves the unique violation',
    'RequestError',
    { number: 2627, message: duplicateKey('UQ_email') },
    { name: 'UniqueViolation', code: '2627', constraint: 'UQ_email' },
    { commitSent: true },
  ),
  scenario(
    'SQ-62-2',
    'commit sent preserves the deadlock',
    'RequestError',
    { number: 1205 },
    { name: 'Deadlock', code: '1205' },
    { commitSent: true },
  ),
  scenario(
    'SQ-62-3',
    'commit sent preserves a request timeout',
    'RequestError',
    { code: 'ETIMEOUT' },
    { name: 'DatabaseTimeout', code: 'ETIMEOUT' },
    { commitSent: true },
  ),
  scenario(
    'SQ-62-4',
    'commit sent preserves a login error',
    'ConnectionError',
    { code: 'ELOGIN' },
    { name: 'DatabaseError', code: 'ELOGIN' },
    { commitSent: true },
  ),
  ...(['ELOGIN', 'ECANCEL'] as const).flatMap((code) =>
    [
      'Connection terminated',
      'database is locked',
      'UNIQUE constraint failed: users.email',
    ].flatMap((message) =>
      [false, true].map((commitSent, index) =>
        scenario(
          `SQ-63-${code === 'ELOGIN' ? '1' : '2'}-${['Connection terminated', 'database is locked', 'UNIQUE constraint failed: users.email'].indexOf(message) + 1}-${index + 1}`,
          `${code} with ${message} preserves the code ${commitSent ? 'after' : 'before'} COMMIT`,
          code === 'ELOGIN' ? 'ConnectionError' : 'RequestError',
          { code, message },
          { name: 'DatabaseError', code },
          { commitSent },
        ),
      ),
    ),
  ),
  scenario(
    'SQ-64',
    '2627 keeps an apostrophe in the full message name',
    'RequestError',
    { number: 2627, message: duplicateKey("UQ_O'Brien") },
    { name: 'UniqueViolation', code: '2627', constraint: "UQ_O'Brien" },
  ),
  scenario(
    'SQ-65',
    '2601 keeps an apostrophe in the full message name',
    'RequestError',
    { number: 2601, message: duplicateRow("IX_O'Brien") },
    { name: 'UniqueViolation', code: '2601', constraint: "IX_O'Brien" },
  ),
  scenario(
    'SQ-66',
    '2627 reads a complete name at end of message',
    'RequestError',
    { number: 2627, message: "Violation of UNIQUE KEY constraint 'UQ_O'Brien'" },
    { name: 'UniqueViolation', code: '2627', constraint: "UQ_O'Brien" },
  ),
  scenario(
    'SQ-67',
    '2601 reads a complete name at end of message',
    'RequestError',
    {
      number: 2601,
      message:
        "Cannot insert duplicate key row in object 'dbo.users' with unique index 'IX_O'Brien'",
    },
    { name: 'UniqueViolation', code: '2601', constraint: "IX_O'Brien" },
  ),
  scenario(
    'SQ-68',
    '2627 does not use a later object quote to close a name',
    'RequestError',
    {
      number: 2627,
      message:
        "Violation of UNIQUE KEY constraint 'UQ_a\". Cannot insert duplicate key in object 'dbo.users'.",
    },
    { name: 'UniqueViolation', code: '2627' },
  ),
  {
    id: 'SQ-70',
    title: 'a throwing commitSent getter is safely treated as sent',
    thrown: { code: 'ESOCKET' },
    wanted: { name: 'CommitOutcomeUnknown', code: 'ESOCKET' },
    commitSent: true,
  },
  {
    id: 'SQ-71',
    title: '[regression] a missing commitSent leaves a lost connection classified normally',
    thrown: { code: 'ESOCKET' },
    wanted: { name: 'ConnectionFailed', code: 'ESOCKET' },
    regression: true,
  },
  {
    id: 'SQ-72',
    title: 'a throwing commitSent getter does not change another failure',
    thrown: { code: 'ELOGIN' },
    wanted: { name: 'DatabaseError', code: 'ELOGIN' },
    commitSent: true,
  },
  {
    id: 'SQ-73',
    title: '[regression] a true commitSent value makes a lost connection unknown',
    thrown: { code: 'ECONNCLOSED' },
    wanted: { name: 'CommitOutcomeUnknown', code: 'ECONNCLOSED' },
    commitSent: true,
    regression: true,
  },
  ...(['2627', '2601'] as const).flatMap((number, index) => {
    const names = [
      index === 0 ? 'UQ. Cannot insert duplicate key seed' : 'IX. Cannot insert duplicate key seed',
      index === 0 ? 'UQ. The duplicate key value v2' : 'IX. The duplicate key value v2',
      index === 0 ? 'UQ. The conflict occurred v2' : 'IX. The conflict occurred v2',
      index === 0 ? 'UQ. The duplicate key values' : 'IX. The duplicate key values',
    ];
    return names.map((value, suffix) =>
      scenario(
        `SQ-${76 + index}-${suffix + 1}`,
        `${number} retains server-like text in the quoted name`,
        'RequestError',
        {
          number: Number(number),
          message: index === 0 ? duplicateKey(value) : duplicateRow(value),
        },
        { name: 'UniqueViolation', code: number, constraint: value },
      ),
    );
  }),
  scenario(
    'SQ-78-1',
    '2601 extracts the index after an object with constraint-like text',
    'RequestError',
    { number: 2601, message: duplicateRow('IX_email', "dbo.constraint 'a") },
    { name: 'UniqueViolation', code: '2601', constraint: 'IX_email' },
  ),
  scenario(
    'SQ-78-2',
    '2601 extracts the index after an object with index-like text',
    'RequestError',
    { number: 2601, message: duplicateRow('IX_email', "dbo.unique index 'b") },
    { name: 'UniqueViolation', code: '2601', constraint: 'IX_email' },
  ),
  scenario(
    'SQ-79',
    '547 retains server-like text inside a check name',
    'RequestError',
    { number: 547, message: conflict('CHECK', 'CK. The conflict occurred v2') },
    {
      name: 'ConstraintViolation',
      code: '547',
      constraint: 'CK. The conflict occurred v2',
      kind: 'check',
    },
  ),
  scenario(
    'SQ-80',
    'a key value cannot alter the quoted constraint name',
    'RequestError',
    {
      number: 2627,
      message: duplicateKey('UQ_email', "(email)=('. The duplicate key value is ('fake)"),
    },
    { name: 'UniqueViolation', code: '2627', constraint: 'UQ_email' },
  ),
  scenario(
    'SQ-80-2',
    'a key value cannot alter the quoted index name',
    'RequestError',
    {
      number: 2601,
      message: duplicateRow(
        'IX_email',
        'dbo.users',
        "(email)=('. The duplicate key value is ('fake)",
      ),
    },
    { name: 'UniqueViolation', code: '2601', constraint: 'IX_email' },
  ),
  scenario(
    'SQ-81',
    'a 515 column containing constraint-like text has no constraint name',
    'RequestError',
    { number: 515, message: "Cannot insert the value NULL into column 'constraint ''a'''" },
    { name: 'ConstraintViolation', code: '515', kind: 'not-null' },
  ),
  ...(['RequestError', 'ConnectionError', 'OtherError'] as const).flatMap((className) =>
    [false, true].map((commitSent) =>
      scenario(
        `SQ-74-${['RequestError', 'ConnectionError', 'OtherError'].indexOf(className) + 1}-${commitSent ? 2 : 1}`,
        `${className} with an SQLite marker keeps the message timeout ${commitSent ? 'after' : 'before'} COMMIT`,
        className,
        { code: 'ERR_SQLITE_ERROR', message: 'database is locked' },
        { name: 'DatabaseTimeout' },
        { commitSent, regression: true },
      ),
    ),
  ),
  ...[false, true].map((commitSent) =>
    scenario(
      `SQ-75-${commitSent ? 2 : 1}`,
      `an unusable SQLite errcode keeps the message timeout ${commitSent ? 'after' : 'before'} COMMIT`,
      'RequestError',
      { code: 'OTHER_DRIVER_CODE', errcode: 0, message: 'database is locked' },
      { name: 'DatabaseTimeout' },
      { commitSent, regression: true },
    ),
  ),
  ...[false, true].map((commitSent) =>
    scenario(
      `SQ-82-${commitSent ? 2 : 1}`,
      `[regression] an unknown SQLite message marker remains DatabaseError ${commitSent ? 'after' : 'before'} COMMIT`,
      'RequestError',
      { code: 'ERR_SQLITE_ERROR', message: 'unknown condition' },
      { name: 'DatabaseError' },
      { commitSent, regression: true },
    ),
  ),
];

describe('sql-pg/classify-mssql', () => {
  for (const row of scenarios) {
    const marker = row.regression === true ? ' [regression]' : '';
    it(`[${row.id}]${marker} ${row.title}`, () => {
      const options = row.commitSent === undefined ? undefined : { commitSent: row.commitSent };
      const failure = toDatabaseFailure(row.thrown, options);
      const described = {
        name: failure.name,
        code: failure.code,
        constraint: failure instanceof ConstraintViolation ? failure.constraint : undefined,
        kind: failure instanceof ConstraintViolation ? failure.kind : undefined,
      };
      expect(described).toEqual(row.wanted);
      expect(failure.cause).toBe(row.thrown);
    });
  }

  it('[SQ-47] [regression] a proxy whose descriptor trap throws gives DatabaseError without running a getter', () => {
    let getterReads = 0;
    const thrown = new Proxy(
      {},
      {
        get: () => {
          getterReads += 1;
          return panic('get trap ran');
        },
        getOwnPropertyDescriptor: () => {
          return panic('descriptor trap ran');
        },
      },
    );
    const failure = toDatabaseFailure(thrown);
    expect(failure.name).toBe('DatabaseError');
    expect(failure.cause).toBe(thrown);
    expect(getterReads).toBe(0);
  });

  it('[SQ-60] a changing message is read once and supplies both the failure message and constraint', () => {
    const first = duplicateKey('UQ_first');
    let reads = 0;
    const thrown = new Proxy(driverError('RequestError', { number: 2627, message: first }), {
      getOwnPropertyDescriptor(target, key) {
        if (key !== 'message') return Reflect.getOwnPropertyDescriptor(target, key);
        reads += 1;
        return {
          configurable: true,
          enumerable: true,
          value: reads === 1 ? first : duplicateKey('UQ_second'),
        };
      },
    });
    const failure = toDatabaseFailure(thrown);
    expect(failure.name).toBe('UniqueViolation');
    expect(failure).toBeInstanceOf(ConstraintViolation);
    if (failure instanceof ConstraintViolation) {
      expect(failure.constraint).toBe('UQ_first');
    }
    expect(failure.message).toBe(first);
    expect(reads).toBe(1);
  });

  it('[SQ-61] a changing code is read once and retains the first SQL Server result', () => {
    let reads = 0;
    const thrown = new Proxy(driverError('RequestError', { code: 'ETIMEOUT' }), {
      getOwnPropertyDescriptor(target, key) {
        if (key !== 'code') return Reflect.getOwnPropertyDescriptor(target, key);
        reads += 1;
        return { configurable: true, enumerable: true, value: reads === 1 ? 'ETIMEOUT' : 'ELOGIN' };
      },
    });
    const failure = toDatabaseFailure(thrown);
    expect(failure.name).toBe('DatabaseTimeout');
    expect(failure.code).toBe('ETIMEOUT');
    expect(reads).toBe(1);
  });

  it('[SQ-69] a self-cause wrapper uses one snapshot and keeps itself as cause', () => {
    const thrown = driverError('RequestError', { code: 'ETIMEOUT' });
    thrown['cause'] = thrown;
    const failure = toDatabaseFailure(thrown);
    expect(failure.name).toBe('DatabaseTimeout');
    expect(failure.cause).toBe(thrown);
  });

  it('[SQ-70] a throwing commitSent getter is safely treated as sent', () => {
    const thrown = { code: 'ESOCKET' };
    let reads = 0;
    const options = Object.defineProperty({}, 'commitSent', {
      get() {
        reads += 1;
        return panic('option unavailable');
      },
    });
    const failure = toDatabaseFailure(thrown, options);
    expect({ name: failure.name, code: failure.code, cause: failure.cause, reads }).toEqual({
      name: 'CommitOutcomeUnknown',
      code: 'ESOCKET',
      cause: thrown,
      reads: 1,
    });
  });

  it('[SQ-71] [regression] missing and unusable commitSent values mean not sent', () => {
    const thrown = { code: 'ESOCKET' };
    const invalid = (value: string | number): ClassifyOptions =>
      new Proxy<ClassifyOptions>(
        {},
        {
          get: (_target, key) => (key === 'commitSent' ? value : undefined),
        },
      );
    const options: readonly (ClassifyOptions | undefined)[] = [
      undefined,
      {},
      invalid('yes'),
      invalid(1),
    ];
    const names = options.map((option) => toDatabaseFailure(thrown, option).name);
    expect(names).toStrictEqual([
      'ConnectionFailed',
      'ConnectionFailed',
      'ConnectionFailed',
      'ConnectionFailed',
    ]);
  });

  it('[SQ-72] a throwing commitSent getter does not change a login error', () => {
    let reads = 0;
    const options = Object.defineProperty({}, 'commitSent', {
      get() {
        reads += 1;
        return panic('option unavailable');
      },
    });
    const thrown = { code: 'ELOGIN' };
    const failure = toDatabaseFailure(thrown, options);
    expect({ name: failure.name, code: failure.code, cause: failure.cause, reads }).toEqual({
      name: 'DatabaseError',
      code: 'ELOGIN',
      cause: thrown,
      reads: 1,
    });
  });

  it('[SQ-73] [regression] a changing commitSent option is read once and its first value decides', () => {
    let reads = 0;
    const options = Object.defineProperty({}, 'commitSent', {
      get() {
        reads += 1;
        return reads === 1;
      },
    });
    const failure = toDatabaseFailure({ code: 'ECONNCLOSED' }, options);
    expect({ name: failure.name, reads }).toEqual({ name: 'CommitOutcomeUnknown', reads: 1 });
  });
});
