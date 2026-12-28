import { afterAll, describe, expect, it } from '@rstest/core';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';
import { ENDINGS_PROBE } from './support/templates-transaction-endings-probe.ts';
import { LIBRARIES, scenariosOf } from './support/templates-transaction-fixture.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const at = scenariosOf(ENDINGS_PROBE);
const containing = (text: string): unknown => expect.stringContaining(text);
const ROLLED_BACK = ['begin', 'body', 'rollback'];
const DEADLOCK_THEN_ROLLBACK = Object.freeze({
  id: 'deadlockThenRollbackFails',
  value: 'cleanup',
  earlier: 'Deadlock',
  log: ROLLED_BACK,
});
const CONFLICTS = Object.freeze({
  kysely: [
    DEADLOCK_THEN_ROLLBACK,
    {
      id: 'deadlockThenReleaseFails',
      value: 'releaseError',
      earlier: 'Deadlock',
      log: ROLLED_BACK,
    },
    {
      id: 'conflictAtCommitThenRollbackFails',
      value: 'cleanup',
      earlier: 'SerializationFailure',
      log: ['begin', 'body', 'commit', 'rollback'],
    },
  ],
  drizzle: [DEADLOCK_THEN_ROLLBACK],
});

afterAll(cleanupProjects);

for (const library of LIBRARIES) {
  describe(`cli/templates-transaction: ${library} endings`, () => {
    it(
      `[TXS-09] [regression] S-sql-06 ${library}: a failed ROLLBACK is the defect and keeps the earlier ending (exceptional)`,
      TIMEOUT,
      async () => {
        const earlier = { failure: 'refused', throws: 'boom', aborted: 'reason' };

        for (const [id, ending] of Object.entries(earlier)) {
          const run = await at(`${library}:rollbackFails:${id}`);

          expect(run).toMatchObject({ kind: 'defect', value: 'cleanup' });
          expect(run['errors']).toContain(ending);
        }
      },
    );

    it(
      `[TXS-33] ${library}: a conflict whose cleanup fails is a defect and is not tried again (exceptional)`,
      TIMEOUT,
      async () => {
        for (const { id, value, earlier, log } of CONFLICTS[library]) {
          const run = await at(`${library}:${id}`);

          expect(run).toMatchObject({ kind: 'defect', value, log, waits: [] });
          expect(run['errors']).toContain(earlier);
        }
      },
    );
  });
}

describe('cli/templates-transaction: endings of one library', () => {
  it(
    '[TXS-10] [regression] [B-transaction-misc02-05] kysely: a failed ROLLBACK after a failed COMMIT keeps the COMMIT failure (exceptional)',
    TIMEOUT,
    async () => {
      const run = await at('kysely:commitAndRollbackFail');

      expect(run).toMatchObject({ kind: 'defect', value: 'cleanup', released: 1 });
      expect(run['errors']).toContain('CommitOutcomeUnknown');
      expect(run['errorCauses']).toContain('commitError');
    },
  );

  it(
    '[TXS-12] [regression] [B-transaction-misc02-06] S-kysely-02 kysely: an abort while the pool is busy ends at once and sends nothing (exceptional)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:waiting')).toMatchObject({
        kind: 'aborted',
        value: 'reason',
        signalReason: 'reason',
        settledBeforeRelease: true,
        log: [],
      });
    },
  );

  it(
    '[TXS-13] [regression] S-drizzle-04 drizzle: an abort while the pool is busy ends at once and rolls back later (exceptional)',
    TIMEOUT,
    async () => {
      expect(await at('drizzle:waiting')).toMatchObject({
        kind: 'aborted',
        value: 'reason',
        settledBeforeRelease: true,
        log: ['begin', 'rollback'],
      });
    },
  );

  it(
    '[TXS-14] drizzle: a D1 or Neon HTTP class chain is a defect before anything is sent (invalid)',
    TIMEOUT,
    async () => {
      const drivers = { d1: 'D1Database', neon: 'NeonHttpDatabase' };

      for (const [driver, name] of Object.entries(drivers)) {
        expect(await at(`drizzle:driver:${driver}`)).toMatchObject({
          kind: 'defect',
          name: 'Error',
          message: containing(name),
          log: [],
          configs: [],
        });
      }
      expect(await at('drizzle:driver:pg')).toMatchObject({ kind: 'ok' });
      expect(await at('drizzle:driver:other')).toMatchObject({ kind: 'ok' });
    },
  );

  it(
    '[TXS-26] kysely: a failed release of the connection is the defect and keeps a bad ending (exceptional)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:releaseFails:value')).toMatchObject({
        kind: 'defect',
        value: 'releaseError',
      });
      const earlier = { failure: 'refused', throws: 'boom' };

      for (const [id, ending] of Object.entries(earlier)) {
        const run = await at(`kysely:releaseFails:${id}`);

        expect(run).toMatchObject({ kind: 'defect', value: 'releaseError' });
        expect(run['errors']).toContain(ending);
      }
    },
  );
});
