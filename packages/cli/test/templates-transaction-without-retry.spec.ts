import { stripVTControlCharacters } from 'node:util';
import { afterAll, describe, expect, it } from '@rstest/core';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';
import {
  LIBRARIES,
  PAGE,
  project,
  repositoryText,
  scenariosOf,
  typeCheck,
} from './support/templates-transaction-fixture.ts';
import {
  ONCE_SYNCHRONOUS_TYPES,
  ONCE_TYPES,
  RETRY_PROBE,
} from './support/templates-transaction-retry-probe.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const ONE_TRY = 'begin s1 s2 rollback';
const TWO_TRIES = 'begin s1 s2 rollback begin s1 s2 commit';
const NESTED_ONE_TRY = Object.freeze({
  kysely: 'begin outer savepoint be_sp_1 s1 s2 rollback to be_sp_1 release be_sp_1 rollback',
  drizzle: 'begin outer savepoint sp1 s1 s2 rollback to sp1 rollback',
});
const NESTED_GOOD_TRY = Object.freeze({
  kysely: 'begin outer savepoint be_sp_1 s1 s2 release be_sp_1 commit',
  drizzle: 'begin outer savepoint sp2 s1 s2 release sp2 commit',
});
const DEADLOCK_ONCE = Object.freeze({
  waits: [],
  attempts: [1],
  handles: [true],
  kind: 'failure',
  name: 'Deadlock',
});
const DEADLOCK_RETRIED = Object.freeze({
  log: TWO_TRIES,
  waits: [100],
  attempts: [1, 2],
  handles: [true, true],
  kind: 'ok',
  value: 'value',
});
const NOTHING_OPENED = Object.freeze({
  log: '',
  waits: [],
  attempts: [],
  handles: [],
  kind: 'defect',
  defect: 'trap',
});
const FORCED = ['nullOption', 'undefinedOption', 'trueOption', 'zeroOption'];

const lineOf = (call: string): number => ONCE_SYNCHRONOUS_TYPES.split('\n').indexOf(call) + 1;

const refusals = (
  output: string,
): readonly { line: number; namesTheDriver: boolean; namesTheMark: boolean }[] =>
  stripVTControlCharacters(output)
    .split(/\n(?=\S+:\d+:\d+ - error )/u)
    .map((diagnostic) => ({
      line: Number(/synchronous\.ts:(\d+):\d+ - error TS2554:/u.exec(diagnostic)?.[1]),
      namesTheDriver: /\bsynchronousDriverHasNoAsyncTransactions\b/u.test(diagnostic),
      namesTheMark: /\bIdempotent\b/u.test(diagnostic),
    }));

const at = scenariosOf(RETRY_PROBE);

afterAll(cleanupProjects);

describe('cli/templates-transaction-without-retry: types', () => {
  it(
    '[TX-30] the option takes a body with or without the mark, and only the value false (valid)',
    TIMEOUT,
    async () => {
      const dir = await project({ 'once-types.ts': ONCE_TYPES });
      const checked = await typeCheck(dir, 'tsconfig.json');

      expect(checked.output).toBe('');
      expect(checked.code).toBe(0);
    },
  );

  it(
    '[TX-34] a synchronous Drizzle driver with the option is a compile error that names the reason and not the mark (invalid)',
    TIMEOUT,
    async () => {
      const dir = await project({
        'synchronous/synchronous.ts': ONCE_SYNCHRONOUS_TYPES,
        'synchronous/tsconfig.json': JSON.stringify({
          extends: '../tsconfig.json',
          include: ['synchronous.ts'],
        }),
      });
      const checked = await typeCheck(dir, 'synchronous/tsconfig.json', '--pretty');

      expect(refusals(checked.output)).toStrictEqual(
        [
          'export const bare = transaction(body, { retryOnError: false });',
          'export const marked = transaction(idempotent(body), { retryOnError: false });',
        ].map((call) => ({ line: lineOf(call), namesTheDriver: true, namesTheMark: false })),
      );
    },
  );
});

