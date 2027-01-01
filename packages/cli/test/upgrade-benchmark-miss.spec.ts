import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { GateMiss } from '../src/harness.ts';
import { BenchError } from '../src/bench/types.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { harnessResult } from './support/harness-result.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formatterWorld,
  inSrc,
  record,
} from './support/upgrade-format.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const BUNDLE_MISS: GateMiss = {
  gate: 'bundle',
  entry: 'lambda',
  measure: 'min',
  before: 1034,
  after: 1038,
  limit: 1034,
};
const GZIP_MISS: GateMiss = {
  ...BUNDLE_MISS,
  measure: 'minGzip',
  before: 624,
  after: 630,
  limit: 624,
};
const TYPECHECK_MISS: GateMiss = { gate: 'typecheck', before: 100, after: 140, limit: 130 };
const SUMMARY_TITLE = '## Summary';
const BENCHMARK_TITLE = '## Benchmark';

function stagesWith(
  harness: UpgradeStages['harness'],
  override: Partial<UpgradeStages> = {},
): Partial<UpgradeStages> {
  const base = fakeStages(
    [],
    { findings: 0 },
    {
      codemodChanged: ['src/index.ts'],
      generated: [],
      install: INSTALLED,
    },
  );
  return { ...base, harness, ...override };
}

function stagesWithRealHarness(): Partial<UpgradeStages> {
  return fakeStages([], { findings: 0 }, { codemodChanged: [], generated: [], install: INSTALLED });
}

async function runWith(
  misses: readonly GateMiss[],
  override: Partial<UpgradeStages> = {},
): Promise<{ code: number; world: FakeWorld }> {
  const world = formatterWorld([], []);
  const stages = stagesWith(async () => Promise.resolve(harnessResult(0, misses)), override);
  const code = await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, world.ports));
  return { code, world };
}

function textOf(world: FakeWorld, file: string): string {
  return world.files.get(inSrc(`be-migration/${file}`)) ?? unreachable(`${file} was not written`);
}

const ENTRY_MISS =
  'no entry found to bundle (tried the rslib config, package.json exports/module/main, src/index.ts, src/app.ts, src/main.ts, src/lambda.ts, src/handler.ts, src/server.ts, index.ts)';

function entryErrorOf(value: unknown): unknown {
  return typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'harness') === 'object'
    ? Reflect.get(Reflect.get(value, 'harness'), 'entryError')
    : undefined;
}

function harnessNotesOf(world: FakeWorld): readonly string[] {
  return record(world).notes.filter((note) => note.startsWith('harness: '));
}

function missesOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, 'gateMisses') : undefined;
}

