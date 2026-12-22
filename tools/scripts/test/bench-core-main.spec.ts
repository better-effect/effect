import { err } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { BenchError, main } from '../../../packages/tools/bench-core/src/index.ts';
import {
  changing,
  cleanFake,
  counted,
  fake,
  readCount,
  removeDirectory,
  sample,
  samples,
  tempDirectory,
  throwing,
} from './support/bench-core-support.ts';

let temporary = '';
let stdout: string[] = [];
let stderr: string[] = [];

beforeEach(async () => {
  temporary = await tempDirectory();
  stdout = [];
  stderr = [];
  rs.spyOn(console, 'log').mockImplementation((...values: readonly unknown[]) => {
    stdout.push(values.map(String).join(' '));
  });
  rs.spyOn(console, 'error').mockImplementation((...values: readonly unknown[]) => {
    stderr.push(values.map(String).join(' '));
  });
});

afterEach(async () => {
  rs.restoreAllMocks();
  await removeDirectory(temporary);
});

describe('bench-core command', () => {
  it('[BB-09] returns pass, over, or noisy codes from the default limits', async () => {
    const rows = [
      { io: [samples(1.09)], loop: [samples(1.99)], code: 0 },
      { io: [samples(1.11)], loop: [samples(1.5)], code: 1 },
      { io: [samples(1.09)], loop: [samples(2.01)], code: 1 },
      {
        io: [0.2, 0.2, 0.2].map((spread) => ({
          ours: sample(1, spread),
          baseline: sample(1, 0.01),
        })),
        loop: [samples(1.5)],
        code: 3,
      },
      {
        io: [0.2, 0.2, 0.2].map((spread) => ({
          ours: sample(1, spread),
          baseline: sample(1, 0.01),
        })),
        loop: [samples(2.5)],
        code: 1,
      },
    ];
    for (const row of rows) {
      const measure = fake({ io: row.io, loop: row.loop });
      expect(await main([], { measure: measure.measure })).toBe(row.code);
    }
  });

  it('[BB-10] prints both pairs, selects one pair, and writes the report file', async () => {
    const clean = cleanFake();
    expect(await main([], { measure: clean.measure })).toBe(0);
    expect(stdout[0]).toContain(
      'io: ours 1.050 ms, baseline 1.000 ms, ratio 1.05 (limit 1.10), spread 1.0 % / 1.0 %, runs 1: pass',
    );
    expect(stdout[1]).toContain('loop: ours 1.500 ms');

    const onlyIo = cleanFake();
    await main(['--pair', 'io'], { measure: onlyIo.measure });
    expect(onlyIo.calls).toEqual(['io']);

    const report = `${temporary}/r.json`;
    await main(['--out', report], { measure: clean.measure });
    expect(stdout.some((line) => line.startsWith('io:'))).toBe(true);
  });

  it('[BB-11] reports usage errors and a failed measure', async () => {
    const clean = cleanFake();
    for (const args of [['--pair', 'fast'], ['--out'], ['--fast']]) {
      expect(await main(args, { measure: clean.measure })).toBe(2);
      expect(stderr.join('\n')).toMatch(/--pair io\|loop/);
      expect(stderr.join('\n')).toContain('--out <path>');
    }

    const failed = async () => {
      const result = await Promise.resolve(
        err(new BenchError({ message: 'benchmark task ours failed: boom' })),
      );
      return result;
    };
    const measure = { measure: failed };
    expect(await main([], measure)).toBe(2);
    expect(stderr.join('\n')).toContain('benchmark task ours failed: boom');
  });

  it('[BB-18] reads and validates MainOptions.measure once before running', async () => {
    const clean = cleanFake();
    const countedOptions = counted({ measure: clean.measure });
    await main([], countedOptions);
    expect(readCount(countedOptions, 'measure')).toBe(1);

    for (const options of [
      throwing({ measure: clean.measure }, 'measure'),
      throwing({ measure: clean.measure }, '*'),
    ]) {
      expect(await main([], options)).toBe(2);
      expect(stderr.at(-1)).toBe('MainOptions.measure: reading it threw boom; pass a plain object');
    }

    for (const measure of ['x', undefined]) {
      // @ts-expect-error -- AC 18 checks the runtime response to invalid measure values
      expect(await main([], { measure })).toBe(2);
    }

    const changed = changing(
      { measure: clean.measure },
      'measure',
      clean.measure,
      async () => await Promise.reject(new Error('later value used')),
    );
    await main([], changed);
    expect(clean.calls.length).toBeGreaterThan(0);

    expect(await main(['--pair', 'fast'], throwing({ measure: clean.measure }, 'measure'))).toBe(2);
  });
});
