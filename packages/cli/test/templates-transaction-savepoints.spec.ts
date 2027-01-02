import { afterAll, describe, expect, it } from '@rstest/core';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';
import { LIBRARIES, scenariosOf } from './support/templates-transaction-fixture.ts';
import { SAVEPOINT_PROBE } from './support/templates-transaction-savepoint-probe.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const at = scenariosOf(SAVEPOINT_PROBE);

const OPENED = ['begin', 'body'];
const containing = (text: string): unknown => expect.stringContaining(text);
const ENDED = containing('already ended');
const REFUSED_HANDLE = [ENDED, ENDED, ENDED];
const KYSELY_RELEASED = [...OPENED, 'savepoint be_sp_1', 'sub', 'release be_sp_1', 'commit'];
const KYSELY_UNDONE = [
  ...OPENED,
  'savepoint be_sp_1',
  'sub',
  'rollback to be_sp_1',
  'release be_sp_1',
  'commit',
];
const LOGS = Object.freeze({
  kysely: { kept: KYSELY_RELEASED, undone: KYSELY_UNDONE },
  drizzle: {
    kept: [...OPENED, 'savepoint sp1', 'sub', 'release sp1', 'commit'],
    undone: [...OPENED, 'savepoint sp1', 'sub', 'rollback to sp1', 'commit'],
  },
});

afterAll(cleanupProjects);

