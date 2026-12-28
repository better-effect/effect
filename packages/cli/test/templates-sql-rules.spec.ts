import { afterAll, describe, expect, it } from '@rstest/core';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';
import { LIBRARIES, scenariosOf } from './support/templates-transaction-fixture.ts';
import { RULES_PROBE } from './support/templates-sql-rules-probe.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const at = scenariosOf(RULES_PROBE);
const LOST_COMMIT = Object.freeze({
  kysely: ['commit', 'rollback'],
  drizzle: ['commit'],
});
const NESTED_KEYS = Object.freeze({
  kysely: [
    'savepoint be_sp_1',
    'release be_sp_1',
    'savepoint be_sp_2',
    'rollback to be_sp_2',
    'release be_sp_2',
  ],
  drizzle: ['savepoint sp1', 'release sp1', 'savepoint sp2', 'rollback to sp2'],
});

afterAll(cleanupProjects);

for (const library of LIBRARIES) {
  describe(`cli/templates-sql-rules: ${library}`, () => {
    it(
      `[SRT-01] [regression] [B-transaction-misc02-13] S-sql-13 ${library}: the line after a transaction runs only after COMMIT (valid)`,
      TIMEOUT,
      async () => {
        const lost = ['begin', ...NESTED_KEYS[library], ...LOST_COMMIT[library]];

        expect((await at(`${library}:value`))['log']).toStrictEqual(['begin', 'commit', 'after']);
        expect((await at(`${library}:failure`))['log']).toStrictEqual(['begin', 'rollback']);
        expect((await at(`${library}:commitLost`))['log']).toStrictEqual(lost);
      },
    );

    it(
      `[SRT-02] [regression] [B-invalidateAfterCommit-misc02-01] S-sql-14 ${library}: keys are published after the outer COMMIT, without those of an undone savepoint (valid)`,
      TIMEOUT,
      async () => {
        expect((await at(`${library}:keys`))['log']).toStrictEqual([
          'begin',
          ...NESTED_KEYS[library],
          'commit',
          'after',
          'publish users',
          'publish orders',
        ]);
      },
    );

    it(
      `[SRT-03] [regression] [B-transaction-misc02-09] S-sql-15 ${library}: each try takes one connection, and the later line runs once (valid)`,
      TIMEOUT,
      async () => {
        expect(await at(`${library}:conflictOnce`)).toMatchObject({
          kind: 'ok',
          taken: 2,
          log: ['begin', ...LOST_COMMIT[library], 'begin', 'commit', 'after'],
        });
      },
    );

    it(
      `[SRT-04] [regression] S-sql-17 ${library}: one statement op joins the transaction inside a body and uses the database outside (valid)`,
      TIMEOUT,
      async () => {
        expect(await at(`${library}:joined`)).toMatchObject({
          log: ['begin', 'query on tx', 'commit', 'after'],
          outside: ['query on pool'],
        });
      },
    );
  });
}

describe('cli/templates-sql-rules: one library or none', () => {
  it(
    '[SRT-05] [regression] S-sql-15 kysely: the connection is back in the pool before the caller goes on (valid)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:value')).toMatchObject({
        kind: 'ok',
        releasedBefore: 1,
        released: 1,
      });
      expect(await at('kysely:conflictOnce')).toMatchObject({ releasedBefore: 2, released: 2 });
    },
  );

  it(
    '[SRT-06] [regression] [B-toDbFailure-misc02-03] S-sql-20 a UniqueViolation of another copy matches by name and not by instanceof (valid)',
    TIMEOUT,
    async () => {
      const violation = {
        name: 'UniqueViolation',
        constraint: 'users_email_key',
        transient: false,
      };

      expect(await at('copies:own')).toStrictEqual({ ...violation, sameCopy: true });
      expect(await at('copies:other')).toStrictEqual({ ...violation, sameCopy: false });
    },
  );
});
