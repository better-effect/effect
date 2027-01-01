import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import type { GeneratedFile } from '../src/types.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import {
  cleanupProjects,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import {
  fixture,
  guardText,
  GUIDE,
  LIBRARIES,
  PAGE,
  pageTextOf,
  played,
  repositoryText,
  runExample,
  textOf,
} from './support/templates-transaction-fixture.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const FAILURES_ID = 'airlocks/sql-failures.ts';
const GUARD_ID = 'airlocks/transaction-guard.ts';
const KEPT = '// mine\n';
const COMMITTED = ['begin', 'body', 'commit'];
const ROLLED_BACK = ['begin', 'body', 'rollback'];
const FAILED_COMMIT = Object.freeze({
  kysely: ['begin', 'body', 'commit', 'rollback'],
  drizzle: COMMITTED,
});

const importOf = (library: string): string =>
  `import { transaction as ${library} } from '../airlocks/${library}.ts';\nexport const ${library}Used = ${library};\n`;

async function generated(files: Readonly<Record<string, string>>): Promise<{
  readonly dir: string;
  readonly result: readonly GeneratedFile[];
}> {
  const dir = await makeProject(files);
  const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
  return { dir, result };
}

const statuses = (result: readonly GeneratedFile[]): Readonly<Record<string, string>> =>
  Object.fromEntries(result.map((file) => [file.path, file.status]));

async function expectWritten(library: 'kysely' | 'drizzle'): Promise<void> {
  const id = `airlocks/${library}.ts`;
  const { dir, result } = await generated({ 'src/a.ts': importOf(library) });

  expect(statuses(result)).toStrictEqual({
    [FAILURES_ID]: 'written',
    [GUARD_ID]: 'written',
    [id]: 'written',
  });
  expect(await readFileText(dir, id)).toBe(
    `// better-effect template ${id} ${CLI_VERSION}\n${textOf(library)}`,
  );
  expect(await readFileText(dir, GUARD_ID)).toBe(
    `// better-effect template ${GUARD_ID} ${CLI_VERSION}\n${guardText()}`,
  );
  const failures = await readFileText(dir, FAILURES_ID);
  expect(failures.split('\n')[0]).toBe(`// better-effect template ${FAILURES_ID} ${CLI_VERSION}`);
  expect(failures).toContain('\nexport type DatabaseFailure =');
}

const fences = (text: string): readonly string[] =>
  [...text.matchAll(/^```ts(?: reference)?\n([\s\S]*?)^```$/gmu)].map((match) => match[1] ?? '');

afterAll(cleanupProjects);

describe('cli/templates-transaction: what is written', () => {
  it(
    '[TX-01] an import of airlocks/kysely.ts writes it and airlocks/transaction-guard.ts',
    TIMEOUT,
    async () => {
      await expectWritten('kysely');
    },
  );

  it(
    '[TX-02] an import of airlocks/drizzle.ts writes it and airlocks/transaction-guard.ts',
    TIMEOUT,
    async () => {
      await expectWritten('drizzle');
    },
  );

  it(
    '[TX-03] both imports write each file once in registry order and keep a present file',
    TIMEOUT,
    async () => {
      const { dir, result } = await generated({
        'src/a.ts': LIBRARIES.map(importOf).join(''),
        'airlocks/kysely.ts': KEPT,
      });
      const paths = result.map((file) => file.path);

      expect(statuses(result)).toStrictEqual({
        [FAILURES_ID]: 'written',
        [GUARD_ID]: 'written',
        'airlocks/kysely.ts': 'present',
        'airlocks/drizzle.ts': 'written',
      });
      expect(paths).toStrictEqual(
        Object.keys(TEMPLATES).filter((id) => paths.some((p) => p === id)),
      );
      expect(await readFileText(dir, 'airlocks/kysely.ts')).toBe(KEPT);
    },
  );
});

describe('cli/templates-transaction: types', () => {
  it(
    '[TX-04] [regression] S-drizzle-01 the files compile without the libraries and refuse a missing or too narrow db',
    TIMEOUT,
    async () => {
      const { tsc } = await fixture();

      expect(tsc.output).toBe('');
      expect(tsc.code).toBe(0);
    },
  );

  it(
    '[TX-16] [regression] S-drizzle-02 a synchronous Drizzle driver is a compile error that names the reason (invalid)',
    TIMEOUT,
    async () => {
      const { synchronous } = await fixture();

      expect(synchronous.output).toContain('synchronousDriverHasNoAsyncTransactions');
      expect(synchronous.code).not.toBe(0);
    },
  );
});

