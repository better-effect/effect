import { afterAll, describe, expect, it } from '@rstest/core';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';
import {
  LIBRARIES,
  project,
  scenariosOf,
  typeCheck,
} from './support/templates-transaction-fixture.ts';
import { OPTION_TYPES } from './support/templates-transaction-option-types.ts';
import { OPTIONS_PROBE } from './support/templates-transaction-options-probe.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const at = scenariosOf(OPTIONS_PROBE);

const PLAIN = ['begin', 'body', 'commit'];
const SENT = Object.freeze({
  kysely: {
    log: ['isolation serializable', 'access read only', ...PLAIN],
    configs: [],
  },
  drizzle: {
    log: PLAIN,
    configs: [[{ isolationLevel: 'serializable', accessMode: 'read only' }]],
  },
});
const UNSENT = Object.freeze({
  kysely: { log: PLAIN, configs: [] },
  drizzle: { log: PLAIN, configs: [[]] },
});
const NESTED_FIELDS = Object.freeze({
  kysely: { nestedIsolation: 'isolation', nestedReadOnly: 'readOnly' },
  drizzle: {
    nestedIsolation: 'isolation',
    nestedReadOnly: 'readOnly',
    nestedDeferrable: 'deferrable',
    nestedBehavior: 'behavior',
  },
});

const containing = (text: string): unknown => expect.stringContaining(text);
const namedTypeError = (option: string) => ({
  kind: 'defect',
  name: 'TypeError',
  message: containing(option),
});

async function expectConfig(id: string, config: object): Promise<void> {
  expect(await at(id)).toMatchObject({ kind: 'ok', configs: [[config]] });
}

async function expectRefused(id: string, option: string): Promise<void> {
  expect(await at(id)).toMatchObject({ ...namedTypeError(option), log: [], configs: [] });
}

afterAll(cleanupProjects);

