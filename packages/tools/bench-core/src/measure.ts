import { err, ok, op, run } from '@better-effect/kernel';
import type { Op, Result, SyncResult } from '@better-effect/kernel';
import { BenchError } from './errors.ts';
import { IO_FILE_BYTES, TINY_VALUE } from './model.ts';
import type {
  Measure,
  MeasureOptions,
  PairName,
  PairResult,
  PairSamples,
  TaskOutcome,
} from './model.ts';
import {
  makeIoFile,
  readBytes,
  readBytesOp,
  readMeasureInputs,
  removeIoDirectory,
  runBench,
} from './airlocks/bench-io.ts';
import { errorOf } from './supplied.ts';
import type { MeasureInputs } from './airlocks/bench-io.ts';
import { checkOk, checkValue, judge, sampleOf } from './judge.ts';

export async function measurePair(
  pair: PairName,
  measure: Measure,
  limit: number,
  maxReruns: number,
): Promise<SyncResult<PairResult, BenchError>> {
  let latest: PairResult | undefined;
  for (let attempt = 0; attempt <= maxReruns; attempt += 1) {
    const measured = await measure(pair);
    if (measured.kind !== 'ok') return measured;
    const judged = judge(pair, measured.value.ours, measured.value.baseline, limit);
    if (judged.kind !== 'ok') return judged;
    latest = { ...judged.value, runs: attempt + 1 };
    if (latest.verdict !== 'noisy') return ok(latest);
  }
  return latest === undefined
    ? err(new BenchError({ message: `${pair}: no measurement was made; measure again` }))
    : ok(latest);
}

export function measureCore(options: MeasureOptions): Measure {
  let inputs: SyncResult<MeasureInputs, BenchError> | undefined;
  return async (pair) => {
    const measured = await run(
      op('measure core')(async ({ signal }) => {
        inputs ??= readMeasureInputs(options);
        if (inputs.kind !== 'ok')
          return err(
            errorOf(inputs) ?? new BenchError({ message: 'could not read benchmark options' }),
          );
        return await measureWithInputs(inputs.value, pair, signal);
      }),
    );
    if (measured.kind !== 'ok')
      return err(errorOf(measured) ?? new BenchError({ message: 'benchmark did not complete' }));
    return measured.value;
  };
}

async function measureWithInputs(
  inputs: MeasureInputs,
  pair: PairName,
  signal: AbortSignal,
): Promise<SyncResult<PairSamples, BenchError>> {
  const measured = await run(
    op('measure bench-core pair')(async () => {
      const sampled = await run(measureSamples(inputs, pair), {}, { signal });
      return sampled.kind === 'ok'
        ? sampled.value
        : err(errorOf(sampled) ?? new BenchError({ message: 'benchmark did not complete' }));
    }),
  );
  return measured.kind === 'ok'
    ? measured.value
    : err(errorOf(measured) ?? new BenchError({ message: 'benchmark did not complete' }));
}

interface PairSetup {
  readonly loop: boolean;
  readonly operations: number;
  readonly samples: number;
  readonly expected: number;
  readonly ioFile: { readonly directory: string; readonly file: string } | undefined;
}

function measureSamples(
  inputs: MeasureInputs,
  pair: PairName,
): Op<SyncResult<PairSamples, BenchError>> {
  return op('measure benchmark samples')(async ({ signal }) => {
    const setupResult = await run(setupPair(inputs, pair), {}, { signal });
    if (setupResult.kind !== 'ok')
      return err(
        errorOf(setupResult) ?? new BenchError({ message: 'could not prepare benchmark' }),
      );
    const setup = setupResult.value;
    if (setup.kind !== 'ok') return setup;
    const failures: { baseline: BenchError | undefined; ours: BenchError | undefined } = {
      baseline: undefined,
      ours: undefined,
    };
    // eslint-disable-next-line @typescript-eslint/require-await -- B2: both sides call this async function, and it has no await.
    const tinyAsync = async (): Promise<number> => TINY_VALUE;
    const tiny = setup.value.loop ? inputs.runtime.op('bench-tiny')(tinyAsync) : undefined;
    const ran = await runBench(
      setup.value.samples,
      async () => {
        await run(runBaseline(pair, setup.value, tinyAsync, failures), {}, { signal });
      },
      async () => {
        await runOurs(inputs, pair, setup.value, tiny, failures);
      },
      signal,
    );
    const cleanup = await run(cleanPair(setup.value.ioFile), {}, { signal });
    if (cleanup.kind !== 'ok')
      return err(errorOf(cleanup) ?? new BenchError({ message: 'could not clean up benchmark' }));
    if (cleanup.value !== undefined) return err(cleanup.value);
    return readPairSamples(ran, failures);
  });
}

