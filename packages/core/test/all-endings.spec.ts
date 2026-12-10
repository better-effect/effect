import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import type { AllOptions, Op } from '../../kernel/src/types.ts';
import { all, allSettled } from '../src/all.ts';
import {
  defectOf,
  early,
  failing,
  settledPlain,
  suppressedOf,
  throwing,
} from '../../kernel/test/support/ops.ts';

const LOST = 'lost-failure';
const ATTEMPT = 3;

type Combinator = (
  ops: readonly Op<unknown, unknown>[],
  options?: AllOptions,
) => Op<unknown, unknown>;

const COMBINATORS: readonly (readonly [string, Combinator])[] = [
  ['all', all],
  ['allSettled', allSettled],
];

function readsAttempt(seen: number[]): Op<number> {
  return op('reads-attempt')(async (ctx) => {
    seen.push(ctx.attempt);
    return Promise.resolve(ctx.attempt);
  });
}

function keepsSignal(kept: AbortSignal[]): Op<number> {
  return op('keeps-signal')(async (ctx) => {
    kept.push(ctx.signal);
    return Promise.resolve(1);
  });
}

function countsStart(count: { started: number }): Op<number> {
  return op('counts-start')(async () => {
    count.started += 1;
    return Promise.resolve(count.started);
  });
}

describe('all and allSettled endings', () => {
  for (const [name, combine] of COMBINATORS) {
    it(`[B-Cause-coreconc01-03] [regression] ${name} keeps the lost errors of a nested run that ends in a defect`, async () => {
      const boom = new Error('boom');
      const nested = all([failing(LOST), throwing(boom)]);
      const outcome = await settledPlain(combine([nested]));
      expect(defectOf(outcome)).toBe(boom);
      expect(suppressedOf(outcome)).toStrictEqual([LOST]);
    });
  }

  for (const [name, combine] of COMBINATORS) {
    it(`[B-Effect-coreconc01-86] [regression] ${name} gives every op the caller attempt when the limit is one`, async () => {
      const seen: number[] = [];
      const outcome = await settledPlain(
        combine([readsAttempt(seen), readsAttempt(seen), readsAttempt(seen)], { concurrency: 1 }),
        { attempt: ATTEMPT },
      );
      expect(outcome.kind).toBe('ok');
      expect(seen).toStrictEqual([ATTEMPT, ATTEMPT, ATTEMPT]);
    });
  }

  for (const [name, combine] of COMBINATORS) {
    it(`[B-Effect-coreconc01-15] [regression] ${name} leaves the signal of a finished op unaborted`, async () => {
      const kept: AbortSignal[] = [];
      const outcome = await settledPlain(combine([keepsSignal(kept), keepsSignal(kept)]));
      expect(outcome.kind).toBe('ok');
      expect(kept.map((signal) => signal.aborted)).toStrictEqual([false, false]);
    });
  }

  it('[B-Effect-coreconc01-86] [regression] all starts both ops of an unbounded run before the call returns', async () => {
    const count = { started: 0 };
    const pending = early(settledPlain(all([countsStart(count), countsStart(count)])));
    expect(count.started).toBe(2);
    await pending;
  });
});