for (const library of LIBRARIES) {
  describe(`cli/templates-transaction: ${library} options`, () => {
    it(
      `[TXS-05] ${library}: the outer transaction passes its options and passes none without them (valid)`,
      TIMEOUT,
      async () => {
        expect(await at(`${library}:both`)).toMatchObject({ kind: 'ok', ...SENT[library] });
        expect(await at(`${library}:none`)).toMatchObject({ kind: 'ok', ...UNSENT[library] });
        expect(await at(`${library}:empty`)).toMatchObject({ kind: 'ok', ...UNSENT[library] });
      },
    );

    it(
      `[TXS-06] ${library}: a nested call with any option is a TypeError and sends no savepoint (invalid)`,
      TIMEOUT,
      async () => {
        for (const [id, option] of Object.entries(NESTED_FIELDS[library])) {
          expect(await at(`${library}:${id}`)).toMatchObject({
            kind: 'ok',
            nested: namedTypeError(option),
            log: PLAIN,
          });
        }
        expect(await at(`${library}:nestedUndefined`)).toMatchObject({ nested: { kind: 'ok' } });
      },
    );

    it(
      `[TXS-16] ${library}: each option field is read once and a throwing getter sends nothing (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await at(`${library}:getterThrows`)).toMatchObject({
          kind: 'defect',
          value: 'boom',
          log: [],
          configs: [],
        });
        expect(await at(`${library}:changing`)).toMatchObject({
          kind: 'ok',
          reads: { isolation: 1, readOnly: 1 },
          ...SENT[library],
        });
      },
    );
  });
}

describe('cli/templates-transaction: option types', () => {
  it(
    '[TXS-15] a wrong option type is a compile error and snapshot is for Kysely only (invalid)',
    TIMEOUT,
    async () => {
      const dir = await project({ 'option-types.ts': OPTION_TYPES });
      const checked = await typeCheck(dir, 'tsconfig.json');

      expect(checked.output).toBe('');
      expect(checked.code).toBe(0);
    },
  );
});

describe('cli/templates-transaction: the options of each Drizzle dialect', () => {
  it('[TXS-19] PostgreSQL maps each supported option and refuses behavior', TIMEOUT, async () => {
    await expectConfig('drizzle:pg:isolation', { isolationLevel: 'read committed' });
    await expectConfig('drizzle:pg:readOnly', { accessMode: 'read only' });
    await expectConfig('drizzle:pg:deferrable', { deferrable: true });
    await expectRefused('drizzle:pg:behavior', 'behavior');
  });

  it('[TXS-20] MySQL maps isolation and readOnly and refuses the rest', TIMEOUT, async () => {
    await expectConfig('drizzle:mysql:isolation', { isolationLevel: 'read committed' });
    await expectConfig('drizzle:mysql:both', {
      isolationLevel: 'serializable',
      accessMode: 'read only',
    });
    await expectRefused('drizzle:mysql:deferrable', 'deferrable');
    await expectRefused('drizzle:mysql:behavior', 'behavior');
  });

  it('[TXS-21] async SQLite maps behavior and refuses the rest', TIMEOUT, async () => {
    await expectConfig('drizzle:sqlite:behavior', { behavior: 'immediate' });
    await expectRefused('drizzle:sqlite:isolation', 'isolation');
    await expectRefused('drizzle:sqlite:readOnly', 'readOnly');
    await expectRefused('drizzle:sqlite:deferrable', 'deferrable');
  });

  it('[TXS-22] MySQL readOnly alone sends repeatable read with read only', TIMEOUT, async () => {
    await expectConfig('drizzle:mysql:readOnly', {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  });

  it(
    '[TXS-27] an unknown entity kind refuses each option and runs with none',
    TIMEOUT,
    async () => {
      for (const option of ['isolation', 'readOnly', 'deferrable', 'behavior']) {
        await expectRefused(`drizzle:other:${option}`, option);
      }
      expect(await at('drizzle:other:none')).toMatchObject({ kind: 'ok', configs: [[]] });
    },
  );
});

describe('cli/templates-transaction: the options of Kysely', () => {
  const refusals = [
    ['the isolation level that Kysely rejects', 'invalidLevel'],
    ['the access mode that Kysely rejects', 'invalidAccess'],
    ['the level that the SQL Server driver does not know', 'unknownLevel'],
    ['the server code 42601', 'postgresSyntax'],
    ['the server code 0A000', 'postgresUnsupported'],
    ['the server code 1064', 'mysqlSyntax'],
    ['the server code 1235', 'mysqlUnsupported'],
  ] as const;

  for (const [title, id] of refusals) {
    it(`[TXS-25] kysely: ${title} is a defect with that error (invalid)`, TIMEOUT, async () => {
      const run = await at(`kysely:${id}`);

      expect(run).toMatchObject({ kind: 'defect', sameError: true, released: 1 });
      expect(run['log']).not.toContain('body');
      expect(run['log']).not.toContain('rollback');
    });
  }

  it(
    '[TXS-25] kysely: the defect is the error object and a server error with no option stays a failure',
    TIMEOUT,
    async () => {
      expect(await at('kysely:exactError')).toMatchObject({ kind: 'defect', value: 'beginError' });
      expect(await at('kysely:serverWithoutOption')).toMatchObject({
        kind: 'failure',
        name: 'DatabaseError',
      });
    },
  );

  it(
    '[TXS-28] kysely: a lost connection with an option stays a typed failure (exceptional)',
    TIMEOUT,
    async () => {
      const quiet = { log: ['access read only', 'begin'], released: 1 };

      expect(await at('kysely:lostWithOption')).toMatchObject({
        kind: 'failure',
        name: 'ConnectionFailed',
        causeIs: 'commitError',
        ...quiet,
      });
      expect(await at('kysely:uncodedWithOption')).toMatchObject({
        kind: 'failure',
        name: 'DatabaseError',
        ...quiet,
      });
    },
  );

  it(
    '[TXS-32] kysely: an option that the driver would drop is refused before a connection (invalid)',
    TIMEOUT,
    async () => {
      const refused = {
        sqliteIsolation: 'isolation',
        sqliteReadOnly: 'readOnly',
        sqliteReadWrite: 'readOnly',
        mssqlReadOnly: 'readOnly',
      };

      for (const [id, option] of Object.entries(refused)) {
        expect(await at(`kysely:${id}`)).toMatchObject({
          ...namedTypeError(option),
          log: [],
          connections: 0,
        });
      }
      expect(await at('kysely:sqliteNone')).toMatchObject({ kind: 'ok', log: PLAIN });
      expect(await at('kysely:mssqlIsolation')).toMatchObject({
        kind: 'ok',
        log: ['isolation serializable', ...PLAIN],
      });
    },
  );
});