for (const library of LIBRARIES) {
  const row = async (scenario: string): Promise<unknown> => await at(`${library}:${scenario}`);

  describe(`cli/templates-transaction-without-retry: ${library}`, () => {
    it(
      `[TX-31] [regression] ${library}: a deadlock with the option runs an unmarked body once with no wait (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await row('once')).toStrictEqual({ log: ONE_TRY, ...DEADLOCK_ONCE });
      },
    );

    it(
      `[TX-32] ${library}: the option wins over the mark of the body (valid)`,
      TIMEOUT,
      async () => {
        expect(await row('onceMarked')).toStrictEqual({ log: ONE_TRY, ...DEADLOCK_ONCE });
      },
    );

    it(
      `[TX-33] [regression] ${library}: a deadlock in a nested call with the option is undone to its savepoint, and nothing runs again (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await row('onceNested')).toStrictEqual({
          log: NESTED_ONE_TRY[library],
          ...DEADLOCK_ONCE,
        });
      },
    );

    it(
      `[TX-35] ${library}: an option whose read throws is a defect and opens no transaction (exceptional)`,
      TIMEOUT,
      async () => {
        expect(await row('trappedOption')).toStrictEqual(NOTHING_OPENED);
        expect(await row('proxyOption')).toStrictEqual(NOTHING_OPENED);
      },
    );

    it(
      `[TX-37] [regression] ${library}: an option forced past the compiler leaves the mark to decide (invalid)`,
      TIMEOUT,
      async () => {
        for (const forced of FORCED) {
          expect(await row(`${forced}:marked`)).toStrictEqual(DEADLOCK_RETRIED);
          expect(await row(`${forced}:bare`)).toStrictEqual({ log: ONE_TRY, ...DEADLOCK_ONCE });
        }
      },
    );

    it(
      `[TX-38] ${library}: the option is read once in an outer call and not at all in a nested one (valid)`,
      TIMEOUT,
      async () => {
        expect(await row('countedOption')).toStrictEqual({
          log: NESTED_ONE_TRY[library],
          ...DEADLOCK_ONCE,
          reads: { outer: 1, inner: 0 },
        });
      },
    );

    it(
      `[TX-39] [regression] ${library}: a nested call with the option runs again when its marked outer body runs again (valid)`,
      TIMEOUT,
      async () => {
        expect(await row('onceUnderRetry')).toMatchObject({
          log: `${NESTED_ONE_TRY[library]} ${NESTED_GOOD_TRY[library]}`,
          waits: [100],
          handles: [true, true],
          kind: 'ok',
          value: 'value',
        });
      },
    );
  });
}

describe('cli/templates-transaction-without-retry: the page', () => {
  it(
    '[TX-36] the Retry section of the page shows the call with the retry off (valid)',
    TIMEOUT,
    async () => {
      const page = await repositoryText(PAGE);
      const section = page.split('\n## Retry\n')[1]?.split('\n## ')[0] ?? '';

      expect(section.split('\n').filter((line) => line.startsWith('- '))).toStrictEqual([
        '- Mark the body: `transaction(idempotent(body))`. A body without the mark compiles only with the retry off.',
        '- Turn the retry off when the body is not safe to repeat: `transaction(body, { retryOnError: false })`. The body runs once and needs no mark, and a deadlock comes back as `Deadlock`. The option also wins over the mark.',
        '- Do only database work in the body. A rollback does not take back an e-mail or an API call, so a retry sends it again. Do that work after the transaction.',
        '- A nested transaction does not retry. It leaves the retry to the outer transaction, which runs again as a whole when `transaction` opened it. When the app opened the outer Drizzle transaction itself, the body runs once, and the app decides what to do with the failure. Kysely refuses that call.',
        '- The option of a nested call covers only that call. When a marked outer body runs again, the nested body runs again with it.',
        '- Do not wrap the result in `retry` for the same two failures. The tries multiply.',
      ]);
    },
  );
});
