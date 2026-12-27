import { describe, expect, it } from '@rstest/core';
import { isTransient } from '@better-effect/core';
import {
  CommitOutcomeUnknown,
  ConnectionFailed,
  ConstraintViolation,
  DatabaseError,
  DatabaseTimeout,
  Deadlock,
  SerializationFailure,
  UniqueViolation,
} from '../src/index.ts';
import type { DatabaseFailure } from '../src/index.ts';

interface Row {
  readonly name: string;
  readonly failure: DatabaseFailure;
}

const TRANSIENT_ROWS: readonly Row[] = [
  { name: 'DatabaseTimeout', failure: new DatabaseTimeout({ cause: 0 }) },
  { name: 'ConnectionFailed', failure: new ConnectionFailed({ cause: 0 }) },
];

const LASTING_ROWS: readonly Row[] = [
  { name: 'UniqueViolation', failure: new UniqueViolation({ cause: 0 }) },
  { name: 'ConstraintViolation', failure: new ConstraintViolation({ cause: 0, kind: 'check' }) },
  { name: 'Deadlock', failure: new Deadlock({ cause: 0 }) },
  { name: 'SerializationFailure', failure: new SerializationFailure({ cause: 0 }) },
  { name: 'CommitOutcomeUnknown', failure: new CommitOutcomeUnknown({ cause: 0 }) },
  { name: 'DatabaseError', failure: new DatabaseError({ cause: 0 }) },
];

const ROWS: readonly Row[] = [...TRANSIENT_ROWS, ...LASTING_ROWS];

function wireOf(failure: DatabaseFailure): unknown {
  const text = JSON.stringify(failure);
  return JSON.parse(text);
}

describe('sql-pg/failures', () => {
  for (const { name, failure } of ROWS) {
    it(`[SFC-01] [regression] ${name} is an Error whose name is its tag`, () => {
      expect(failure).toBeInstanceOf(Error);
      expect(failure.name).toBe(name);
    });

    it(`[SFC-02] [regression] ${name} serialises to its name and message, with no cause and no stack`, () => {
      expect(wireOf(failure)).toStrictEqual({ name, message: name });
    });
  }

  it('[SFC-03] [regression] the code and the constraint are serialised when they are known', () => {
    const failure = new UniqueViolation({
      cause: 0,
      message: 'duplicate key value',
      code: '23505',
      constraint: 'users_email_key',
    });
    expect(wireOf(failure)).toStrictEqual({
      name: 'UniqueViolation',
      message: 'duplicate key value',
      code: '23505',
      constraint: 'users_email_key',
    });
  });

  it('[SFC-04] [regression] the kind of a ConstraintViolation stays on the instance and is not serialised', () => {
    const failure = new ConstraintViolation({ cause: 0, code: '23503', kind: 'foreign-key' });
    expect(failure.kind).toBe('foreign-key');
    expect(wireOf(failure)).toStrictEqual({
      name: 'ConstraintViolation',
      message: 'ConstraintViolation',
      code: '23503',
    });
  });

  for (const { name, failure } of TRANSIENT_ROWS) {
    it(`[SFC-05] [regression] ${name} is transient`, () => {
      expect(isTransient(failure)).toBe(true);
    });
  }

  for (const { name, failure } of LASTING_ROWS) {
    it(`[SFC-06] [regression] ${name} is not transient`, () => {
      expect(isTransient(failure)).toBe(false);
    });
  }
});