function setupPair(inputs: MeasureInputs, pair: PairName): Op<SyncResult<PairSetup, BenchError>> {
  return op('prepare benchmark pair')(async () => {
    const loop = pair === 'loop';
    const ioFile = loop ? undefined : await makeIoFile(inputs.tmpRoot);
    if (ioFile !== undefined && ioFile.kind !== 'ok') {
      return err(
        errorOf(ioFile) ?? new BenchError({ message: 'could not prepare the benchmark file' }),
      );
    }
    return ok({
      loop,
      operations: loop ? inputs.loopOps : inputs.ioReads,
      samples: loop ? inputs.loopSamples : inputs.ioSamples,
      expected: loop ? TINY_VALUE : IO_FILE_BYTES,
      ioFile: ioFile?.kind === 'ok' ? ioFile.value : undefined,
    });
  });
}

function runBaseline(
  pair: PairName,
  setup: PairSetup,
  tinyAsync: () => Promise<number>,
  failures: { baseline: BenchError | undefined; ours: BenchError | undefined },
): Op<void> {
  return op('benchmark baseline task')(async ({ signal: taskSignal }) => {
    if (setup.loop) {
      for (let index = 0; index < setup.operations; index += 1) {
        const value = await tinyAsync();
        failures.baseline ??= checkValue(pair, value, setup.expected);
      }
      return;
    }
    if (setup.ioFile !== undefined) {
      for (let index = 0; index < setup.operations; index += 1) {
        const value = await readBytes(setup.ioFile.file, taskSignal);
        const failure = errorOf(value);
        if (failure !== undefined) failures.baseline ??= failure;
        else if (value.kind === 'ok')
          failures.baseline ??= checkValue(pair, value.value, setup.expected);
      }
    }
  });
}

async function runOurs(
  inputs: MeasureInputs,
  pair: PairName,
  setup: PairSetup,
  tiny: Op<number> | undefined,
  failures: { baseline: BenchError | undefined; ours: BenchError | undefined },
): Promise<void> {
  if (setup.loop) {
    if (tiny === undefined) return;
    for (let index = 0; index < setup.operations; index += 1) {
      const result = await inputs.runtime.run(tiny);
      failures.ours ??= checkOk(pair, result, setup.expected);
    }
    return;
  }
  const task = readBytesOp(inputs.runtime.op, setup.ioFile?.file ?? '');
  for (let index = 0; index < setup.operations; index += 1) {
    const result = await inputs.runtime.run(task);
    failures.ours ??= checkOk(pair, result, setup.expected);
  }
}

function cleanPair(ioFile: PairSetup['ioFile']): Op<BenchError | undefined> {
  return op('clean benchmark pair')(async () => {
    if (ioFile === undefined) return undefined;
    const removed = await removeIoDirectory(ioFile.directory);
    return errorOf(removed);
  });
}

function readPairSamples(
  ran: Result<readonly TaskOutcome[], BenchError>,
  failures: { baseline: BenchError | undefined; ours: BenchError | undefined },
): SyncResult<PairSamples, BenchError> {
  if (ran.kind !== 'ok')
    return err(errorOf(ran) ?? new BenchError({ message: 'benchmark did not complete' }));
  if (failures.ours !== undefined) return err(taskFailure('ours', failures.ours));
  if (failures.baseline !== undefined) return err(taskFailure('baseline', failures.baseline));
  const baselineSample = sampleOf('baseline', ran.value[0] ?? { state: 'not-started' });
  if (baselineSample.kind !== 'ok') return baselineSample;
  const oursSample = sampleOf('ours', ran.value[1] ?? { state: 'not-started' });
  if (oursSample.kind !== 'ok') return oursSample;
  return ok({ baseline: baselineSample.value, ours: oursSample.value });
}

function taskFailure(side: string, error: BenchError): BenchError {
  return new BenchError({
    message: `benchmark task ${side} failed: ${error.message}`,
    cause: error,
  });
}
