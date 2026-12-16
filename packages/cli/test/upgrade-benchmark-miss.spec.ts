import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { GateMiss } from '../src/harness.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { harnessResult } from './support/harness-result.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formatterWorld,
  inSrc,
} from './support/upgrade-format.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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

async function runWith(
  misses: readonly GateMiss[],
  override: Partial<UpgradeStages> = {},
): Promise<{ code: number; world: FakeWorld }> {
  const world = formatterWorld([], []);
  const stages = stagesWith(async () => Promise.resolve(harnessResult(0, misses)), override);
  const code = await promiseOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, world.ports));
  return { code, world };
}

function textOf(world: FakeWorld, file: string): string {
  return world.files.get(inSrc(`be-migration/${file}`)) ?? unreachable(`${file} was not written`);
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
});
