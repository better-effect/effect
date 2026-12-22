import { err, ok } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BenchError } from './errors.ts';
import type { PairName, PairResult, Sample, TaskOutcome } from './model.ts';
import type { SyncResult } from '@better-effect/kernel';
import { SPREAD_LIMIT } from './model.ts';

export function judge(
  pair: PairName,
  ours: Sample,
  baseline: Sample,
  limit: number,
): SyncResult<PairResult, BenchError> {
  for (const [side, sample] of [
    ['ours', ours],
    ['baseline', baseline],
  ] as const) {
    if (!Number.isFinite(sample.median) || sample.median <= 0) {
      return err(
        new BenchError({
          message: `${pair} ${side}: median must be a finite number above 0, got ${String(sample.median)}; measure again`,
        }),
      );
    }
    if (!Number.isFinite(sample.spread) || sample.spread < 0) {
      return err(
        new BenchError({
          message: `${pair} ${side}: spread must be a finite number of 0 or more, got ${String(sample.spread)}; measure again`,
        }),
      );
    }
  }
  const ratio = ours.median / baseline.median;
  if (!Number.isFinite(ratio)) {
    return err(
      new BenchError({
        message: `${pair}: ratio must be finite, got ${String(ratio)}; measure again`,
      }),
    );
  }
  let verdict: PairResult['verdict'] = 'pass';
  if (ours.spread >= SPREAD_LIMIT || baseline.spread >= SPREAD_LIMIT) verdict = 'noisy';
  else if (ratio > limit) verdict = 'over';
  return ok({ pair, ours, baseline, ratio, limit, verdict, runs: 1 });
}

export function sampleOf(side: string, outcome: TaskOutcome): SyncResult<Sample, BenchError> {
  if (outcome.state === 'errored') {
    return err(
      new BenchError({ message: `benchmark task ${side} failed: ${errorMessage(outcome.error)}` }),
    );
  }
  if (outcome.state !== 'completed') {
    return err(
      new BenchError({
        message: `benchmark task ${side} did not complete (state ${outcome.state})`,
      }),
    );
  }
  if (outcome.latency === undefined) {
    return err(
      new BenchError({
        message: `benchmark task ${side} did not provide latency statistics; measure again`,
      }),
    );
  }
  const { p50, mean, sd } = outcome.latency;
  return ok({ median: p50, spread: mean === 0 ? Number.POSITIVE_INFINITY : sd / mean });
}

export function checkOk(
  pair: PairName,
  result: { readonly kind: string; readonly value?: unknown },
  expected: number,
): BenchError | undefined {
  if (result.kind !== 'ok') {
    return new BenchError({
      message: `${pair}: run returned ${result.kind}, expected ok; run pnpm nx test core`,
    });
  }
  if (typeof result.value !== 'number') {
    return new BenchError({
      message: `${pair}: run returned ok without a number value; run pnpm nx test core`,
    });
  }
  if (result.value !== expected) {
    return new BenchError({
      message: `${pair}: run returned ok with value ${String(result.value)}, expected ${String(expected)}; run pnpm nx test core`,
    });
  }
  return undefined;
}

export function checkValue(
  pair: PairName,
  value: number,
  expected: number,
): BenchError | undefined {
  if (value === expected) return undefined;
  return new BenchError({
    message: `${pair}: the baseline returned ${String(value)}, expected ${String(expected)}; check the benchmark file`,
  });
}
