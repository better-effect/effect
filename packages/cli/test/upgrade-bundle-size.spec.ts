import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { BundleSize } from '../src/bench/bundle.ts';
import type { WorkersBundle } from '../src/bench/workers.ts';
import type { HarnessResult } from '../src/harness.ts';
import { upgrade } from '../src/upgrade.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { harnessResult } from './support/harness-result.ts';
import { isRecord, readJson } from './support/json-read.ts';
import type { JsonRecord } from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formatterWorld,
  inSrc,
} from './support/upgrade-format.ts';

const RSLIB_SIZE: BundleSize = { raw: 40, rawGzip: 15, min: 20, minGzip: 10, minBrotli: 9 };
const NOTE = 'The Workers bundle is not measured: run pnpm add -D wrangler';
const SKIPPED: WorkersBundle = { kind: 'skipped', note: NOTE };

type SizePair = readonly [min: number, minGzip: number];

function measured(index: SizePair, chat: SizePair): WorkersBundle {
  const sizeOf = ([min, minGzip]: SizePair) => ({ raw: 300, rawGzip: 150, min, minGzip });
  return { kind: 'measured', sizes: { index: sizeOf(index), chat: sizeOf(chat) } };
}

async function runWith(
  workers?: NonNullable<HarnessResult['workers']>,
): Promise<{ readonly code: number; readonly world: FakeWorld }> {
  const world = formatterWorld([], []);
  const result: HarnessResult = {
    ...harnessResult(0),
    bundle: { before: { index: RSLIB_SIZE }, after: { index: RSLIB_SIZE } },
    ...(workers === undefined ? {} : { workers }),
  };
  const stages = {
    ...fakeStages(
      [],
      { findings: 0 },
      { codemodChanged: ['src/index.ts'], generated: [], install: INSTALLED },
    ),
    harness: async () => Promise.resolve(result),
  };
  const code = await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, world.ports));
  return { code, world };
}

function textOf(world: FakeWorld, file: string): string {
  return world.files.get(inSrc(`be-migration/${file}`)) ?? unreachable(`${file} was not written`);
}

function harnessIn(world: FakeWorld): JsonRecord {
  return readJson(textOf(world, 'harness.json'), isRecord, 'harness.json');
}

describe('upgrade with a measured Workers bundle', () => {
  it('[WKB-09] report.md names the rslib and the Workers sizes or one skip note, harness.json holds them, and the exit code stays 0', async () => {
    const workers = { before: measured([100, 50], [30, 21]), after: measured([90, 45], [70, 35]) };
    const sized = await runWith(workers);
    const markdown = textOf(sized.world, 'report.md');

    expect(sized.code).toBe(0);
    expect(harnessIn(sized.world)['workers']).toStrictEqual(workers);
    expect(markdown).toContain('## Bundle size\n');
    expect(markdown).toContain('- rslib index: min 20 -> 20, gzip 10 -> 10\n');
    expect(markdown).toContain(
      '- Workers chat: min 30 -> 70, gzip 21 -> 35\n- Workers index: min 100 -> 90, gzip 50 -> 45\n',
    );

    const skipped = await runWith({ before: SKIPPED, after: SKIPPED });

    expect(skipped.code).toBe(0);
    expect(harnessIn(skipped.world)['workers']).toStrictEqual({ before: SKIPPED, after: SKIPPED });
    expect(textOf(skipped.world, 'report.md').split(NOTE)).toHaveLength(2);
  });

  it('[WKB-12] [regression] a project that is no Worker gets no bundle section in report.md and no workers key in harness.json', async () => {
    const { code, world } = await runWith();
    const harness = harnessIn(world);
    const lines = textOf(world, 'report.md').split('\n');

    expect(code).toBe(0);
    expect(harness['bundle']).toStrictEqual({
      before: { index: RSLIB_SIZE },
      after: { index: RSLIB_SIZE },
    });
    expect(Object.keys(harness)).not.toContain('workers');
    expect(lines.filter((line) => line.startsWith('## '))).toStrictEqual([
      '## Summary',
      '## Dependencies',
      '## Generated',
      '## Files',
      '## Marked idempotent, not proven',
    ]);
    expect(lines.filter((line) => /^- (?:rslib|Workers) /u.test(line))).toStrictEqual([]);
  });
});
