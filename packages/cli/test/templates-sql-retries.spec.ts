import { it, expect, afterAll, describe } from '@rstest/core';
import { cleanupProjects } from './support/project.ts';
import {
  COMMIT_BASES,
  FIXTURE_TIMEOUT_MS,
  COMMIT_UNCHANGED,
  BASE_CASES,
} from './support/templates-sql-cases.ts';
import {
  commitId,
  FIELD_CASES,
  CLASS_ROWS,
  FLAGGED_CLASSES,
  PLAIN_AIRLOCK_RETRY_CALLS,
} from './support/templates-sql-derived-cases.ts';
import { described, fixture, expectSameAsPlain, rowOf } from './support/templates-sql-fixture.ts';
import type { Attempt } from './support/templates-sql-fixture.ts';

afterAll(cleanupProjects);

describe('cli/templates-sql', () => {
  it(
    '[SQ-11] after COMMIT was sent a lost connection is a CommitOutcomeUnknown with the same cause, message and code (valid)',
    async () => {
      for (const id of COMMIT_BASES) {
        const base = await described(id);
        const after = await described(commitId(id));
        expect(after.name, id).toBe('CommitOutcomeUnknown');
        expect(base.name, id).toBe('ConnectionFailed');
        expect(after.code, id).toBe(base.code);
        expect(after.message, id).toBe(base.message);
        expect(after.causeSame, id).toBe(true);
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-11] after COMMIT was sent a deadlock, a unique violation, a timeout and a syntax error keep their class (valid)',
    async () => {
      for (const id of COMMIT_UNCHANGED) {
        const base = await described(id);
        const after = await described(commitId(id));
        expect(after.name, id).toBe(base.name);
        expect(after.code, id).toBe(base.code);
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-11] commitSent false on every approved input gives the class and fields of the call without the option, never CommitOutcomeUnknown (invalid)',
    async () => {
      const { rows } = (await fixture()).probe;
      for (const base of BASE_CASES) expectSameAsPlain(rows, base.row.id);
      for (const entry of FIELD_CASES) {
        expect(rowOf(rows, entry.row.id).name, entry.row.id).not.toBe('CommitOutcomeUnknown');
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-15] [regression] [B-toDbFailure-misc02-01] S-sql-18 isTransient is true for ConnectionFailed and DatabaseTimeout and false for the other six (valid)',
    async () => {
      const { transient } = (await fixture()).probe;
      expect(Object.keys(transient).toSorted()).toStrictEqual(Object.keys(CLASS_ROWS).toSorted());
      for (const [name, flagged] of Object.entries(transient)) {
        expect(flagged, name).toBe(FLAGGED_CLASSES.includes(name));
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-16] each generated airlock runs a failing call once and returns the typed failure (valid)',
    async () => {
      const { tries } = (await fixture()).probe;
      const once = (name: string): Attempt => ({ calls: 1, waits: [], kind: 'failure', name });
      expect(tries['pgLost']).toStrictEqual(once('ConnectionFailed'));
      expect(tries['pgDeadlock']).toStrictEqual(once('Deadlock'));
      expect(tries['mysqlLost']).toStrictEqual(once('ConnectionFailed'));
      expect(tries['mysqlDeadlock']).toStrictEqual(once('Deadlock'));
      expect(tries['sqliteOpen']).toStrictEqual(once('ConnectionFailed'));
      expect(tries['sqliteBusy']).toStrictEqual(once('DatabaseTimeout'));
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-16] a plain core airlock over the classifier retries only the flagged classes (valid)',
    async () => {
      const { tries } = (await fixture()).probe;
      expect(tries['plainLost']).toStrictEqual({
        calls: PLAIN_AIRLOCK_RETRY_CALLS,
        waits: [100, 200, 400],
        kind: 'failure',
        name: 'ConnectionFailed',
      });
      expect(tries['plainDeadlock']).toStrictEqual({
        calls: 1,
        waits: [],
        kind: 'failure',
        name: 'Deadlock',
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-16] a classifier that passes commitSent runs a lost connection once and returns CommitOutcomeUnknown (exceptional)',
    async () => {
      const { tries } = (await fixture()).probe;
      expect(tries['afterCommitLost']).toStrictEqual({
        calls: 1,
        waits: [],
        kind: 'failure',
        name: 'CommitOutcomeUnknown',
      });
    },
    FIXTURE_TIMEOUT_MS,
  );
});
