import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { importSites } from '../src/airlock-imports.ts';
import { planDependencies, RELEASE_VERSIONS } from '../src/deps.ts';
import { generateModules } from '../src/generate.ts';
import type { ExecResult } from '../src/ports.ts';
import type { ImportStyle } from '../src/types.ts';
import { isRecord, readJson } from './support/json-read.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { POOL_PROBE, POOL_TYPES } from './support/templates-pool-probe.ts';
import { FIXTURE_TIMEOUT_MS, tscPath } from './support/templates-sql-cases.ts';

const POOL_MODULE = 'src/migrated/pool.ts';
const IMPORT = "import { pool } from './migrated/pool.ts';\nexport const make = pool;\n";
const IMPORT_LINE = /^import .*$/gmu;

const poolFile = (status: 'written' | 'present') => ({
  module: POOL_MODULE,
  path: POOL_MODULE,
  status,
});

type Generated = Awaited<ReturnType<typeof generateModules>>;

interface Shared {
  readonly files: Generated;
  readonly tsc: ExecResult;
  readonly probe: ExecResult;
}

afterAll(cleanupProjects);

async function generated(
  files: Readonly<Record<string, string>>,
  importStyle: ImportStyle = 'packages',
): Promise<{ readonly dir: string; readonly result: Generated }> {
  const dir = await makeProject(files);
  const project = await projectInfo(dir, { importStyle });
  const result = await generateModules(project, ['src/input.ts'], realPorts);
  return { dir, result };
}

async function buildShared(): Promise<Shared> {
  const { dir, result } = await generated({
    'package.json': '{"type":"module"}',
    'src/input.ts': IMPORT,
    'src/type-check.ts': POOL_TYPES,
    'probe.mjs': POOL_PROBE,
  });
  await linkWorkspace(dir, ['sync']);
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
  expect(found.files).toStrictEqual([poolFile('written')]);
  return found;
}

async function played(scenario: string): Promise<unknown> {
  const { probe } = await shared();
  expect(probe.code, probe.stderr).toBe(0);
  return readJson(probe.stdout, isRecord, 'the probe output')[scenario];
}

async function importLinesOf(importStyle: ImportStyle): Promise<readonly string[]> {
  const { dir, result } = await generated({ 'src/input.ts': IMPORT }, importStyle);
  expect(result).toStrictEqual([poolFile('written')]);
  const text = await readFileText(dir, POOL_MODULE);
  return text.match(IMPORT_LINE) ?? [];
}

