import { describe, expect, it } from '@rstest/core';
import { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { run } from '../../kernel/src/run.ts';
import type { CallObject } from '../../kernel/test/support/call.ts';
import { asOp, callWith } from '../../kernel/test/support/call.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { timeout } from '../src/timeout.ts';

describe('core/outcome direct settle', () => {
  it('[DL-182] a direct settle keeps the deadline of a timed-out op that ends late with a defect', async () => {
    const limit = 60_000;
    const clock = manualClock();
    const late = deferred<never>();
    const target = asOp<never, Error, { readonly tag: string }>(async () => await late.promise);
    const timed = timeout(target, limit);
    const base = { clock, deps: { tag: 'target' } };
    const mutable = { ...base };
    const frozen = Object.freeze({ ...base });
    const withProvidedDeps = { ...base, deps: { tag: 'provided' } };
    const pending = [mutable, frozen, withProvidedDeps].map(
      async (options) => await callWith(settle(timed), options),
    );

    await clock.advance(limit);
    const thrown = new Error('late target failure');
    late.reject(thrown);
    const outcomes = await Promise.all(pending);

    for (const outcome of outcomes) {
      expect(outcome.kind).toBe('ok');
      if (outcome.kind !== 'ok') continue;
      expect(outcome.value.kind).toBe('defect');
      if (outcome.value.kind !== 'defect') continue;
      expect(outcome.value.defect).toBe(thrown);
      expect(outcome.value.errors).toHaveLength(1);
      expect(outcome.value.errors?.[0]).toBeInstanceOf(TimeoutLimitError);
      expect(outcome.value.errors?.[0]).toMatchObject({ ms: limit });
    }
  });

  it('[DL-182] [regression] run forwards a suppressed deadline through its fresh context', async () => {
    const limit = 60_000;
    const clock = manualClock();
    const late = deferred<never>();
    const thrown = new Error('late target failure');
    const target = asOp<never, Error>(async () => late.promise);
    const forwarder = asOp<never, Error>(async function (
      options?: CallObject,
      legacy?: CallObject,
    ) {
      const active = legacy ?? options;
      const result = await run(timeout(target, limit), {}, active);
      if (result.kind === 'defect') return throwNow(result.defect);
      return result;
    });
    const pending = run(settle(forwarder), {}, { clock });

    await clock.advance(limit);
    late.reject(thrown);
    const outcome = await pending;

    expect(outcome.kind).toBe('ok');
    if (outcome.kind !== 'ok') return;
    expect(outcome.value.kind).toBe('defect');
    if (outcome.value.kind !== 'defect') return;
    expect(outcome.value.defect).toBe(thrown);
    expect(outcome.value.errors).toHaveLength(1);
    expect(outcome.value.errors?.[0]).toBeInstanceOf(TimeoutLimitError);
    expect(outcome.value.errors?.[0]).toMatchObject({ ms: limit });
    expect(clock.pending()).toBe(0);
  });
});
