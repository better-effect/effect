import { describe, expect, it } from '@rstest/core';
import {
  ConnectionFailed,
  ConstraintViolation,
  CommitOutcomeUnknown,
  DatabaseError,
  DatabaseTimeout,
  Deadlock,
  SerializationFailure,
  UniqueViolation,
} from '../src/index.ts';
import { isTransient } from '@better-effect/core';

const classes = [
  UniqueViolation,
  ConstraintViolation,
  Deadlock,
  SerializationFailure,
  DatabaseTimeout,
  ConnectionFailed,
  CommitOutcomeUnknown,
  DatabaseError,
] as const;

describe('sql-pg failure values', () => {
  for (const Failure of classes) {
    it(`[SFC-${Failure.name}] ${Failure.name} is a named Error and serialises its public fields`, () => {
      const failure = new Failure({
        cause: 0,
        message: 'failed',
        code: '23505',
        constraint: 'users_email_key',
        kind: 'other',
      });
      expect(failure).toBeInstanceOf(Error);
      expect(failure.name).toBe(Failure.name);
      expect(failure.toJSON()).toEqual({
        name: Failure.name,
        message: 'failed',
        code: '23505',
        constraint: 'users_email_key',
      });
      expect(isTransient(failure)).toBe(
        Failure === DatabaseTimeout || Failure === ConnectionFailed,
      );
    });
  }
});