describe('cli/templates-pool', () => {
  it('[POOL-01] src/migrated/pool.ts is written with one import of semaphore in each import style', async () => {
    expect(await importLinesOf('packages')).toStrictEqual([
      "import { semaphore } from '@better-effect/sync';",
    ]);
    expect(await importLinesOf('kit')).toStrictEqual([
      "import { semaphore } from '@better-effect/kit/sync';",
    ]);
  });

  it('[POOL-02] an existing src/migrated/pool.ts stays unchanged and is reported as present', async () => {
    const { dir, result } = await generated({ 'src/input.ts': IMPORT, [POOL_MODULE]: 'mine\n' });
    expect(result).toStrictEqual([poolFile('present')]);
    expect(await readFileText(dir, POOL_MODULE)).toBe('mine\n');
  });

  it('[POOL-03] the dependency stage adds @better-effect/sync for the written file', async () => {
    const { dir, result } = await generated({
      'package.json': '{"type":"module"}',
      'src/input.ts': IMPORT,
    });
    expect(result).toStrictEqual([poolFile('written')]);
    const used = importSites(POOL_MODULE, await readFileText(dir, POOL_MODULE)).map(
      ({ specifier }) => ({ specifier, production: true }),
    );
    const plan = planDependencies(
      await projectInfo(dir),
      used,
      { kind: 'registry' },
      { install: false },
    );
    const version = RELEASE_VERSIONS['@better-effect/sync'];
    expect(version).toBeDefined();
    expect(plan.changes).toStrictEqual([
      { name: '@better-effect/sync', field: 'dependencies', action: 'added', spec: version },
    ]);
  });

  it(
    '[POOL-04] the written file compiles strictly, and a pool without size or a body with no promise is refused',
    async () => {
      const { tsc } = await shared();
      expect(tsc.stdout + tsc.stderr).toBe('');
      expect(tsc.code).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-05] a returned item is lent again and no other item is opened',
    async () => {
      expect(await played('reused')).toStrictEqual({ lent: [1, 1, 1], opened: 1 });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-06] six borrowers of a pool of two get at most two items at once',
    async () => {
      expect(await played('limited')).toStrictEqual({
        first: [0, 1],
        lent: [
          [0, 1],
          [1, 2],
          [2, 1],
          [3, 2],
          [4, 1],
          [5, 2],
        ],
        most: 2,
        opened: 2,
        results: ['done 0', 'done 1', 'done 2', 'done 3', 'done 4', 'done 5'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-07] borrowers are served in the order of their requests',
    async () => {
      expect(await played('requestOrder')).toStrictEqual(['a', 'b', 'c', 'd', 'late']);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-08] the item that came back last is lent next',
    async () => {
      expect(await played('lastBack')).toStrictEqual({ lent: [3, 1, 2], opened: 3 });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-09] a body that rejects or throws gives its own error and frees its place',
    async () => {
      expect(await played('bodyFails')).toStrictEqual({
        rejected: true,
        thrown: true,
        next: { value: 1 },
        opened: 1,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-10] an open that rejects or throws with no abort gives its own error and frees its place',
    async () => {
      expect(await played('openFails')).toStrictEqual({
        rejected: true,
        thrown: true,
        third: { value: 'item' },
        calls: 3,
        ran: 1,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-11] a borrower that aborts while it waits ends at once, and the next one is served',
    async () => {
      expect(await played('abortWaiting')).toStrictEqual({
        sameReason: true,
        ran: ['a', 'c'],
        opened: 1,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-12] a borrower whose signal is aborted already opens nothing and runs no body',
    async () => {
      expect(await played('abortedBefore')).toStrictEqual({
        sameReason: true,
        openedByRefused: 0,
        ran: 0,
        next: { value: 1 },
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-13] an abort while open ignores it ends the borrower, and the item goes to the next one',
    async () => {
      expect(await played('abortOpenResolves')).toStrictEqual({
        sameReason: true,
        toldOpen: true,
        next: { value: 'late' },
        ran: ['b'],
        calls: 1,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-14] an abort inside the body does not change the result or the error of the body',
    async () => {
      expect(await played('abortInBody')).toStrictEqual({
        kept: { value: 'kept' },
        sameError: true,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-15] disposal refuses waiting and later borrowers, waits for lent items and closes the newest first',
    async () => {
      expect(await played('disposeLent')).toStrictEqual({
        early: {
          waiting: { rejected: 'AbortError' },
          later: { rejected: 'AbortError' },
          ended: 'pending',
        },
        closedWhileLent: [],
        closed: [2, 1],
        lent: [{ value: 1 }, { value: 2 }],
        samePromise: true,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-16] disposal aborts a running open, and its borrower and the waiting one get an AbortError',
    async () => {
      expect(await played('disposeOpening')).toStrictEqual({
        opening: { rejected: 'AbortError' },
        waiting: { rejected: 'AbortError' },
        calls: 1,
        ran: 0,
        closed: [],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-17] one failed close rejects the disposal, and each item is still closed once',
    async () => {
      expect(await played('closeFails')).toStrictEqual({ sameError: true, closed: [3, 2, 1] });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-18] a size that is no positive integer throws a RangeError that names it',
    async () => {
      const refused = 'RangeError: semaphore: capacity must be a positive integer, got ';
      expect(await played('sizes')).toStrictEqual({
        made: [
          `${refused}0`,
          `${refused}-1`,
          `${refused}1.5`,
          `${refused}NaN`,
          `${refused}Infinity`,
          'made',
        ],
        calls: 0,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-19] an item that is undefined is lent again and closed once',
    async () => {
      expect(await played('undefinedItem')).toStrictEqual({
        lent: ['undefined', 'undefined'],
        calls: 1,
        closed: ['undefined'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-20] each option is read once, and a later change has no effect',
    async () => {
      expect(await played('readOnce')).toStrictEqual({
        reads: ['close', 'open', 'size'],
        atOnce: 1,
        lent: ['original', 'original'],
        closed: ['original original'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-21] an open that rejects with its own error after an abort gives the reason of the caller',
    async () => {
      expect(await played('abortOpenRejects')).toStrictEqual({
        sameReason: true,
        ran: ['b'],
        next: { value: 'fresh' },
        calls: 2,
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-22] an open that rejects with its own error during disposal gives an AbortError',
    async () => {
      expect(await played('disposeOpenRejects')).toStrictEqual({
        name: 'AbortError',
        own: false,
        closed: [],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[POOL-23] an item that opens after disposal began is closed once, and its borrower gets an AbortError',
    async () => {
      expect(await played('disposeLateItem')).toStrictEqual({
        borrower: { rejected: 'AbortError' },
        ran: 0,
        closed: ['late'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );
});