for (const library of LIBRARIES) {
  describe(`cli/templates-transaction: ${library} at run time`, () => {
    it(
      `[TX-05] [regression] [B-transaction-misc02-01] S-sql-01 ${library}: a value is committed and the body sees the transaction handle (valid)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'value');

        expect(run).toMatchObject({ log: COMMITTED, kind: 'ok', value: 'value' });
        expect(run.seen).toStrictEqual(['tx', 'kept']);
        expect(run.callerDepsKept).toBe(true);
      },
    );

    it(
      `[TX-06] [regression] [B-transaction-misc02-03] S-sql-03 ${library}: a typed failure rolls back and comes back unchanged (invalid)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'typedFailure');

        expect(run).toMatchObject({ log: ROLLED_BACK, kind: 'failure', sameFailure: true });
      },
    );

    it(
      `[TX-07] ${library}: a thrown value rolls back and ends as that defect (exceptional)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'throws');

        expect(run).toMatchObject({ log: ROLLED_BACK, kind: 'defect', sameDefect: true });
      },
    );

    it(
      `[TX-08] ${library}: an abort while the body waits rolls back (exceptional)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'abortWhileWaiting');

        expect(run).toMatchObject({ log: ROLLED_BACK, kind: 'aborted' });
      },
    );

    it(
      `[TX-09] ${library}: an aborted signal opens no transaction (exceptional)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'abortedFirst');

        expect(run).toMatchObject({ log: [], kind: 'aborted' });
      },
    );

    it(
      `[TX-10] [regression] [B-transaction-misc02-02] S-sql-02 ${library}: a lost connection at begin is ConnectionFailed and runs no body (invalid)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'beginFails');

        expect(run).toMatchObject({
          log: ['begin'],
          kind: 'failure',
          name: 'ConnectionFailed',
          sameCause: true,
        });
      },
    );

    it(
      `[TX-11] [regression] S-sql-04 ${library}: an abort before COMMIT rolls back a value (exceptional)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'abortThenValue');

        expect(run).toMatchObject({ log: ROLLED_BACK, kind: 'aborted' });
      },
    );

    it(
      `[TX-12] ${library}: an abort after COMMIT is sent keeps the committed value (valid)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'abortDuringCommit');

        expect(run).toMatchObject({ log: COMMITTED, kind: 'ok', value: 'value' });
      },
    );

    it(
      `[TX-13] [regression] S-sql-05 ${library}: a lost connection at COMMIT is CommitOutcomeUnknown, aborted or not (exceptional)`,
      TIMEOUT,
      async () => {
        const unknown = {
          log: FAILED_COMMIT[library],
          kind: 'failure',
          name: 'CommitOutcomeUnknown',
          sameCause: true,
          transient: false,
        };

        expect(await played(library, 'commitLost')).toMatchObject(unknown);
        expect(await played(library, 'commitLostAborted')).toMatchObject(unknown);
      },
    );

    it(
      `[TX-14] [regression] [B-transaction-misc02-04] ${library}: a serialization error at every COMMIT is tried 3 more times, then stays SerializationFailure (invalid)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'commitConflict');
        const round = FAILED_COMMIT[library];

        expect(run).toMatchObject({
          log: [...round, ...round, ...round, ...round],
          waits: [100, 200, 400],
          kind: 'failure',
          name: 'SerializationFailure',
          sameCause: true,
        });
      },
    );

    it(
      `[TX-15] ${library}: a failing rollback is never CommitOutcomeUnknown (exceptional)`,
      TIMEOUT,
      async () => {
        const run = await played(library, 'rollbackFails');

        expect(run.name).not.toBe('CommitOutcomeUnknown');
        expect(run.log.filter((entry) => entry === 'begin')).toHaveLength(1);
      },
    );
  });
}

describe('cli/templates-transaction: the page', () => {
  it(
    '[TX-17] [regression] the page shows both recipes and the shared guard, explains an unknown commit with a running example, and the guide links to it',
    TIMEOUT,
    async () => {
      const page = await repositoryText(PAGE);
      const section = page.split('\n## CommitOutcomeUnknown\n')[1]?.split('\n## ')[0] ?? '';
      const prose = section.replaceAll(/```[\s\S]*?```/gu, '').replaceAll(/\s+/gu, ' ');
      const example = await runExample(fences(section)[0] ?? '');

      expect(fences(page).slice(0, 3)).toStrictEqual(
        await Promise.all([
          ...LIBRARIES.map(async (library) => await pageTextOf(library)),
          pageTextOf(GUARD_ID),
        ]),
      );
      for (const term of ['landed', 'idempotency key', 'back', 'retr']) {
        expect(prose).toContain(term);
      }
      expect(example.tsc.output).toBe('');
      expect(example.runs).toStrictEqual({
        found: { kind: 'ok', value: 'order-1', sameCause: false, begins: 1 },
        missing: { kind: 'failure', name: 'CommitOutcomeUnknown', sameCause: true, begins: 1 },
      });
      expect(await repositoryText(GUIDE)).toMatch(/\]\((?:\.\/)?sql-transaction-airlocks\.md[)#]/u);
    },
  );
});