for (const library of LIBRARIES) {
  describe(`cli/templates-transaction: ${library} savepoints`, () => {
    it(
      `[TXS-01] [regression] [B-transaction-misc02-10] S-sql-07 ${library}: a nested value is released into the outer transaction and its handle ends (valid)`,
      TIMEOUT,
      async () => {
        expect(await at(`${library}:value`)).toMatchObject({
          kind: 'ok',
          nested: { kind: 'ok', value: 'inner' },
          log: LOGS[library].kept,
          childAfter: REFUSED_HANDLE,
          childSent: 0,
        });
      },
    );

    it(
      `[TXS-02] [regression] S-drizzle-03 ${library}: a nested failure, throw or abort undoes only the savepoint (invalid)`,
      TIMEOUT,
      async () => {
        const expected = {
          failure: { kind: 'failure', value: 'refused' },
          throws: { kind: 'defect', value: 'boom' },
          aborted: { kind: 'aborted', value: 'reason' },
        };

        for (const [id, nested] of Object.entries(expected)) {
          expect(await at(`${library}:${id}`)).toMatchObject({
            kind: 'ok',
            nested,
            log: LOGS[library].undone,
            childAfter: REFUSED_HANDLE,
          });
        }
      },
    );

    it(
      `[TXS-03] ${library}: a refused savepoint is a database failure and runs no nested body (invalid)`,
      TIMEOUT,
      async () => {
        expect(await at(`${library}:refusedSavepoint`)).toMatchObject({
          kind: 'ok',
          first: { kind: 'failure', name: 'DatabaseError' },
          bodiesAfterRefusal: 0,
          nested: { kind: 'ok' },
          childAfter: REFUSED_HANDLE,
        });
      },
    );

    it(
      `[TXS-07] [regression] [B-transaction-misc02-12] S-sql-11 ${library}: a handle of an ended transaction refuses each member and sends nothing (invalid)`,
      TIMEOUT,
      async () => {
        const quiet = { after: REFUSED_HANDLE, sentAfter: 0 };

        expect(await at(`${library}:afterCommit`)).toMatchObject({ kind: 'ok', ...quiet });
        expect(await at(`${library}:afterRollback`)).toMatchObject({ kind: 'failure', ...quiet });
        expect(await at(`${library}:duringCommit`)).toMatchObject({
          kind: 'ok',
          during: REFUSED_HANDLE,
        });
        expect(await at(`${library}:nestedOnStale`)).toMatchObject({
          kind: 'defect',
          message: ENDED,
          sentAfter: 0,
        });
      },
    );

    it(
      `[TXS-08] ${library}: an ended savepoint handle is refused and the outer handle still works (invalid)`,
      TIMEOUT,
      async () => {
        const run = await at(`${library}:siblingHandle`);

        expect(run).toMatchObject({ kind: 'ok', childAfter: REFUSED_HANDLE, outerAfter: 'read' });
        expect(run['log']).toContain('query outer');
      },
    );

    it(
      `[TXS-11] [regression] [B-transaction-misc02-11] S-sql-08 ${library}: a failed savepoint cleanup is the nested defect and rolls the root back (exceptional)`,
      TIMEOUT,
      async () => {
        const expected = {
          rollbackToFails: ['refused'],
          rollbackToFailsAfterThrow: ['boom'],
          releaseFails: [],
        };

        for (const [id, errors] of Object.entries(expected)) {
          const run = await at(`${library}:${id}`);

          expect(run).toMatchObject({
            kind: 'defect',
            value: 'cleanup',
            nested: { kind: 'defect', value: 'cleanup', errors },
          });
          expect(run['log']).toContain('rollback');
          expect(run['log']).not.toContain('commit');
        }
        expect((await at(`${library}:rollbackToFails`))['log']).not.toContain('release be_sp_1');
      },
    );

    it(
      `[TXS-23] ${library}: a nested call that outlives its outer transaction ends as the ended defect (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await at(`${library}:stillRunning`)).toMatchObject({
          kind: 'ok',
          late: { kind: 'defect', message: ENDED },
        });
      },
    );

    it(
      `[TXS-24] ${library}: a broken root whose body returns a value rolls back and ends as a defect (exceptional)`,
      TIMEOUT,
      async () => {
        const run = await at(`${library}:rollbackToFails`);

        expect(run).toMatchObject({ kind: 'defect', value: 'cleanup' });
        expect(run['log']).toContain('rollback');
        expect(run['log']).not.toContain('commit');
      },
    );
  });
}

describe('cli/templates-transaction: the savepoint commands of each library', () => {
  it(
    '[TXS-04] [regression] S-kysely-03 kysely: two nested calls use two savepoint names (valid)',
    TIMEOUT,
    async () => {
      expect((await at('kysely:twice'))['log']).toStrictEqual([
        ...OPENED,
        'savepoint be_sp_1',
        'sub',
        'release be_sp_1',
        'savepoint be_sp_2',
        'sub',
        'release be_sp_2',
        'commit',
      ]);
    },
  );

  it(
    '[TXS-23] kysely: no savepoint command is sent after the outer transaction ended (exceptional)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:stillRunning')).toMatchObject({
        log: [...OPENED, 'savepoint be_sp_1', 'sub', 'commit'],
        sentLater: [],
      });
    },
  );

  it(
    '[TXS-23] drizzle: the ended defect stays when the savepoint command of Drizzle fails (exceptional)',
    TIMEOUT,
    async () => {
      expect(await at('drizzle:stillRunningBroken')).toMatchObject({
        kind: 'ok',
        late: { kind: 'defect', message: ENDED },
      });
    },
  );

  it(
    '[TXS-11] kysely: a driver that cannot roll back to a savepoint breaks the root (exceptional)',
    TIMEOUT,
    async () => {
      const run = await at('kysely:noRollbackTo');

      expect(run).toMatchObject({ kind: 'defect', nested: { kind: 'defect' } });
      expect(run['log']).toStrictEqual([...OPENED, 'savepoint be_sp_1', 'sub', 'rollback']);
    },
  );

  it(
    '[TXS-29] kysely: a driver with no savepoints makes the nested call a defect (exceptional)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:noSavepoint')).toMatchObject({
        kind: 'ok',
        nested: {
          kind: 'defect',
          name: 'Error',
          message: containing('savepoints'),
          causeMessage: 'The `savepoint` method is not supported by this driver',
        },
        log: [...OPENED, 'commit'],
      });
    },
  );

  it(
    '[TXS-30] kysely: a driver with no release keeps the nested ending and commits (valid)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:noRelease')).toMatchObject({
        kind: 'ok',
        nested: { kind: 'ok', value: 'inner' },
        log: [...OPENED, 'savepoint be_sp_1', 'sub', 'commit'],
      });
      expect(await at('kysely:noReleaseFailure')).toMatchObject({
        kind: 'ok',
        nested: { kind: 'failure', value: 'refused' },
        log: [...OPENED, 'savepoint be_sp_1', 'sub', 'rollback to be_sp_1', 'commit'],
      });
    },
  );

  it(
    '[TXS-31] [regression] S-kysely-05 kysely: a transaction that the app started is a defect and sends nothing (invalid)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:foreign')).toMatchObject({
        kind: 'defect',
        name: 'Error',
        message: containing('call transaction on the database'),
        causeMessage: 'calling the connection method for a Transaction is not supported',
        log: [],
      });
    },
  );

  it(
    '[TXS-36] [regression] S-kysely-01 kysely: a function member of an outer and a nested handle keeps its own properties (valid)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:functionMember')).toMatchObject({
        kind: 'ok',
        called: 'now()',
        counted: 'count(id)',
        nested: { kind: 'ok', value: 'count(id)' },
        log: LOGS.kysely.kept,
      });
    },
  );
});
