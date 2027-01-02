import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { causeOf, op, run } from '@better-effect/core';
import type { IdSource } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { gzipSize, measureBundles } from '../../src/bench/bundle.ts';
import type { BundleSize } from '../../src/bench/bundle.ts';
import { series } from '../../src/bench/stats.ts';
import type { Worktree } from '../../src/bench/types.ts';
import { measureWorkersBundle } from '../../src/bench/workers.ts';
import type { WorkersBundle, WorkersSizes } from '../../src/bench/workers.ts';
import { runHarness } from '../../src/harness.ts';
import type { HarnessMeasures } from '../../src/harness.ts';
import type { ExecResult, Ports } from '../../src/ports.ts';
import { bundleSizeLines } from '../../src/report-workers.ts';
import { fakeWorld } from '../support/fake-ports.ts';
import type { ExecCall, FakeWorld } from '../support/fake-ports.ts';
import { harnessResult } from '../support/harness-result.ts';
import { valueOfOp } from '../support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  readFileText,
  realPorts,
} from '../support/project.ts';

const SIDE: Worktree = { path: '/w', gitSha: 'aaa1111' };
const BEFORE: Worktree = { path: '/tmp/before', gitSha: 'bbb2222' };
const AFTER: Worktree = { path: '/work/app', gitSha: 'ccc3333' };
const UUID = '00000000-0000-4000-8000-000000000512';
const FOLDER_PREFIX = join(tmpdir(), 'be-workers-');
const FOLDER = `${FOLDER_PREFIX}${UUID}`;
const IDS: IdSource = {
  randomUUID: () => UUID,
  randomBytes: (length) => new Uint8Array(length),
};
const RAW_TEXT = 'const value = computeSomething(argumentNumberOne);\n'.repeat(40);
const MIN_TEXT = 'const a=b(c);'.repeat(40);
const CHAT_TEXT = "export const chat = '\u2713';\n";
const SOURCE_MAP = '{"version":3}';
const OK: ExecResult = { code: 0, stdout: '', stderr: '' };
const NO_WRANGLER: ExecResult = { code: 1, stdout: '', stderr: 'Command "wrangler" not found' };
const DRY_RUN_FAILED: ExecResult = { code: 23, stdout: '', stderr: 'Missing entry-point' };
const INSTALL_COMMAND = 'pnpm add -D wrangler';
const SKIPPED: WorkersBundle = { kind: 'skipped', note: `No wrangler: ${INSTALL_COMMAND}` };

type WorkersSize = WorkersSizes[string];

function sizeOf(rawText: string, minText: string): WorkersSize {
  const raw = new TextEncoder().encode(rawText);
  const min = new TextEncoder().encode(minText);
  return {
    raw: raw.length,
    rawGzip: gzipSize(raw),
    min: min.length,
    minGzip: gzipSize(min),
  };
}

const MEASURED: WorkersBundle = {
  kind: 'measured',
  sizes: { chat: sizeOf(CHAT_TEXT, CHAT_TEXT), index: sizeOf(RAW_TEXT, MIN_TEXT) },
};

type Outputs = Readonly<Record<string, string>>;

const defaultOutputs = ({ args }: ExecCall): Outputs => ({
  'index.js': args.includes('--minify') ? MIN_TEXT : RAW_TEXT,
  'index.js.map': SOURCE_MAP,
  'chat.mjs': CHAT_TEXT,
});

interface WorkerWorld {
  readonly world: FakeWorld;
  readonly ports: Ports;
  readonly removed: readonly string[];
}

interface WorkerChoices {
  readonly configs?: readonly string[];
  readonly answer?: (args: readonly string[]) => ExecResult;
  readonly outputs?: (call: ExecCall) => Outputs;
  readonly removeFails?: boolean;
}

function workerWorld({
  configs = ['/w/wrangler.jsonc'],
  answer = () => OK,
  outputs = defaultOutputs,
  removeFails = false,
}: WorkerChoices = {}): WorkerWorld {
  const removed: string[] = [];
  const writeOutput = (call: ExecCall): void => {
    const flag = call.args.indexOf('--outdir');
    const folder = flag === -1 ? undefined : call.args[flag + 1];
    if (folder === undefined) return;
    for (const [name, text] of Object.entries(outputs(call))) {
      world.files.set(join(folder, name), text);
    }
  };
  const world: FakeWorld = fakeWorld({
    files: Object.fromEntries(configs.map((path) => [path, '{}'])),
    exec: (call) => {
      writeOutput(call);
      return answer(call.args);
    },
  });
  const remove = async (path: string): Promise<void> => {
    removed.push(path);
    if (removeFails) return Promise.reject(new Error('busy'));
    for (const file of world.files.keys()) {
      if (file.startsWith(`${path}/`)) world.files.delete(file);
    }
    return world.ports.fs.remove(path);
  };
  return { world, ports: { ...world.ports, fs: { ...world.ports.fs, remove } }, removed };
}

