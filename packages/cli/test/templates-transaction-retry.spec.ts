import { join } from 'node:path';
import { ESLint } from 'eslint';
import { parser } from 'typescript-eslint';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import {
  LIBRARIES,
  PAGE,
  guardText,
  project,
  repositoryText,
  scenariosOf,
  textOf,
  typeCheck,
} from './support/templates-transaction-fixture.ts';
import { RETRY_PROBE, RETRY_TYPES } from './support/templates-transaction-retry-probe.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const ONE_TRY = 'begin s1 s2 rollback';
const GOOD_TRY = 'begin s1 s2 commit';
const NESTED_TRIES = Object.freeze({
  kysely: [
    'begin outer savepoint be_sp_1 s1 s2 rollback to be_sp_1 release be_sp_1 rollback',
    'begin outer savepoint be_sp_1 s1 s2 release be_sp_1 commit',
  ],
  drizzle: [
    'begin outer savepoint sp1 s1 s2 rollback to sp1 rollback',
    'begin outer savepoint sp2 s1 s2 release sp2 commit',
  ],
});
const RETRY_FIELDS = ['database.times', 'database.policy('];
const RETRY_CONSTANTS = [
  'AIRLOCK_RETRY_BASE',
  'AIRLOCK_RETRY_FACTOR',
  'AIRLOCK_RETRY_MAX_DELAY',
  'AIRLOCK_RETRY_TIMES',
];
const RETRY_RULES = [
  'no-shared-op-state',
  'check-signal-in-loops',
  'no-instant-network-retry',
  'no-weakmap-side-table',
];
const WEAK_SET_CONTROL =
  'const seen = new WeakSet<object>(); export const has = (one: object) => seen.has(one);';

const BARE_TYPES = RETRY_TYPES.replaceAll(/^\/\/ @ts-expect-error.*\n/gmu, '');

const lineOf = (call: string): number => BARE_TYPES.split('\n').indexOf(call) + 1;

const refusals = (output: string): readonly { line: number; namesTheMark: boolean }[] =>
  output.split(/\n(?=\S)/u).map((diagnostic) => ({
    line: Number(/^retry-types\.ts\((\d+),/u.exec(diagnostic)?.[1]),
    namesTheMark: /error TS2345:[\s\S]*\bIdempotent\b/u.test(diagnostic),
  }));

const at = scenariosOf(RETRY_PROBE);

async function findings(text: string): Promise<readonly (string | null)[]> {
  const cwd = await makeProject({});
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: { '@better-effect': await loadRealPlugin() },
        rules: Object.fromEntries(
          RETRY_RULES.map((name) => [`@better-effect/${name}`, 'error' as const]),
        ),
      },
    ],
  });
  const [result] = await eslint.lintText(text, { filePath: join(cwd, 'airlocks/x.ts') });
  return (result?.messages ?? []).map((message) => message.ruleId);
}

afterAll(cleanupProjects);

describe('cli/templates-transaction-retry: types', () => {
  it(
    '[TX-18] an unmarked body is a compile error for both libraries (invalid)',
    TIMEOUT,
    async () => {
      const dir = await project({ 'retry-types.ts': RETRY_TYPES });
      const checked = await typeCheck(dir, 'tsconfig.json');

      expect(checked.output).toBe('');
      expect(checked.code).toBe(0);

      const bare = await typeCheck(
        await project({ 'retry-types.ts': BARE_TYPES }),
        'tsconfig.json',
      );

      expect(refusals(bare.output)).toStrictEqual([
        { line: lineOf('kysely(kyselyBody);'), namesTheMark: true },
        { line: lineOf('drizzle(drizzleBody);'), namesTheMark: true },
      ]);
    },
  );
});

