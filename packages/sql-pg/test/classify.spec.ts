import { describe, expect, it } from '@rstest/core';
import { toDatabaseFailure } from '../src/index.ts';

describe('sql-pg classification', () => {
  for (const [code, name] of [
    ['23505', 'UniqueViolation'],
    ['23502', 'ConstraintViolation'],
    ['23503', 'ConstraintViolation'],
    ['23514', 'ConstraintViolation'],
    ['23P01', 'ConstraintViolation'],
    ['40P01', 'Deadlock'],
    ['40001', 'SerializationFailure'],
    ['57014', 'DatabaseTimeout'],
    ['08006', 'ConnectionFailed'],
    ['42601', 'DatabaseError'],
  ] as const) {
    it(`[SQK-${code}] PostgreSQL code ${code} selects ${name}`, () => {
      expect(toDatabaseFailure({ code, message: `pg ${code}` }).name).toBe(name);
    });
  }

  it('[SQK-mysql] a MySQL duplicate number selects UniqueViolation', () => {
    expect(
      toDatabaseFailure({ errno: 1062, message: "Duplicate entry 'a' for key 'users.email'" }).name,
    ).toBe('UniqueViolation');
  });

  it('[SQK-sqlite] a SQLite unique error selects UniqueViolation', () => {
    expect(
      toDatabaseFailure({
        code: 'SQLITE_CONSTRAINT_UNIQUE',
        message: 'UNIQUE constraint failed: users.email',
      }).name,
    ).toBe('UniqueViolation');
  });

  it('[SQK-commit] a lost connection after COMMIT becomes CommitOutcomeUnknown', () => {
    expect(toDatabaseFailure({ code: '08006' }, { commitSent: true }).name).toBe(
      'CommitOutcomeUnknown',
    );
  });

  it('[SQK-hostile] null, primitives and throwing property access never escape classification', () => {
    for (const thrown of [
      null,
      undefined,
      'bad',
      1,
      new Proxy(
        {},
        {
          get: () => {
            throw new Error('hostile');
          },
        },
      ),
    ]) {
      expect(toDatabaseFailure(thrown).name).toBe('DatabaseError');
    }
  });

  it('[SQK-read-once] commitSent is read once', () => {
    let reads = 0;
    const options = {
      get commitSent() {
        reads += 1;
        return true;
      },
    };
    toDatabaseFailure({ code: '08006' }, options);
    expect(reads).toBe(1);
  });
});