const leftInFolder = (world: FakeWorld): readonly string[] =>
  [...world.files.keys()].filter((file) => file.startsWith(FOLDER_PREFIX));

const noteOf = (bundle: WorkersBundle | undefined): string =>
  bundle?.kind === 'skipped' ? bundle.note : '';

const workersSize = (min: number, minGzip: number): WorkersSize => ({
  raw: 300,
  rawGzip: 150,
  min,
  minGzip,
});

function workersOf(min: number, minGzip: number): WorkersBundle {
  return { kind: 'measured', sizes: { index: workersSize(min, minGzip) } };
}

function rslibSize(min = 20, minGzip = 10): BundleSize {
  return { raw: 40, rawGzip: 15, min, minGzip, minBrotli: 9 };
}

function harnessMeasures(): Partial<HarnessMeasures> {
  const { tests, typecheck } = harnessResult(0);
  return {
    readEntries: () => op('fake-read-entries')(async () => Promise.resolve({ index: 'src/a.ts' })),
    measureBundles: () =>
      op('fake-measure-bundles')(async () => Promise.resolve({ index: rslibSize() })),
    runTests: () => op('fake-run-tests')(async () => Promise.resolve(tests.before)),
    measureTypecheck: async () =>
      Promise.resolve({ ...typecheck.before, checkTime: series([100, 100, 100], 'ms') }),
    measureRuntime: (_side, entry) =>
      op('fake-measure-runtime')(async () => Promise.resolve({ entry: entry.name, proxy: true })),
  };
}

const listItems = (lines: readonly string[]): readonly string[] =>
  lines.filter((line) => line.startsWith('- '));

afterAll(cleanupProjects);

