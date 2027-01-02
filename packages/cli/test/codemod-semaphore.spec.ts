import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  writeTree,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const FILE = 'src/doors.ts';
const PACKAGES = ['core', 'kernel', 'sync'];

const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

const CORE = "import { ok, op } from '@better-effect/core';";
const SEM = "import { Semaphore } from 'effect';";
const BOTH = "import { Effect, Semaphore } from 'effect';";
const SYNC = "import { semaphore } from '@better-effect/sync';";
const JOB = "const job = op('job')(async () => 42);";
const MADE = 'const sem = Semaphore.makeUnsafe(2);';

const MANUAL = 'migrate-concurrency/manualSemaphore';
const WAITING = 'migrate-concurrency/pendingInner';
const REPLACEMENT = 'migrate-imports/fallbackMemberWithReplacement';
const RUN_WAITING = 'migrate-run/pendingInner';

interface Names {
  readonly work?: string;
  readonly guarded?: string;
  readonly permit?: string;
  readonly use?: string;
}

const block = (
  options: string,
  { work = 'job', guarded = 'guarded', permit = 'permit', use = 'use' }: Names = {},
): string =>
  `(async () => { const ${guarded} = ${work}; using ${permit} = await sem.acquire({ ${options} }); return await ${use}(${guarded}); })()`;

const held = (options: string, names: Names = {}): string => `await ${block(options, names)}`;

const gen = (body: string): string => `export const task = Effect.gen(function* () { ${body} });`;

const doorGen = (body: string): string =>
  `export const guarded = (door: Semaphore.Semaphore) => Effect.gen(function* () { ${body} });`;

const probe = (...rows: string[]): string => lines(BOTH, CORE, JOB, ...rows);

interface Setup {
  readonly links?: readonly string[];
  readonly style?: 'kit' | 'packages';
}

async function migrate(source: string, setup: Setup = {}) {
  const dir = await makeProject({
    [FILE]: source,
    'src/door.ts': 'export declare const door: never;\n',
    'src/own.ts': 'export declare const Semaphore: { makeUnsafe: (size: number) => number };\n',
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, setup.links ?? PACKAGES);
  const plugin = await loadRealPlugin();
  const options = {
    cwd: dir,
    files: [FILE],
    plugin,
    ...(setup.style === undefined
      ? {}
      : { ruleOptions: { 'migrate-imports': { importStyle: setup.style } } }),
  };
  const first = await valueOfOp(runCodemod(options, realPorts));
  expect(first.errors).toStrictEqual([]);
  return {
    dir,
    options,
    text: await readFileText(dir, FILE),
    residual: first.residual.map((site) => `${site.rule}/${site.messageID}`).toSorted(),
  };
}

async function compiled(dir: string): Promise<string> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '--exactOptionalPropertyTypes', '-p', 'tsconfig.json'],
    dir,
  );
  return checked.stdout + checked.stderr;
}

const rowsWith = (text: string, pattern: RegExp): readonly string[] =>
  text
    .split('\n')
    .map((row) => row.trim())
    .filter((row) => pattern.test(row));

async function expectSecondPass(
  dir: string,
  options: Parameters<typeof runCodemod>[0],
  text: string,
): Promise<void> {
  const again = await valueOfOp(runCodemod(options, realPorts));
  expect(again.changedFiles).toStrictEqual([]);
  expect(await readFileText(dir, FILE)).toBe(text);
}

