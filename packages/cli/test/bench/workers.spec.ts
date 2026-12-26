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
import type { WorkersBundle } from '../../src/bench/workers.ts';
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
const FOLDER = join(tmpdir(), `be-workers-${UUID}`);
const IDS: IdSource = {
  randomUUID: () => UUID,
  randomBytes: (length) => new Uint8Array(length),
};
const RAW_TEXT = 'const value = computeSomething(argumentNumberOne);\n'.repeat(40);
const MIN_TEXT = 'const a=b(c);'.repeat(40);
const CHAT_TEXT = 'export const chat = 1;\n';
const OK: ExecResult = { code: 0, stdout: '', stderr: '' };
const INSTALL_COMMAND = 'pnpm add -D wrangler';
const SKIPPED: WorkersBundle = { kind: 'skipped', note: `No wrangler: ${INSTALL_COMMAND}` };

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

interface WorkerWorld {
  readonly world: FakeWorld;
  readonly ports: Ports;
  readonly removed: readonly string[];
}

function workerWorld(
  configName: string,
  answer: (args: readonly string[]) => ExecResult = () => OK,
): WorkerWorld {
  const removed: string[] = [];
  const writeOutput = ({ args }: ExecCall): void => {
    const flag = args.indexOf('--outdir');
    const folder = flag === -1 ? undefined : args[flag + 1];
    if (folder === undefined) return;
    world.files.set(join(folder, 'index.js'), args.includes('--minify') ? MIN_TEXT : RAW_TEXT);
    world.files.set(join(folder, 'index.js.map'), '{"version":3}');
    world.files.set(join(folder, 'chat.mjs'), CHAT_TEXT);
  };
  const world: FakeWorld = fakeWorld({
    files: { [`/w/${configName}`]: '{}' },
    exec: (call) => {
      writeOutput(call);
      return answer(call.args);
    },
  });
  const remove = async (path: string): Promise<void> => {
    removed.push(path);
    for (const file of [...world.files.keys()]) {
      if (file.startsWith(`${path}/`)) world.files.delete(file);
    }
    return world.ports.fs.remove(path);
  };
  return { world, ports: { ...world.ports, fs: { ...world.ports.fs, remove } }, removed };
}

const leftInFolder = (world: FakeWorld): readonly string[] =>
  [...world.files.keys()].filter((file) => file.startsWith(FOLDER));

function workersOf(min: number, minGzip: number): WorkersBundle {
  return { kind: 'measured', sizes: { index: { raw: 300, rawGzip: 150, min, minGzip } } };
}

function rslibSize(): BundleSize {
  return { raw: 40, rawGzip: 15, min: 20, minGzip: 10, minBrotli: 9 };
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
    const { world, ports, removed } = workerWorld('wrangler.jsonc');
    const bundle = await valueOfOp(measureWorkersBundle(SIDE, ports, IDS));

    const chat = bytes(CHAT_TEXT);
    const raw = bytes(RAW_TEXT);
    const min = bytes(MIN_TEXT);
    expect(bundle).toStrictEqual({
      kind: 'measured',
      sizes: {
        chat: {
          raw: chat.length,
          rawGzip: gzipSize(chat),
          min: chat.length,
          minGzip: gzipSize(chat),
        },
        index: {
          raw: raw.length,
          rawGzip: gzipSize(raw),
          min: min.length,
          minGzip: gzipSize(min),
        },
      },
    });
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
      const { world, ports } = workerWorld(configName, () => ({
        code: 1,
        stdout: '',
        stderr: 'Command "wrangler" not found',
      }));
      const bundle = await valueOfOp(measureWorkersBundle(SIDE, ports, IDS));

      expect(bundle.kind, configName).toBe('skipped');
      expect(bundle.kind === 'skipped' ? bundle.note : '').toContain(INSTALL_COMMAND);
      expect(world.execCalls.map((call) => call.args)).toStrictEqual([
        ['exec', 'wrangler', '--version'],
      ]);
    }
  });

  it('[WKB-03] a failed dry run, raw or minified, is skipped with its code and output, and its folder is removed', async () => {
    for (const failingFolder of ['raw', 'min']) {
      const { world, ports, removed } = workerWorld('wrangler.jsonc', (args) =>
        args.includes(join(FOLDER, failingFolder))
          ? { code: 23, stdout: '', stderr: 'Missing entry-point' }
          : OK,
      );
      const bundle = await valueOfOp(measureWorkersBundle(SIDE, ports, IDS));

      expect(bundle.kind, failingFolder).toBe('skipped');
      const note = bundle.kind === 'skipped' ? bundle.note : '';
      expect(note).toContain('23');
      expect(note).toContain('Missing entry-point');
      expect(note).not.toContain(UUID);
      expect(removed).toStrictEqual([FOLDER]);
      expect(leftInFolder(world)).toStrictEqual([]);
    }
  });

  it('[WKB-04] a project without a wrangler config runs no command and is absent', async () => {
    const { world, ports } = workerWorld('package.json');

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
      bundle: { before: { index: rslibSize() }, after: { index: rslibSize() } },
    };
    const rslibLine = '- rslib index: min 20 -> 20, gzip 10 -> 10';
    const measured = bundleSizeLines({
      ...base,
      workers: { before: workersOf(100, 50), after: workersOf(90, 45) },
    });
    expect(measured[0]).toBe('## Bundle size');
    expect(listItems(measured)).toStrictEqual([
      rslibLine,
      '- Workers index: min 100 -> 90, gzip 50 -> 45',
    ]);

    const skipped = bundleSizeLines({ ...base, workers: { before: SKIPPED, after: SKIPPED } });
    expect(skipped).toContain(rslibLine);
    expect(skipped.filter((line) => line.includes(INSTALL_COMMAND))).toHaveLength(1);

    const half = bundleSizeLines({
      ...base,
      workers: { before: workersOf(100, 50), after: SKIPPED },
    });
    expect(half.find((line) => line.startsWith('- Workers index:'))).toContain('not measured');
    expect(half.filter((line) => line.includes(INSTALL_COMMAND))).toHaveLength(1);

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
});