describe('bench Workers bundle', () => {
  it('[WKB-01] the dry run is measured raw and minified for each module, and its folder is removed', async () => {
    const { world, ports, removed } = workerWorld();

    expect(await valueOfOp(measureWorkersBundle(SIDE, ports, IDS))).toStrictEqual(MEASURED);
    const dryRun = ['exec', 'wrangler', 'deploy', '--dry-run', '--outdir'];
    expect(world.execCalls).toStrictEqual([
      { command: 'pnpm', args: ['exec', 'wrangler', '--version'], cwd: '/w' },
      { command: 'pnpm', args: [...dryRun, join(FOLDER, 'raw')], cwd: '/w' },
      { command: 'pnpm', args: [...dryRun, join(FOLDER, 'min'), '--minify'], cwd: '/w' },
    ]);
    expect(removed).toStrictEqual([FOLDER]);
    expect(leftInFolder(world)).toStrictEqual([]);
  });

  it('[WKB-02] a project without wrangler is skipped with a note that says how to install it', async () => {
    for (const configName of ['wrangler.json', 'wrangler.jsonc', 'wrangler.toml']) {
      const { world, ports } = workerWorld({
        configs: [`/w/${configName}`],
        answer: () => NO_WRANGLER,
      });
      const bundle = await valueOfOp(measureWorkersBundle(SIDE, ports, IDS));

      expect(bundle.kind, configName).toBe('skipped');
      expect(noteOf(bundle)).toContain(INSTALL_COMMAND);
      expect(world.execCalls.map((call) => call.args)).toStrictEqual([
        ['exec', 'wrangler', '--version'],
      ]);
    }
  });

  it('[WKB-03] a failed dry run, raw or minified, is skipped with its code and output, and its folder is removed', async () => {
    for (const failingFolder of ['raw', 'min']) {
      const { world, ports, removed } = workerWorld({
        answer: (args) => (args.includes(join(FOLDER, failingFolder)) ? DRY_RUN_FAILED : OK),
      });
      const bundle = await valueOfOp(measureWorkersBundle(SIDE, ports, IDS));

      expect(bundle.kind, failingFolder).toBe('skipped');
      const note = noteOf(bundle);
      expect(note).toContain('23');
      expect(note).toContain('Missing entry-point');
      expect(note).not.toContain(UUID);
      expect(removed).toStrictEqual([FOLDER]);
      expect(leftInFolder(world)).toStrictEqual([]);
    }
  });

  it('[WKB-04] a project without a wrangler config runs no command and is absent', async () => {
    const { world, ports } = workerWorld({ configs: ['/w/package.json'] });

    expect(await valueOfOp(measureWorkersBundle(SIDE, ports, IDS))).toStrictEqual({
      kind: 'absent',
    });
    expect(world.execCalls).toStrictEqual([]);
  });

  it('[WKB-05] the harness records both sides, and a larger Workers bundle misses no limit', async () => {
    const before = workersOf(100, 50);
    const after = workersOf(900, 450);
    const measures: Partial<HarnessMeasures> = {
      ...harnessMeasures(),
      measureWorkersBundle: (side) =>
        op('fake-measure-workers')(async () =>
          Promise.resolve(side.path === AFTER.path ? after : before),
        ),
    };
    const result = await valueOfOp(
      runHarness(BEFORE, AFTER, { runs: 1, measures }, fakeWorld().ports),
    );

    expect(result.workers).toStrictEqual({ before, after });
    expect(result.gateMisses).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[WKB-06] the section names the rslib and the Workers sizes, prints equal notes once, and is empty without a Workers result', () => {
    const base = {
      ...harnessResult(0),
      bundle: {
        before: { index: rslibSize(20, 10), admin: rslibSize(33, 17) },
        after: { index: rslibSize(18, 9), admin: rslibSize(36, 19) },
      },
    };
    const rslibLines = [
      '- rslib admin: min 33 -> 36, gzip 17 -> 19',
      '- rslib index: min 20 -> 18, gzip 10 -> 9',
    ];
    const before: WorkersBundle = {
      kind: 'measured',
      sizes: { index: workersSize(100, 50), chat: workersSize(30, 21) },
    };
    const after: WorkersBundle = {
      kind: 'measured',
      sizes: { index: workersSize(90, 45), chat: workersSize(70, 35) },
    };
    const sizeLines = (lines: readonly string[]): readonly string[] =>
      listItems(lines).filter((line) => /^- (?:rslib|Workers) \w+: min /u.test(line));
    const noteLines = (lines: readonly string[]): readonly string[] =>
      lines.filter((line) => line.includes(INSTALL_COMMAND));

    const measured = bundleSizeLines({ ...base, workers: { before, after } });
    expect(measured[0]).toBe('## Bundle size');
    expect(listItems(measured)).toStrictEqual([
      ...rslibLines,
      '- Workers chat: min 30 -> 70, gzip 21 -> 35',
      '- Workers index: min 100 -> 90, gzip 50 -> 45',
    ]);

    const skipped = bundleSizeLines({ ...base, workers: { before: SKIPPED, after: SKIPPED } });
    expect(sizeLines(skipped)).toStrictEqual(rslibLines);
    expect(noteLines(skipped)).toHaveLength(1);

    const onlyBefore = bundleSizeLines({ ...base, workers: { before, after: SKIPPED } });
    expect(sizeLines(onlyBefore)).toStrictEqual([
      ...rslibLines,
      '- Workers chat: min 30 -> not measured, gzip 21 -> not measured',
      '- Workers index: min 100 -> not measured, gzip 50 -> not measured',
    ]);
    expect(noteLines(onlyBefore)).toHaveLength(1);

    const onlyAfter = bundleSizeLines({ ...base, workers: { before: SKIPPED, after } });
    expect(sizeLines(onlyAfter)).toStrictEqual([
      ...rslibLines,
      '- Workers chat: min not measured -> 70, gzip not measured -> 35',
      '- Workers index: min not measured -> 90, gzip not measured -> 45',
    ]);
    expect(noteLines(onlyAfter)).toHaveLength(1);

    expect(bundleSizeLines(base)).toStrictEqual([]);
    expect(bundleSizeLines(undefined)).toStrictEqual([]);
  });

  it(
    '[WKB-07] the rslib build accepts a Worker that imports a cloudflare: module',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({ name: 'worker', type: 'module' }),
        'src/index.ts':
          "import { DurableObject } from 'cloudflare:workers';\n\nexport class Room extends DurableObject {}\n",
      });
      const result = await run(
        measureBundles({ path: dir, gitSha: 'x' }, { index: 'src/index.ts' }, realPorts),
      );

      expect(result.kind === 'ok' ? 'built' : String(causeOf(result))).toBe('built');
      expect(await readFileText(dir, 'dist/index.js')).toContain('cloudflare:workers');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[WKB-08] [regression] the harness result of a project that is no Worker has no workers key', async () => {
    const world = fakeWorld();
    const result = await valueOfOp(
      runHarness(BEFORE, AFTER, { runs: 1, measures: harnessMeasures() }, world.ports),
    );

    expect(Object.keys(result)).not.toContain('workers');
    expect(world.execCalls).toStrictEqual([]);
  });

  it('[WKB-10] the harness measures the Workers bundle of each worktree by default', async () => {
    const grown = { raw: `${RAW_TEXT}${RAW_TEXT}run();\n`, min: `${MIN_TEXT}run();` };
    const { world, ports, removed } = workerWorld({
      configs: [join(BEFORE.path, 'wrangler.jsonc'), join(AFTER.path, 'wrangler.jsonc')],
      outputs: ({ args, cwd }) => {
        const texts = cwd === AFTER.path ? grown : { raw: RAW_TEXT, min: MIN_TEXT };
        return { 'index.js': args.includes('--minify') ? texts.min : texts.raw };
      },
    });
    const result = await valueOfOp(
      runHarness(BEFORE, AFTER, { runs: 1, measures: harnessMeasures() }, ports),
    );

    expect(result.workers).toStrictEqual({
      before: { kind: 'measured', sizes: { index: sizeOf(RAW_TEXT, MIN_TEXT) } },
      after: { kind: 'measured', sizes: { index: sizeOf(grown.raw, grown.min) } },
    });
    expect(result.gateMisses).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
    expect(removed).toHaveLength(2);
    expect(leftInFolder(world)).toStrictEqual([]);
  });

  it('[WKB-11] the harness keeps the skip of both worktrees when wrangler is not installed', async () => {
    const { world, ports } = workerWorld({
      configs: [join(BEFORE.path, 'wrangler.jsonc'), join(AFTER.path, 'wrangler.jsonc')],
      answer: () => NO_WRANGLER,
    });
    const { workers, gateMisses, exitCode } = await valueOfOp(
      runHarness(BEFORE, AFTER, { runs: 1, measures: harnessMeasures() }, ports),
    );

    expect([workers?.before.kind, workers?.after.kind]).toStrictEqual(['skipped', 'skipped']);
    expect(noteOf(workers?.before)).toContain(INSTALL_COMMAND);
    expect(noteOf(workers?.after)).toContain(INSTALL_COMMAND);
    const versionArgs = ['exec', 'wrangler', '--version'];
    expect(world.execCalls).toStrictEqual([
      { command: 'pnpm', args: versionArgs, cwd: BEFORE.path },
      { command: 'pnpm', args: versionArgs, cwd: AFTER.path },
    ]);
    expect(gateMisses).toStrictEqual([]);
    expect(exitCode).toBe(0);
  });

  it('[WKB-13] a dry run that leaves only a source map is skipped, and its folder is removed', async () => {
    const { world, ports, removed } = workerWorld({
      outputs: () => ({ 'index.js.map': SOURCE_MAP }),
    });
    const bundle = await valueOfOp(measureWorkersBundle(SIDE, ports, IDS));

    expect(bundle.kind).toBe('skipped');
    expect(noteOf(bundle)).not.toBe('');
    expect(noteOf(bundle)).not.toContain(UUID);
    expect(removed).toStrictEqual([FOLDER]);
    expect(leftInFolder(world)).toStrictEqual([]);
  });

  it('[WKB-14] a folder that cannot be removed changes neither the sizes nor the skip note', async () => {
    const sized = workerWorld({ removeFails: true });
    expect(await valueOfOp(measureWorkersBundle(SIDE, sized.ports, IDS))).toStrictEqual(MEASURED);
    expect(sized.removed).toStrictEqual([FOLDER]);

    const answer = (args: readonly string[]): ExecResult =>
      args.includes('--dry-run') ? DRY_RUN_FAILED : OK;
    const removable = workerWorld({ answer });
    const stuck = workerWorld({ answer, removeFails: true });
    const expected = await valueOfOp(measureWorkersBundle(SIDE, removable.ports, IDS));
    expect(noteOf(expected)).toContain('Missing entry-point');
    expect(await valueOfOp(measureWorkersBundle(SIDE, stuck.ports, IDS))).toStrictEqual(expected);
    expect(stuck.removed).toStrictEqual([FOLDER]);
  });
});