async function expectConverted(source: string, pattern: RegExp, setup: Setup = {}) {
  const { dir, options, text, residual } = await migrate(source, setup);
  expect(residual).toStrictEqual([]);
  expect(rowsWith(text, /from 'effect/)).toStrictEqual([]);
  expect(await compiled(dir)).toBe('');
  await expectSecondPass(dir, options, text);
  return { dir, rows: rowsWith(text, pattern) };
}

const CHECK = lines(
  "import { op, run } from '@better-effect/core';",
  "import { guarded } from './doors.ts';",
  'let starts = 0;',
  'const release = Promise.withResolvers<void>();',
  "const slow = op('slow')(async () => { starts += 1; await release.promise; return 1; });",
  "const quick = op('quick')(async () => { starts += 1; return 2; });",
  "const broken = op('broken')(async () => { starts += 1; throw new Error('broken'); });",
  'const first = run(guarded(slow));',
  'const stop = new AbortController();',
  'const waiting = run(guarded(quick), {}, { signal: stop.signal });',
  'await new Promise((resolve) => setTimeout(resolve, 20));',
  'const before = starts;',
  'stop.abort();',
  'const aborted = await waiting;',
  'release.resolve();',
  'const passed = await first;',
  'const failed = await run(guarded(broken));',
  'const after = await run(guarded(quick));',
  "console.log([before, aborted.kind, passed.kind, failed.kind, after.kind, starts].join(','));",
);

const KEPT: readonly (readonly [string, string, readonly string[]])[] = [
  ['[CSEM-04] a handle that is passed on', lines(CORE, SEM, JOB, MADE, 'start(sem);'), [MANUAL]],
  [
    '[CSEM-05] [regression] a Semaphore of another module and a shadowed name',
    lines(
      "import { Semaphore } from './own.ts';",
      'export const size = Semaphore.makeUnsafe(2);',
      'export const own = (semaphore: () => number) => semaphore();',
    ),
    [],
  ],
  [
    '[CSEM-08] a module guard on an imported handle',
    lines(
      CORE,
      SEM,
      JOB,
      "import { door } from './door.ts';",
      "export const work = op('work')(async ({ use }) => await use(Semaphore.withPermit(door, job)));",
    ),
    [MANUAL],
  ],
  [
    '[CSEM-10] mixed weights keep the generator',
    probe(MADE, gen('yield* sem.withPermit(job); yield* sem.withPermits(2)(job);')),
    [MANUAL],
  ],
  [
    '[CSEM-11] a manual release keeps the generator',
    probe(MADE, gen('yield* sem.withPermit(job); yield* Semaphore.release(sem, 1);')),
    [MANUAL],
  ],
  [
    '[CSEM-12] a typed const has a report at the type and at the maker',
    lines(
      CORE,
      SEM,
      'export const size = 2;',
      'const sem: Semaphore.Semaphore = Semaphore.makeUnsafe(2);',
    ),
    [MANUAL, REPLACEMENT],
  ],
  [
    '[CSEM-13] a local named signal in a generator',
    probe(MADE, gen('const signal = 1; yield* sem.withPermit(job); return signal;')),
    [MANUAL],
  ],
  [
    '[CSEM-14] a signal in a nested block of a generator',
    probe(MADE, gen('{ const signal = 1; yield* sem.withPermit(job); console.log(signal); }')),
    [MANUAL],
  ],
  [
    '[CSEM-15] a module guard on a parameter in a generator',
    probe(doorGen('return yield* Semaphore.withPermit(door, job);')),
    [MANUAL, REPLACEMENT],
  ],
  [
    '[CSEM-16] a weighted module guard on a parameter in a generator',
    probe(doorGen('return yield* Semaphore.withPermits(door, 2, job);')),
    [MANUAL, REPLACEMENT],
  ],
  [
    '[CSEM-17] a maker inside a run call',
    probe('const sem = Effect.runSync(Semaphore.make(1));', gen('yield* sem.withPermit(job);')),
    [MANUAL, RUN_WAITING],
  ],
  [
    '[CSEM-18] a maker that is assigned later',
    probe(
      'let sem: Semaphore.Semaphore; sem = Semaphore.makeUnsafe(1);',
      gen('yield* sem.withPermit(job);'),
    ),
    [MANUAL, REPLACEMENT],
  ],
  [
    '[CSEM-19] a maker stored in an object',
    probe(
      'const locks = { db: Semaphore.makeUnsafe(1) };',
      gen('yield* locks.db.withPermit(job);'),
    ),
    [MANUAL],
  ],
  [
    '[CSEM-20] a guard through a second name',
    probe(MADE, 'const copy = sem;', gen('yield* copy.withPermit(job);')),
    [MANUAL],
  ],
  [
    '[CSEM-21] work that is assigned again in a generator',
    probe(MADE, 'let next = job;', gen('yield* sem.withPermit(next); next = job;')),
    [MANUAL],
  ],
  [
    '[CSEM-22] an independent handle waits in a refused generator',
    probe(
      MADE,
      'const other = Semaphore.makeUnsafe(1);',
      gen('yield* Semaphore.take(sem, 1); yield* other.withPermit(job);'),
    ),
    [MANUAL, WAITING],
  ],
  [
    '[CSEM-23] a constructor imported as signal',
    probe(
      "import { semaphore as signal } from '@better-effect/sync';",
      MADE,
      gen('yield* sem.withPermit(job);'),
    ),
    [MANUAL],
  ],
];

describe('codemod over semaphores', () => {
  it(
    '[CSEM-01] two guarded jobs in a generator each hold a permit',
    async () => {
      const source = probe(
        MADE,
        'export const program = Effect.gen(function* () {',
        '  yield* sem.withPermits(2)(job);',
        '  yield* sem.withPermits(2)(job);',
        '});',
      );
      const { rows } = await expectConverted(source, /semaphore|\bsem\b/);
      expect(rows).toStrictEqual([
        SYNC,
        'const sem = semaphore(2);',
        `${held('permits: 2, signal')};`,
        `${held('permits: 2, signal')};`,
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-02] a module guard in an op uses the renamed signal of the context',
    async () => {
      const source = lines(
        CORE,
        SEM,
        JOB,
        'const sem = Semaphore.makeUnsafe(1);',
        "export const work = op('work')(async ({ use, signal: stop }) => {",
        '  const value = await use(Semaphore.withPermit(sem, job));',
        '  return stop.aborted ? 0 : value;',
        '});',
      );
      const { rows } = await expectConverted(source, /semaphore|\bsem\b/);
      expect(rows).toStrictEqual([
        SYNC,
        'const sem = semaphore(1);',
        `const value = ${held('signal: stop')};`,
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-03] taken names get free ones and the result compiles',
    async () => {
      const source = lines(
        CORE,
        SEM,
        JOB,
        'export const semaphore = 1; export const guarded = 2; export const permit = 3;',
        MADE,
        "export const work = op('work')(async ({ use }) => await use(sem.withPermit(job)));",
      );
      const { rows } = await expectConverted(source, /semaphoreOp|\bsem\b/);
      expect(rows).toStrictEqual([
        "import { semaphore as semaphoreOp } from '@better-effect/sync';",
        'const sem = semaphoreOp(2);',
        `export const work = op('work')(async ({ use, signal }) => ${held('signal', { guarded: 'guardedOp', permit: 'permitOp' })});`,
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-06] a kit file imports from the kit and a later pass changes nothing',
    async () => {
      const source = lines(
        "import { ok, op } from '@better-effect/kit/core';",
        SEM,
        JOB,
        MADE,
        "export const work = op('work')(async ({ use }) => await use(sem.withPermit(job)));",
      );
      const { rows } = await expectConverted(source, /^import .*semaphore|const sem /, {
        links: ['kit'],
        style: 'kit',
      });
      expect(rows).toStrictEqual([
        "import { semaphore } from '@better-effect/kit/sync';",
        'const sem = semaphore(2);',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-07] one binding converts beside a refused one and stays so',
    async () => {
      const source = lines(
        CORE,
        SEM,
        JOB,
        MADE,
        'const other = Semaphore.makeUnsafe(1);',
        'start(other);',
        "export const work = op('work')(async ({ use }) => await use(sem.withPermit(job)));",
      );
      const { dir, options, text, residual } = await migrate(source);
      expect(residual).toStrictEqual([MANUAL]);
      expect(rowsWith(text, /const (sem|other) |start\(/)).toStrictEqual([
        'const sem = semaphore(2);',
        'const other = Semaphore.makeUnsafe(1);',
        'start(other);',
      ]);
      await expectSecondPass(dir, options, text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each(KEPT)(
    '%s stays as it is',
    async (_name, source, reports) => {
      const { text, residual } = await migrate(source);
      expect(residual).toStrictEqual(reports);
      expect(text).toBe(source);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-09] the converted op keeps the bound on success, failure and cancellation',
    async () => {
      const source = lines(
        CORE,
        SEM,
        JOB,
        'const sem = Semaphore.makeUnsafe(1);',
        "export const guarded = (work: typeof job) => op('guarded')(async ({ use }) => await use(sem.withPermit(work)));",
      );
      const { dir, residual } = await migrate(source);
      expect(residual).toStrictEqual([]);
      await writeTree(dir, { 'src/check.ts': CHECK });
      const ran = await realPorts.exec.run(
        process.execPath,
        ['--conditions=@better-effect/source', 'src/check.ts'],
        dir,
      );
      expect(ran.stdout).toBe('1,aborted,ok,defect,ok,3\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-24] a narrowed parameter that is never written compiles',
    async () => {
      const source = lines(
        CORE,
        SEM,
        JOB,
        'const sem = Semaphore.makeUnsafe(1);',
        "export const build = (work: typeof job | undefined) => op('task')(async ({ use }) => {",
        '  if (work === undefined) return 0;',
        '  return await use(sem.withPermit(work));',
        '});',
      );
      const { rows } = await expectConverted(source, /const sem |acquire/);
      expect(rows).toStrictEqual([
        'const sem = semaphore(1);',
        'return await (async () => { const guarded = work; using permit = await sem.acquire({ signal }); return await use(guarded); })();',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-25] a generator with its own use calls the renamed use of the op',
    async () => {
      const source = probe(
        MADE,
        'export const program = Effect.gen(function* () {',
        '  const use = 1;',
        '  const value = yield* sem.withPermit(job);',
        '  return value + use;',
        '});',
      );
      const { rows } = await expectConverted(source, /acquire/);
      expect(rows).toStrictEqual([`const value = ${held('signal', { use: 'ctxUse' })};`]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-26] a comment after return await keeps the result of the job',
    async () => {
      const source = probe(
        MADE,
        "export const work = op('work')(async ({ use }) => {",
        '  return await // why',
        '  use(sem.withPermit(job));',
        '});',
      );
      const { dir, rows } = await expectConverted(source, /why|acquire/);
      expect(rows).toStrictEqual(['return await // why', `${block('signal')};`]);
      await writeTree(dir, {
        'src/check.ts': lines(
          "import { run } from '@better-effect/core';",
          "import { work } from './doors.ts';",
          'const result = await run(work);',
          "console.log(result.kind, result.kind === 'ok' ? result.value : result);",
        ),
      });
      const ran = await realPorts.exec.run(
        process.execPath,
        ['--conditions=@better-effect/source', 'src/check.ts'],
        dir,
      );
      expect(ran.stdout).toBe('ok 42\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-27] a guarded result of a generator is an argument of a call',
    async () => {
      const source = probe(
        MADE,
        'export const program = Effect.gen(function* () {',
        '  return JSON.stringify(yield* sem.withPermit(job));',
        '});',
      );
      const { rows } = await expectConverted(source, /acquire/);
      expect(rows).toStrictEqual([`return JSON.stringify(${held('signal')});`]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CSEM-28] a guarded result of a generator is read as an object',
    async () => {
      const source = probe(
        "const row = op('row')(async () => ({ id: 42 }));",
        MADE,
        'export const program = Effect.gen(function* () {',
        '  return (yield* sem.withPermit(row)).id;',
        '});',
      );
      const { rows } = await expectConverted(source, /acquire/);
      expect(rows).toStrictEqual([`return (${held('signal', { work: 'row' })}).id;`]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
