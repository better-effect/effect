import { err, ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  BenchError,
  judge,
  measurePair,
  sampleOf,
} from '../../../packages/tools/bench-core/src/index.ts';
import { fake, sample, samples } from './support/bench-core-support.ts';

describe('bench-core pair judging', () => {
  it('[BB-01] passes a ratio at or below its limit', () => {
    expect(judge('io', sample(1.05, 0.01), sample(1, 0.01), 1.1)).toMatchObject({
      kind: 'ok',
      value: { pair: 'io', ratio: 1.05, limit: 1.1, verdict: 'pass' },
    });
    expect(judge('io', sample(1.1, 0.01), sample(1, 0.01), 1.1)).toMatchObject({
      kind: 'ok',
      value: { ratio: 1.1, verdict: 'pass' },
    });
  });

  it('[BB-02] marks ratios above either limit as over', () => {
    expect(judge('io', sample(1.11, 0.01), sample(1, 0.01), 1.1)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'over' },
    });
    expect(judge('loop', sample(2.01, 0.01), sample(1, 0.01), 2)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'over' },
    });
  });

  it('[BB-03] treats the noise threshold as inclusive and ignores noisy ratios', () => {
    expect(judge('io', sample(3, 0.05), sample(1, 0.01), 1.1)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'noisy' },
    });
    expect(judge('io', sample(1, 0.01), sample(1, 0.05), 1.1)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'noisy' },
    });
    expect(judge('io', sample(1, 0.0499), sample(1, 0), 1.1)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'pass' },
    });
  });

  it.each([
    ['ours median zero', sample(0, 0.01), sample(1, 0.01)],
    ['ours median negative', sample(-1, 0.01), sample(1, 0.01)],
    ['ours median NaN', sample(Number.NaN, 0.01), sample(1, 0.01)],
    ['ours median infinity', sample(Number.POSITIVE_INFINITY, 0.01), sample(1, 0.01)],
    ['baseline median zero', sample(1, 0.01), sample(0, 0.01)],
    ['baseline median negative', sample(1, 0.01), sample(-1, 0.01)],
    ['ours spread negative', sample(1, -0.01), sample(1, 0.01)],
    ['ours spread NaN', sample(1, Number.NaN), sample(1, 0.01)],
    ['baseline spread infinity', sample(1, 0.01), sample(1, Number.POSITIVE_INFINITY)],
    ['infinite ratio', sample(Number.MAX_VALUE, 0.01), sample(Number.MIN_VALUE, 0.01)],
  ])('[BB-04] rejects invalid sample values: %s', (_name, ours, baseline) => {
    const result = judge('io', ours, baseline, 1.1);
    expect(result.kind).toBe('failure');
    if (result.kind === 'failure') expect(result.error).toBeInstanceOf(BenchError);
  });

  it('[BB-05] reads median and spread from a completed task', () => {
    expect(
      sampleOf('ours', { state: 'completed', latency: { p50: 2, mean: 2, sd: 0.04 } }),
    ).toEqual(ok(sample(2, 0.02)));
  });

  it('[BB-06] turns errored and aborted task outcomes into failures', () => {
    expect(sampleOf('ours', { state: 'errored', error: new Error('boom') })).toEqual(
      err(new BenchError({ message: 'benchmark task ours failed: boom' })),
    );
    expect(sampleOf('ours', { state: 'aborted' })).toMatchObject({ kind: 'failure' });
  });

  it('[BB-07] reruns a noisy pair and keeps the clean measurement', async () => {
    const { measure, calls } = fake({
      io: [{ ours: sample(1, 0.05), baseline: sample(1, 0.01) }, samples(1.05)],
      loop: [],
    });
    expect(await measurePair('io', measure, 1.1, 2)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'pass', runs: 2 },
    });
    expect(calls).toEqual(['io', 'io']);
  });

  it('[BB-08] caps noisy reruns and skips reruns for over or invalid samples', async () => {
    const noisy = { ours: sample(1, 0.2), baseline: sample(1, 0.01) };
    const alwaysNoisy = fake({ io: [noisy], loop: [] });
    expect(await measurePair('io', alwaysNoisy.measure, 1.1, 2)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'noisy', runs: 3 },
    });
    expect(alwaysNoisy.calls).toHaveLength(3);

    const over = fake({ io: [samples(1.5)], loop: [] });
    expect(await measurePair('io', over.measure, 1.1, 2)).toMatchObject({
      kind: 'ok',
      value: { verdict: 'over', runs: 1 },
    });
    expect(over.calls).toHaveLength(1);

    const invalid = fake({
      io: [{ ours: sample(1, Number.POSITIVE_INFINITY), baseline: sample(1, 0.01) }],
      loop: [],
    });
    expect(await measurePair('io', invalid.measure, 1.1, 2)).toMatchObject({ kind: 'failure' });
    expect(invalid.calls).toHaveLength(1);
  });
});
