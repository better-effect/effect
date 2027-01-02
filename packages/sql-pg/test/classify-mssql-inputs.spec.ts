import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { toDatabaseFailure } from '../src/index.ts';
import type { ClassifyOptions } from '../src/index.ts';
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
import type { Row, Values } from './support/classify-mssql.ts';

const MESSAGES_OF_OTHERS: readonly string[] = [
  'Connection terminated',
  'database is locked',
  'UNIQUE constraint failed: users.email',
];
const COLLISION_ROWS: readonly Row[] = MESSAGES_OF_OTHERS.flatMap((message) => [
  client('SQ-63', 'ConnectionError', { code: 'ELOGIN', message }, { name: OTHER }),
  client('SQ-63', 'RequestError', { code: 'ECANCEL', message }, { name: OTHER }),
]);

const SQLITE_ROWS: readonly Row[] = [
  ...['RequestError', 'ConnectionError', 'OtherError'].map((name) =>
    client(
      'SQ-74',
      name,
      { name, code: 'ERR_SQLITE_ERROR', message: 'database is locked' },
      { name: TIMEOUT, code: undefined },
    ),
  ),
  client(
    'SQ-75',
    'RequestError',
    { code: 'ERR_OTHER', errcode: 0, message: 'database is locked' },
    { name: TIMEOUT, code: undefined },
  ),
  client(
    'SQ-82',
    'RequestError',
    { code: 'ERR_SQLITE_ERROR', message: 'no such table: users' },
    { name: OTHER, code: undefined },
  ),
];

const SELF_WRAPPERS: readonly (readonly [string, Values])[] = [
  ['a DrizzleQueryError', { name: ['DrizzleQueryError'] }],
  ['a wrapper with a query and params', { query: ['update users'], params: [[]] }],
];

const UNREADABLE_OPTIONS: readonly (readonly [string, ClassifyOptions])[] = [
  [
    'a throwing getter',
    {
      get commitSent(): boolean {
        return unreachable('the getter ran');
      },
    },
  ],
  ['a throwing proxy', new Proxy({}, { get: () => unreachable('the get trap ran') })],
];
const NOT_SENT_OPTIONS: readonly (readonly [string, ClassifyOptions | undefined])[] = [
  ['no options', undefined],
  ['options with no field', {}],
  ['the text "yes"', new Proxy({}, { get: () => 'yes' })],
  ['the number 1', new Proxy({}, { get: () => 1 })],
];

describe('sql-pg/classify-mssql/inputs', () => {
  for (const row of COLLISION_ROWS) {
    for (const commitSent of [false, true]) {
      it(`[${row.id}] ${row.label} and commitSent ${String(commitSent)} gives ${OTHER}`, () => {
        expectRow(row, { commitSent });
      });
    }
  }

  for (const row of SQLITE_ROWS) {
    for (const commitSent of [false, true]) {
      it(`[${row.id}] [regression] ${row.label} and commitSent ${String(commitSent)} gives ${row.expected.name}`, () => {
        expectRow(row, { commitSent });
      });
    }
  }

  for (const [label, wrapper] of SELF_WRAPPERS) {
    it(`[SQ-69] ${label} whose cause is itself is read once`, () => {
      const values: Record<string, readonly unknown[]> = { ...wrapper, code: ['40P01', '23505'] };
      const { thrown, reads } = changing(values);
      values['cause'] = [thrown, thrown];
      const failure = toDatabaseFailure(thrown);
      expect(describedOf(failure)).toEqual({ name: 'Deadlock', code: '40P01' });
      expect(Object.is(failure.cause, thrown)).toBe(true);
      expect(reads.get('code')).toBe(1);
    });
  }

  for (const [label, options] of UNREADABLE_OPTIONS) {
    it(`[SQ-70] ${label} for commitSent gives CommitOutcomeUnknown on a lost connection`, () => {
      const thrown = driverError('ConnectionError', { code: 'ESOCKET' });
      expect(() => toDatabaseFailure(thrown, options)).not.toThrow();
      const failure = toDatabaseFailure(thrown, options);
      expect(describedOf(failure)).toEqual({ name: 'CommitOutcomeUnknown', code: 'ESOCKET' });
      expect(failure.cause).toBe(thrown);
    });

    it(`[SQ-72] ${label} for commitSent does not change a Deadlock`, () => {
      const thrown = driverError('RequestError', { code: 'EREQUEST', number: 1205 });
      expect(() => toDatabaseFailure(thrown, options)).not.toThrow();
      const failure = toDatabaseFailure(thrown, options);
      expect(describedOf(failure)).toEqual({ name: 'Deadlock', code: '1205' });
    });
  }

  for (const [label, options] of NOT_SENT_OPTIONS) {
    it(`[SQ-71] [regression] ${label} for commitSent counts as not sent`, () => {
      const failure = toDatabaseFailure({ code: 'ECONNRESET' }, options);
      expect(describedOf(failure)).toEqual({ name: CONNECTION, code: 'ECONNRESET' });
    });
  }

  it('[SQ-73] [regression] a commitSent that changes between two reads is read once', () => {
    let reads = 0;
    const get = (): boolean => {
      reads += 1;
      return reads === 1;
    };
    const options: ClassifyOptions = new Proxy({}, { get });
    const failure = toDatabaseFailure({ code: 'ECONNRESET' }, options);
    expect(describedOf(failure)).toEqual({ name: 'CommitOutcomeUnknown', code: 'ECONNRESET' });
    expect(reads).toBe(1);
  });
});
