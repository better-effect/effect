import { ok as assert } from 'node:assert/strict';
import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import type { ExecResult } from '../src/ports.ts';
import {
  hasFields,
  isListOf,
  isNumber,
  isRecord,
  isString,
  readJson,
} from './support/json-read.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { EVENT_LOG_PROBE, EVENT_LOG_TYPES } from './support/templates-event-log-probe.ts';
import {
  FAILURES_ID,
  FIXTURE_TIMEOUT_MS,
  tscPath,
  written,
} from './support/templates-sql-cases.ts';

const EVENT_LOG_ID = 'src/migrated/event-log.ts';
const IMPORT =
  "import { eventLog } from './migrated/event-log.ts';\nexport const makeLog = eventLog;\n";
const IMPORT_WITH_AIRLOCKS = `${IMPORT}export { transaction } from '../airlocks/kysely.ts';
export { pg } from '../airlocks/pg.ts';
export { sqlite } from '../airlocks/sqlite.ts';
import '../airlocks/transaction-guard.ts';
`;
const CLOCK_TIME = 1_750_000_000_000;

const eventLogFile = (status: 'written' | 'present') => ({
  module: EVENT_LOG_ID,
  path: EVENT_LOG_ID,
  status,
});

const isBatch = hasFields({
  statements: isListOf(isString),
  appended: isListOf(hasFields({ id: isString })),
  entries: isListOf(hasFields({ sequence: isNumber })),
});

type Generated = Awaited<ReturnType<typeof generateModules>>;

interface Shared {
  readonly files: Generated;
  readonly tsc: ExecResult;
  readonly probe: ExecResult;
}

afterAll(cleanupProjects);

async function generated(files: Readonly<Record<string, string>>): Promise<{
  readonly dir: string;
  readonly result: Generated;
}> {
  const dir = await makeProject(files);
  const result = await generateModules(await projectInfo(dir), ['src/input.ts'], realPorts);
  return { dir, result };
}

async function buildShared(): Promise<Shared> {
  const { dir, result } = await generated({
    'package.json': '{"type":"module"}',
    'src/input.ts': IMPORT_WITH_AIRLOCKS,
    'src/type-check.ts': EVENT_LOG_TYPES,
    'probe.mjs': EVENT_LOG_PROBE,
  });
  await linkWorkspace(dir, ['core']);
  const node = async (...args: readonly string[]): Promise<ExecResult> =>
    realPorts.exec.run(process.execPath, args, dir);
  return {
    files: result,
    tsc: await node(tscPath, '--noEmit', '-p', 'tsconfig.json'),
    probe: await node('--conditions=@better-effect/source', 'probe.mjs'),
  };
}

let pending: Promise<Shared> | undefined;

async function shared(): Promise<Shared> {
  pending ??= buildShared();
  const found = await pending;
  expect(found.files).toStrictEqual([
    eventLogFile('written'),
    written(FAILURES_ID),
    written('airlocks/pg.ts'),
    written('airlocks/sqlite.ts'),
    written('airlocks/transaction-guard.ts'),
    written('airlocks/kysely.ts'),
  ]);
  return found;
}

async function played(scenario: string): Promise<unknown> {
  const { probe } = await shared();
  expect(probe.code, probe.stderr).toBe(0);
  return readJson(probe.stdout, isRecord, 'the probe output')[scenario];
}

describe('cli/templates-event-log', () => {
  it('[EVL-1686-1] src/migrated/event-log.ts and sql-failures are written in registry order, with nothing else', async () => {
    const { result } = await generated({ 'src/input.ts': IMPORT });
    expect(result).toStrictEqual([eventLogFile('written'), written(FAILURES_ID)]);
  });

  it('[EVL-1686-2] an existing src/migrated/event-log.ts stays unchanged', async () => {
    const { dir, result } = await generated({ 'src/input.ts': IMPORT, [EVENT_LOG_ID]: 'mine\n' });
    expect(result).toStrictEqual([eventLogFile('present'), written(FAILURES_ID)]);
    expect(await readFileText(dir, EVENT_LOG_ID)).toBe('mine\n');
  });

  it(
    '[EVL-1686-3] the generated files compile strictly, also an append in a transaction, and eventLog requires an airlock',
    async () => {
      const { tsc } = await shared();
      expect(tsc.stdout + tsc.stderr).toBe('');
      expect(tsc.code).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-1686-4] two events appended in one call use one insert and are read back in order',
    async () => {
      const batch = await played('batch');
      assert(isBatch(batch), `unexpected batch: ${JSON.stringify(batch)}`);
      const ids = batch.appended.map((event) => event.id);
      const sequences = batch.entries.map((entry) => entry.sequence);

      expect(batch.statements).toStrictEqual(['insert']);
      expect(batch.appended).toStrictEqual([
        {
          id: ids[0],
          event: 'todoAdded',
          primaryKey: 't1',
          payload: [1, 2],
          createdAt: CLOCK_TIME,
        },
        { id: ids[1], event: 'todoDone', primaryKey: 't2', payload: [3], createdAt: CLOCK_TIME },
      ]);
      expect(ids).not.toContain('');
      expect(new Set(ids).size).toBe(2);
      expect(batch.entries).toStrictEqual(
        batch.appended.map((event, index) => ({ ...event, sequence: sequences[index] })),
      );
      expect(sequences[1]).toBeGreaterThan(sequences[0] ?? Number.POSITIVE_INFINITY);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-1686-5] an empty log has no entries, and an append of no events runs no statement',
    async () => {
      expect(await played('nothing')).toStrictEqual({ entries: [], appended: [], statements: [] });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-1686-6] an event appended in a transaction is kept after a value and gone after a failure',
    async () => {
      expect(await played('inTransaction')).toStrictEqual({
        value: { kind: 'ok', statements: ['begin', 'insert', 'commit'], keys: ['t1'] },
        failure: { kind: 'failure', statements: ['begin', 'insert', 'rollback'], keys: [] },
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-1686-7] a driver error becomes the typed failure with its cause after one statement',
    async () => {
      const failure = { kind: 'failure', name: 'DatabaseTimeout', sameCause: true };
      expect(await played('driverError')).toStrictEqual({
        append: { ...failure, statements: ['insert'] },
        entries: { ...failure, statements: ['select'] },
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-1686-8] an append with an already aborted signal ends aborted and leaves the log unchanged',
    async () => {
      expect(await played('aborted')).toStrictEqual({ kind: 'aborted', keys: ['t1'] });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-1686-9] sequence and createdAt are numbers when the driver reads them as text',
    async () => {
      expect(await played('textNumbers')).toStrictEqual({ sequence: 1, createdAt: CLOCK_TIME });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EVL-1686-10] a returned event keeps its fields when the caller changes the input afterwards',
    async () => {
      expect(await played('changedInput')).toStrictEqual({ event: 'todoAdded', primaryKey: 't1' });
    },
    FIXTURE_TIMEOUT_MS,
  );
});