for (const library of LIBRARIES) {
  const row = async (scenario: string): Promise<unknown> => await at(`${library}:${scenario}`);

  describe(`cli/templates-transaction-retry: ${library}`, () => {
    it(
      `[TX-19] [regression] S-sql-12 ${library}: a deadlock in statement 2 runs statements 1 and 2 again in a new transaction (valid)`,
      TIMEOUT,
      async () => {
        expect(await row('deadlockOnce')).toMatchObject({
          log: `${ONE_TRY} ${GOOD_TRY}`,
          waits: [100],
          handles: [true, true],
          kind: 'ok',
          value: 'value',
        });
      },
    );

    it(
      `[TX-20] [regression] ${library}: an unmarked body forced past the compiler runs once and gives Deadlock (invalid)`,
      TIMEOUT,
      async () => {
        expect(await row('unmarked')).toMatchObject({
          log: ONE_TRY,
          waits: [],
          kind: 'failure',
          name: 'Deadlock',
        });
      },
    );

    it(
      `[TX-21] ${library}: an abort in the wait ends as aborted and opens no transaction (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await row('abortInWait')).toMatchObject({
          log: ONE_TRY,
          waits: [13],
          kind: 'aborted',
        });
      },
    );

    it(
      `[TX-22] ${library}: a deadlock in a nested transaction re-runs only the outer one (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await row('nested')).toMatchObject({
          log: NESTED_TRIES[library].join(' '),
          waits: [100],
          kind: 'ok',
        });
      },
    );

    it(`[TX-23] ${library}: the body sees attempt 1, then attempt 2 (valid)`, TIMEOUT, async () => {
      expect(await row('deadlockOnce')).toMatchObject({ attempts: [1, 2] });
    });

    it(
      `[TX-24] [regression] ${library}: a statement timeout is not retried (invalid)`,
      TIMEOUT,
      async () => {
        expect(await row('statementTimeout')).toMatchObject({
          log: ONE_TRY,
          waits: [],
          kind: 'failure',
          name: 'DatabaseTimeout',
        });
      },
    );

    it(
      `[TX-25] [regression] ${library}: the retry fields come from database and no retry constants are inlined (valid)`,
      TIMEOUT,
      () => {
        const text = `${textOf(library)}\n${guardText()}`;
        const numbers = [...text.matchAll(/\b\d[\d_]*\b/gu)].map((match) => match[0]);

        expect(RETRY_FIELDS.filter((name) => !text.includes(name))).toStrictEqual([]);
        expect(RETRY_CONSTANTS.filter((name) => text.includes(name))).toStrictEqual([]);
        expect(numbers.filter((number) => number !== '0' && number !== '1')).toStrictEqual([]);
      },
    );

    it(
      `[TX-26] [regression] ${library}: the four retry lint rules report nothing on the text (valid)`,
      TIMEOUT,
      async () => {
        expect(await findings(textOf(library))).toStrictEqual([]);
        expect(await findings(guardText())).toStrictEqual([]);
        expect(await findings(WEAK_SET_CONTROL)).toStrictEqual([
          '@better-effect/no-weakmap-side-table',
        ]);
      },
    );

    it(
      `[TX-29] ${library}: a handle whose read throws is a defect and opens no transaction (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await row('trappedHandle')).toMatchObject({ log: '', waits: [], kind: 'defect' });
      },
    );
  });
}

describe('cli/templates-transaction-retry: a handle that the app opened', () => {
  it(
    '[TX-28] kysely: a handle that the app opened is a defect with nothing sent and no wait (invalid)',
    TIMEOUT,
    async () => {
      expect(await at('kysely:foreignHandle')).toMatchObject({
        log: '',
        waits: [],
        kind: 'defect',
      });
    },
  );

  it(
    '[TX-28] [regression] drizzle: a deadlock on a handle that the app opened runs the body once with no wait (exceptional)',
    TIMEOUT,
    async () => {
      expect(await at('drizzle:foreignHandle')).toMatchObject({
        log: 'savepoint sp1 s1 s2 rollback to sp1',
        waits: [],
        kind: 'failure',
        name: 'Deadlock',
      });
    },
  );
});

describe('cli/templates-transaction-retry: the page', () => {
  it(
    '[TX-27] the page has a Retry section on both failures, the mark, outside effects and nesting (valid)',
    TIMEOUT,
    async () => {
      const page = await repositoryText(PAGE);
      const section = page.split('\n## Retry\n')[1]?.split('\n## ')[0] ?? '';
      const prose = section.replaceAll(/\s+/gu, ' ');

      for (const term of ['Deadlock', 'SerializationFailure', 'idempotent', 'e-mail', 'nested']) {
        expect(prose).toContain(term);
      }
    },
  );
});