describe('upgrade with a benchmark that misses a regression limit', () => {
  it('[AC6] one miss keeps exit code 0, is written to harness.json and report.json and named in report.md', async () => {
    const { code, world } = await runWith([BUNDLE_MISS]);
    const report: unknown = JSON.parse(textOf(world, 'report.json'));
    const markdown = textOf(world, 'report.md');

    expect(code).toBe(0);
    expect(missesOf(JSON.parse(textOf(world, 'harness.json')))).toStrictEqual([BUNDLE_MISS]);
    expect(
      missesOf(
        typeof report === 'object' && report !== null ? Reflect.get(report, 'harness') : undefined,
      ),
    ).toStrictEqual([BUNDLE_MISS]);
    expect(markdown).toContain(
      `${BENCHMARK_TITLE}\n\n1 regression limit missed. The exit code does not change.\n\n- bundle lambda min: before 1034, after 1038, limit 1034\n`,
    );
    expect(markdown.indexOf(SUMMARY_TITLE)).toBeGreaterThanOrEqual(0);
    expect(markdown.indexOf(BENCHMARK_TITLE)).toBeGreaterThan(markdown.indexOf(SUMMARY_TITLE));
  });

  it('[AC6] two misses are counted and listed in order, and a miss without an entry or a measure leaves those words out', async () => {
    const { code, world } = await runWith([BUNDLE_MISS, GZIP_MISS, TYPECHECK_MISS]);

    expect(code).toBe(0);
    expect(textOf(world, 'report.md')).toContain(
      `${BENCHMARK_TITLE}\n\n3 regression limits missed. The exit code does not change.\n\n- bundle lambda min: before 1034, after 1038, limit 1034\n- bundle lambda minGzip: before 624, after 630, limit 624\n- typecheck: before 100, after 140, limit 130\n`,
    );
  });

  it('[AC6] a run with no miss has no Benchmark section and still writes harness.json', async () => {
    const { code, world } = await runWith([]);

    expect(code).toBe(0);
    expect(textOf(world, 'report.md')).not.toContain(BENCHMARK_TITLE);
    expect(missesOf(JSON.parse(textOf(world, 'harness.json')))).toStrictEqual([]);
  });

  it('[AC6] a stage that fails after the harness still leaves harness.json', async () => {
    const failing = async (): Promise<never> => {
      await Promise.resolve();
      return unreachable('the report cannot be written');
    };
    const { code, world } = await runWith([BUNDLE_MISS], { writeReport: failing });

    expect(code).not.toBe(0);
    expect(missesOf(JSON.parse(textOf(world, 'harness.json')))).toStrictEqual([BUNDLE_MISS]);
  });

  it('[UPBE-11] upgrade hands the exports source to the generated benchmark config and its build', async () => {
    const world = formatterWorld([], []);
    world.files.set(
      inSrc('package.json'),
      JSON.stringify({
        name: 'app',
        dependencies: { effect: '3.0.0' },
        exports: './dist/widget.js',
      }),
    );
    world.files.set(inSrc('src/widget.ts'), 'export const widget = 1;\n');
    const configs: string[] = [];
    const { fs } = world.ports;
    const ports: Ports = {
      ...world.ports,
      fs: {
        ...fs,
        writeText: async (path, content) => {
          if (path.endsWith('/rslib.be-bench.config.ts')) {
            configs.push(content.split('\n')[0] ?? '');
          }
          await fs.writeText(path, content);
        },
      },
    };
    await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages: stagesWithRealHarness() }, ports));

    expect(configs).toStrictEqual(['const entry = {"widget":"src/widget.ts"};']);
    expect(
      world.execCalls
        .filter((call) => call.args.includes('build'))
        .map(({ command, args }) => [command, ...args.slice(-3)]),
    ).toStrictEqual([['node', 'build', '-c', 'rslib.be-bench.config.ts']]);
  });

  it('[UPBE-12] an exhausted entry search writes its exact message to both migration reports and exits 2', async () => {
    const world = formatterWorld([], []);
    world.files.delete(inSrc('src/index.ts'));
    const stages = stagesWithRealHarness();
    const code = await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, world.ports));
    const report: unknown = JSON.parse(textOf(world, 'report.json'));

    expect(code).toBe(2);
    expect(entryErrorOf(report)).toBe(ENTRY_MISS);
    expect(textOf(world, 'report.md')).toContain(`${BENCHMARK_TITLE}\n\n${ENTRY_MISS}\n`);
    expect(harnessNotesOf(world)).toStrictEqual([`harness: ${ENTRY_MISS}`]);
    expect(world.files.has(inSrc('be-migration/harness.json'))).toBe(false);
    expect(world.execCalls.some((call) => call.args.includes('build'))).toBe(false);
  });

  it('[UPBE-13] [regression] a build failure keeps its exit code without an entry diagnostic', async () => {
    const world = formatterWorld([], []);
    const stages = stagesWith(async () => {
      const failure: Error = new BenchError('build/failed', 7, 'bundle failed');
      return Promise.reject(failure);
    });
    const code = await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, world.ports));
    const report: unknown = JSON.parse(textOf(world, 'report.json'));

    expect(code).toBe(7);
    expect(entryErrorOf(report)).toBeUndefined();
    expect(textOf(world, 'report.md').includes(BENCHMARK_TITLE)).toBe(false);
    expect(harnessNotesOf(world)).toStrictEqual(['harness: bundle failed']);
    expect(world.files.has(inSrc('be-migration/harness.json'))).toBe(false);
  });

  it('[UPBE-19] the report forwards a distinct missing-entry diagnostic instead of a fixed message', async () => {
    const message = 'no usable source after checking the custom export targets';
    const world = formatterWorld([], []);
    const stages = stagesWith(async () => {
      const failure: Error = new BenchError('entry/missing', 2, message);
      return Promise.reject(failure);
    });
    const code = await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, world.ports));
    const report: unknown = JSON.parse(textOf(world, 'report.json'));

    expect(code).toBe(2);
    expect(entryErrorOf(report)).toBe(message);
    expect(textOf(world, 'report.md')).toContain(`${BENCHMARK_TITLE}\n\n${message}\n`);
    expect(harnessNotesOf(world)).toStrictEqual([`harness: ${message}`]);
  });
});
