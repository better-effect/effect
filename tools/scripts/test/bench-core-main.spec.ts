import { err } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { BenchError, main, measureCore } from '../../../packages/tools/bench-core/src/index.ts';
import type { PairSamples } from '../../../packages/tools/bench-core/src/index.ts';
import {
  captureConsole,
  changing,
  cleanFake,
  cleanReport,
  counted,
  defectCore,
  fake,
  fileNames,
  readCount,
  removeDirectory,
  reportLines,
  sample,
  samples,
  tempDirectory,
  textFile,
  throwing,
} from './support/bench-core-support.ts';

let temporary = '';
let output = captureConsole();

beforeEach(async () => {
  temporary = await tempDirectory();
  output = captureConsole();
});

afterEach(async () => {
  rs.restoreAllMocks();
  await removeDirectory(temporary);
});

const noisy = (spread: number): PairSamples => ({
  ours: sample(1, spread),
  baseline: sample(1, 0.01),
});

describe('bench-core command', () => {
  it('[BB-09] returns pass, over, or noisy codes from the default limits', async () => {
    const rows = [
      { io: [samples(1.09)], loop: [samples(1.99)], code: 0 },
      { io: [samples(1.11)], loop: [samples(1.5)], code: 1 },
      { io: [samples(1.09)], loop: [samples(2.01)], code: 1 },
      { io: [noisy(0.2)], loop: [samples(1.5)], code: 3 },
      { io: [noisy(0.2)], loop: [samples(2.5)], code: 1 },
    ];
    for (const row of rows) {
      const measure = fake({ io: row.io, loop: row.loop });
      expect(await main([], { measure: measure.measure })).toBe(row.code);
    }
  });

  it.each([
    [
      'prints both pairs, one line each',
      async () => {
        const measure = fake({
          io: [{ ours: sample(1.05, 0.01), baseline: sample(1, 0.02) }],
          loop: [samples(1.5)],
        });
        expect(await main([], { measure: measure.measure })).toBe(0);
        const lines = reportLines(output.stdout);
        expect(lines).toHaveLength(2);
        expect(lines[0]).toBe(
          'io: ours 1.050 ms, baseline 1.000 ms, ratio 1.05 (limit 1.10), spread 1.0 % / 2.0 %, runs 1: pass',
        );
        expect(lines[1]).toMatch(
          /^loop: ours 1\.500 ms, baseline 1\.000 ms, ratio 1\.50 \(limit [0-9.]+\), spread 1\.0 % \/ 1\.0 %, runs 1: pass$/,
        );
      },
    ],
    [
      'measures and prints only the selected pair',
      async () => {
        const onlyIo = cleanFake();
        expect(await main(['--pair', 'io'], { measure: onlyIo.measure })).toBe(0);
        expect(onlyIo.calls).toEqual(['io']);
        const lines = reportLines(output.stdout);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/^io: /);
        expect(output.stdout.join('\n')).not.toContain('loop:');
      },
    ],
    [
      'writes the report file in the B6 shape',
      async () => {
        const report = `${temporary}/r.json`;
        expect(await main(['--out', report], { measure: cleanFake().measure })).toBe(0);
        expect(JSON.parse(await textFile(report))).toEqual(cleanReport);
      },
    ],
    [
      'writes a noisy report with real spreads and three runs, and exits 3',
      async () => {
        const report = `${temporary}/r.json`;
        const alwaysNoisy = { ours: sample(1, 0.2), baseline: sample(1, 0.2) };
        const measure = fake({ io: [alwaysNoisy], loop: [alwaysNoisy] });
        expect(await main(['--out', report], { measure: measure.measure })).toBe(3);
        const side = { median: 1, spread: 0.2 };
        expect(JSON.parse(await textFile(report))).toMatchObject({
          version: 1,
          results: [
            { pair: 'io', verdict: 'noisy', runs: 3, ours: side, baseline: side },
            { pair: 'loop', verdict: 'noisy', runs: 3, ours: side, baseline: side },
          ],
        });
      },
    ],
  ])('[BB-10] %s', async (_name, check) => {
    await check();
  });

  it.each([
    ['--pair fast', ['--pair', 'fast'], 'fast'],
    ['--out with no path', ['--out'], '--out'],
    ['--fast', ['--fast'], '--fast'],
  ] as const)(
    '[BB-11] reports a usage error that names the argument: %s',
    async (_name, args, named) => {
      const clean = cleanFake();
      expect(await main(args, { measure: clean.measure })).toBe(2);
      const message = output.stderr.join('\n');
      expect(message).toContain(named);
      expect(message).toContain('--pair io|loop');
      expect(message).toContain('--out <path>');
      expect(clean.calls).toEqual([]);
    },
  );

  it('[BB-11] prints a failed measure and exits 2', async () => {
    const failed = async () => {
      const result = await Promise.resolve(
        err(new BenchError({ message: 'benchmark task ours failed: boom' })),
      );
      return result;
    };
    expect(await main([], { measure: failed })).toBe(2);
    expect(output.stderr.join('\n')).toContain('benchmark task ours failed: boom');
  });

  it.each([
    ['Infinity', Number.POSITIVE_INFINITY],
    ['NaN', Number.NaN],
    ['-0.01', -0.01],
  ])('[BB-29] writes no report when the ours spread is %s', async (_name, spread) => {
    const measure = fake({ io: [noisy(spread)], loop: [samples(1.5)] });
    expect(await main(['--out', `${temporary}/r.json`], { measure: measure.measure })).toBe(2);
    expect(output.stderr.join('\n')).toContain(
      `io ours: spread must be a finite number of 0 or more, got ${String(spread)}; measure again`,
    );
    expect(await fileNames(temporary)).toEqual([]);
  });

  it('[BB-30] writes no report when the core returns a defect', async () => {
    const measure = measureCore({
      core: defectCore(),
      loopOps: 1000,
      loopSamples: 2,
      ioReads: 5,
      ioSamples: 2,
      tmpRoot: temporary,
    });
    expect(await main(['--pair', 'io', '--out', `${temporary}/r.json`], { measure })).toBe(2);
    expect(output.stderr.join('\n')).toContain(
      'benchmark task ours failed: io: run returned defect, expected ok',
    );
    expect(await fileNames(temporary)).not.toContain('r.json');
  });

  it.each([
    [
      'a plain read gives the report of a plain object, and measure is read once',
      async () => {
        expect(await main([], { measure: cleanFake().measure })).toBe(0);
        const plain = reportLines(output.stdout);
        output.stdout.length = 0;
        const options = counted({ measure: cleanFake().measure });
        expect(await main([], options)).toBe(0);
        expect(reportLines(output.stdout)).toEqual(plain);
        expect(readCount(options, 'measure')).toBe(1);
      },
    ],
    [
      'a getter that throws is reported and no measure is called',
      async () => {
        const clean = cleanFake();
        expect(await main([], throwing({ measure: clean.measure }, 'measure'))).toBe(2);
        expect(output.stderr).toEqual([
          'MainOptions.measure: reading it threw boom; pass a plain object',
        ]);
        expect(clean.calls).toEqual([]);
      },
    ],
    [
      'a proxy whose get trap throws is reported and no measure is called',
      async () => {
        const clean = cleanFake();
        expect(await main([], throwing({ measure: clean.measure }, '*'))).toBe(2);
        expect(output.stderr).toEqual([
          'MainOptions.measure: reading it threw boom; pass a plain object',
        ]);
        expect(clean.calls).toEqual([]);
      },
    ],
    [
      'a string measure is refused',
      async () => {
        // @ts-expect-error -- AC 18 checks the runtime response to an invalid measure value
        expect(await main([], { measure: 'x' })).toBe(2);
        expect(output.stderr).toEqual([
          'MainOptions.measure must be a function, got string; pass a measure',
        ]);
      },
    ],
    [
      'an undefined measure is refused',
      async () => {
        // @ts-expect-error -- AC 18 checks the runtime response to an invalid measure value
        expect(await main([], { measure: undefined })).toBe(2);
        expect(output.stderr).toEqual([
          'MainOptions.measure must be a function, got undefined; pass a measure',
        ]);
      },
    ],
    [
      'a measure that changes between reads uses the first value only',
      async () => {
        const clean = cleanFake();
        const options = counted(
          changing(
            { measure: clean.measure },
            'measure',
            clean.measure,
            async () => await Promise.reject(new Error('later value used')),
          ),
        );
        expect(await main([], options)).toBe(0);
        expect(clean.calls).toEqual(['io', 'loop']);
        expect(readCount(options, 'measure')).toBe(1);
      },
    ],
    [
      'the arguments are parsed before measure is read',
      async () => {
        const clean = cleanFake();
        const options = counted(throwing({ measure: clean.measure }, 'measure'));
        expect(await main(['--pair', 'fast'], options)).toBe(2);
        expect(output.stderr.at(-1)).toContain('--pair io|loop');
        expect(readCount(options, 'measure')).toBe(0);
      },
    ],
  ])('[BB-18] %s', async (_name, check) => {
    await check();
  });
});
