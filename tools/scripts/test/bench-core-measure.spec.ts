import { op, run } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { checkOk, checkValue, measureCore } from '../../../packages/tools/bench-core/src/index.ts';
import type { CoreRuntime, MeasureOptions } from '../../../packages/tools/bench-core/src/index.ts';
import {
  changing,
  counted,
  faulty,
  fileNames,
  goodCore,
  messageOf,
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

const small = { loopOps: 1000, loopSamples: 2, ioReads: 5, ioSamples: 2 } as const;

const withSmall = (core: CoreRuntime): MeasureOptions => ({ core, ...small, tmpRoot: temporary });

type Others = readonly {
  readonly call: number;
  readonly result: { readonly kind: string; readonly value?: unknown };
}[];

const failedRows: readonly (readonly ['loop' | 'io', Others, string])[] = [
  [
    'loop',
    [{ call: 1, result: { kind: 'failure' } }],
    'loop: run returned failure, expected ok; run pnpm nx test core',
  ],
  [
    'loop',
    [{ call: 500, result: { kind: 'defect' } }],
    'loop: run returned defect, expected ok; run pnpm nx test core',
  ],
  [
    'loop',
    [{ call: 1500, result: { kind: 'aborted' } }],
    'loop: run returned aborted, expected ok; run pnpm nx test core',
  ],
  [
    'loop',
    [{ call: 1500, result: { kind: 'ok' } }],
    'loop: run returned ok without a number value; run pnpm nx test core',
  ],
  [
    'loop',
    [{ call: 1500, result: { kind: 'ok', value: 2 } }],
    'loop: run returned ok with value 2, expected 1; run pnpm nx test core',
  ],
  [
    'loop',
    [
      { call: 1500, result: { kind: 'ok', value: 0 } },
      { call: 1501, result: { kind: 'ok', value: 2 } },
    ],
    'loop: run returned ok with value 0, expected 1; run pnpm nx test core',
  ],
  [
    'io',
    [{ call: 8, result: { kind: 'defect' } }],
    'io: run returned defect, expected ok; run pnpm nx test core',
  ],
  [
    'io',
    [{ call: 8, result: { kind: 'ok', value: 4095 } }],
    'io: run returned ok with value 4095, expected 4096; run pnpm nx test core',
  ],
  [
    'io',
    [
      { call: 8, result: { kind: 'ok', value: 4095 } },
      { call: 9, result: { kind: 'ok', value: 4097 } },
    ],
    'io: run returned ok with value 4095, expected 4096; run pnpm nx test core',
  ],
];

describe('bench-core measurements', () => {
  it('[BB-12] measures both real core pairs on small counts and cleans its temporary root', async () => {
    const measure = measureCore(withSmall({ op, run }));
    for (const pair of ['loop', 'io'] as const) {
      const result = await measure(pair);
      expect(result.kind).toBe('ok');
      if (result.kind === 'ok') {
        for (const side of [result.value.ours, result.value.baseline]) {
          expect(Number.isFinite(side.median)).toBe(true);
          expect(side.median).toBeGreaterThan(0);
          expect(Number.isFinite(side.spread)).toBe(true);
          expect(side.spread).toBeGreaterThanOrEqual(0);
        }
      }
    }
    expect(await fileNames(temporary)).toEqual([]);
  });

  it.each(failedRows)(
    '[BB-16] never treats a failed or wrong core result as a measurement: %s %j',
    async (pair, others, message) => {
      const broken = faulty(pair === 'io' ? 4096 : 1, others);
      const result = await measureCore(withSmall(broken.core))(pair);
      expect(messageOf(result)).toBe(`benchmark task ours failed: ${message}`);
      expect(await fileNames(temporary)).toEqual([]);
    },
  );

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

  describe('objects that the caller passes', () => {
    const refused = async (
      options: MeasureOptions,
      calls: () => number = () => 0,
    ): Promise<{
      readonly messages: (string | undefined)[];
      readonly calls: number;
      readonly files: string[];
    }> => {
      const measure = measureCore(options);
      const messages = [messageOf(await measure('io')), messageOf(await measure('loop'))];
      return { messages, calls: calls(), files: await fileNames(temporary) };
    };

    it('[BB-19] reads the core and each count once and measures as a plain object', async () => {
      const core = counted({ op, run });
      const options = counted(withSmall(core));
      const measure = measureCore(options);
      expect(await measure('loop')).toMatchObject({ kind: 'ok' });
      expect(await measure('io')).toMatchObject({ kind: 'ok' });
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
    });

    it.each(['op', 'run'] as const)(
      '[BB-19] a read of CoreRuntime.%s that throws fails both pairs and runs nothing',
      async (field) => {
        const fakeRun = faulty(1, []);
        const message = `CoreRuntime.${field}: reading it threw boom; pass a plain object`;
        expect(await refused(withSmall(throwing(fakeRun.core, field)), fakeRun.calls)).toEqual({
          messages: [message, message],
          calls: 0,
          files: [],
        });
      },
    );

    it.each(['loopOps', 'loopSamples', 'ioReads', 'ioSamples', 'tmpRoot', 'core'] as const)(
      '[BB-19] a read of MeasureOptions.%s that throws fails both pairs and runs nothing',
      async (field) => {
        const fakeRun = faulty(1, []);
        const message = `MeasureOptions.${field}: reading it threw boom; pass a plain object`;
        expect(await refused(throwing(withSmall(fakeRun.core), field), fakeRun.calls)).toEqual({
          messages: [message, message],
          calls: 0,
          files: [],
        });
      },
    );

    it('[BB-19] a null core fails both pairs', async () => {
      const result = await refused(
        // @ts-expect-error -- AC 19 checks runtime validation of a null core
        { core: null, ...small, tmpRoot: temporary },
      );
      for (const message of result.messages) {
        expect(message).toMatch(/^CoreRuntime\.op: reading it threw/);
      }
      expect(result.files).toEqual([]);
    });

    it('[BB-19] a string op fails both pairs', async () => {
      const message =
        'CoreRuntime.op must be a function, got string; pass the op of @better-effect/core';
      expect(
        await refused(
          // @ts-expect-error -- AC 19 checks runtime validation of a non-function op
          withSmall({ op: 'x', run }),
        ),
      ).toEqual({ messages: [message, message], calls: 0, files: [] });
    });

    it('[BB-19] an undefined run fails both pairs', async () => {
      const message =
        'CoreRuntime.run must be a function, got undefined; pass the run of @better-effect/core';
      expect(
        await refused(
          // @ts-expect-error -- AC 19 checks runtime validation of a missing run
          withSmall({ op, run: undefined }),
        ),
      ).toEqual({ messages: [message, message], calls: 0, files: [] });
    });

    it.each([
      ['loopOps', 0],
      ['loopOps', 1.5],
      ['loopSamples', 0],
      ['loopSamples', 1.5],
      ['ioReads', 0],
      ['ioReads', 1.5],
      ['ioSamples', 0],
      ['ioSamples', 1.5],
      ['loopOps', -1],
      ['loopOps', Number.NaN],
      ['loopOps', Number.POSITIVE_INFINITY],
      ['loopOps', '5'],
    ] as const)('[BB-19] %s of %s is not a positive whole number', async (field, value) => {
      const fakeRun = faulty(1, []);
      const options: MeasureOptions = { ...withSmall(fakeRun.core), [field]: value };
      const message = `MeasureOptions.${field} must be a positive whole number, got ${String(value)}; pass a count of 1 or more`;
      expect(await refused(options, fakeRun.calls)).toEqual({
        messages: [message, message],
        calls: 0,
        files: [],
      });
    });

    it('[BB-19] a loopOps that changes between reads uses the first value only', async () => {
      const options = counted(changing(withSmall({ op, run }), 'loopOps', 1000, 1_000_000_000));
      expect(await measureCore(options)('loop')).toMatchObject({ kind: 'ok' });
      expect(readCount(options, 'loopOps')).toBe(1);
    });

    it('[BB-19] a run that changes between reads uses the first function only', async () => {
      const defectRun: CoreRuntime['run'] = new Proxy(run, {
        async apply() {
          const result = await Promise.resolve({ kind: 'defect', defect: new Error('boom') });
          return result;
        },
      });
      const core = counted(changing(goodCore, 'run', goodCore.run, defectRun));
      expect(await measureCore(withSmall(core))('loop')).toMatchObject({ kind: 'ok' });
      expect(readCount(core, 'run')).toBe(1);
    });
  });
});
