import { op, run } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { checkOk, checkValue, measureCore } from '../../../packages/tools/bench-core/src/index.ts';
import type { CoreRuntime, MeasureOptions } from '../../../packages/tools/bench-core/src/index.ts';
import {
  changing,
  counted,
  faulty,
  goodCore,
  readCount,
  removeDirectory,
  tempDirectory,
  throwing,
} from './support/bench-core-support.ts';

let temporary = '';

beforeEach(async () => {
  temporary = await tempDirectory();
});

afterEach(async () => {
  await removeDirectory(temporary);
});

describe('bench-core measurements', () => {
  it('[BB-12] measures both real core pairs on small counts and cleans its temporary root', async () => {
    const core: CoreRuntime = { op, run };
    const measure = measureCore({
      core,
      loopOps: 1000,
      loopSamples: 2,
      ioReads: 5,
      ioSamples: 2,
      tmpRoot: temporary,
    });
    expect(await measure('loop')).toMatchObject({ kind: 'ok' });
    expect(await measure('io')).toMatchObject({ kind: 'ok' });
  });

  it('[BB-16] never treats a failed or wrong core result as a measurement', async () => {
    const cases = [
      [
        'loop',
        1,
        { kind: 'failure' },
        'loop: run returned failure, expected ok; run pnpm nx test core',
      ],
      [
        'loop',
        500,
        { kind: 'defect' },
        'loop: run returned defect, expected ok; run pnpm nx test core',
      ],
      [
        'loop',
        1500,
        { kind: 'aborted' },
        'loop: run returned aborted, expected ok; run pnpm nx test core',
      ],
      [
        'loop',
        1500,
        { kind: 'ok' },
        'loop: run returned ok without a number value; run pnpm nx test core',
      ],
      [
        'loop',
        1500,
        { kind: 'ok', value: 2 },
        'loop: run returned ok with value 2, expected 1; run pnpm nx test core',
      ],
      [
        'loop',
        1500,
        { kind: 'ok', value: 0 },
        'loop: run returned ok with value 0, expected 1; run pnpm nx test core',
      ],
      ['io', 8, { kind: 'defect' }, 'io: run returned defect, expected ok; run pnpm nx test core'],
      [
        'io',
        8,
        { kind: 'ok', value: 4095 },
        'io: run returned ok with value 4095, expected 4096; run pnpm nx test core',
      ],
    ] as const;
    for (const [pair, call, result, message] of cases) {
      const good = pair === 'io' ? 4096 : 1;
      const broken = faulty(good, [{ call, result }]);
      const measure = measureCore({
        core: broken.core,
        loopOps: 1000,
        loopSamples: 2,
        ioReads: 5,
        ioSamples: 2,
        tmpRoot: temporary,
      });
      expect(await measure(pair)).toMatchObject({
        kind: 'failure',
        error: { message: `benchmark task ours failed: ${message}` },
      });
    }
  });

  it('[BB-17] validates the result value from each core side', () => {
    expect(checkOk('loop', { kind: 'ok', value: 1 }, 1)).toBeUndefined();
    expect(checkValue('io', 4096, 4096)).toBeUndefined();
    expect(checkValue('io', 4095, 4096)?.message).toBe(
      'io: the baseline returned 4095, expected 4096; check the benchmark file',
    );
    expect(checkValue('loop', 0, 1)?.message).toBe(
      'loop: the baseline returned 0, expected 1; check the benchmark file',
    );
    expect(checkOk('io', { kind: 'ok', value: '4096' }, 4096)?.message).toBe(
      'io: run returned ok without a number value; run pnpm nx test core',
    );
  });

  it('[BB-19] reads the core and count options once and validates their shapes', async () => {
    const core = counted({ op, run });
    const options = counted({
      core,
      loopOps: 1000,
      loopSamples: 2,
      ioReads: 5,
      ioSamples: 2,
      tmpRoot: temporary,
    });
    const measure = measureCore(options);
    await measure('loop');
    await measure('io');
    for (const field of ['op', 'run'] as const) expect(readCount(core, field)).toBe(1);
    for (const field of [
      'core',
      'loopOps',
      'loopSamples',
      'ioReads',
      'ioSamples',
      'tmpRoot',
    ] as const) {
      expect(readCount(options, field)).toBe(1);
    }

    const throwingRows: readonly [MeasureOptions, string][] = [
      [{ core: throwing(goodCore, 'run') }, 'CoreRuntime.run'],
      [{ core: throwing(goodCore, 'op') }, 'CoreRuntime.op'],
      [throwing({ core: goodCore, loopOps: 1 }, 'loopOps'), 'MeasureOptions.loopOps'],
      [throwing({ core: goodCore, loopSamples: 1 }, 'loopSamples'), 'MeasureOptions.loopSamples'],
      [throwing({ core: goodCore, ioReads: 1 }, 'ioReads'), 'MeasureOptions.ioReads'],
      [throwing({ core: goodCore, ioSamples: 1 }, 'ioSamples'), 'MeasureOptions.ioSamples'],
      [throwing({ core: goodCore, tmpRoot: temporary }, 'tmpRoot'), 'MeasureOptions.tmpRoot'],
      [throwing({ core: goodCore }, 'core'), 'MeasureOptions.core'],
    ];
    for (const [invalid, name] of throwingRows) {
      const subject = measureCore(invalid);
      expect(await subject('io')).toMatchObject({
        kind: 'failure',
        error: { message: `${name}: reading it threw boom; pass a plain object` },
      });
      expect(await subject('loop')).toMatchObject({ kind: 'failure' });
    }

    // @ts-expect-error null is intentionally invalid runtime input for AC 19
    expect(await measureCore({ core: null })('loop')).toMatchObject({ kind: 'failure' });
    // @ts-expect-error the runtime guard is expected to reject a non-function
    expect(await measureCore({ core: { op: 'x', run } })('loop')).toMatchObject({
      kind: 'failure',
    });

    const defectRun: CoreRuntime['run'] = new Proxy(run, {
      async apply() {
        const result = await Promise.resolve({ kind: 'defect', defect: new Error('boom') });
        return result;
      },
    });
    const changedCore = changing(goodCore, 'run', goodCore.run, defectRun);
    const changingOptions = changing(
      {
        core: changedCore,
        loopOps: 1000,
        loopSamples: 2,
        ioReads: 5,
        ioSamples: 2,
        tmpRoot: temporary,
      },
      'loopOps',
      1000,
      1_000_000_000,
    );
    const changedMeasure = measureCore(changingOptions);
    expect(await changedMeasure('loop')).toMatchObject({ kind: 'ok' });
  });
});
