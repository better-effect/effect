import { describe, expect, it } from '@rstest/core';
import {
  AbandonedWork,
  TimeoutLimitError,
  all,
  allSettled,
  any,
  op,
  race,
  run,
  scope,
  timeout,
} from '@better-effect/core';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { flushAll, reasonOf } from '../../kernel/test/support/ops.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import { codec, decode, encode } from '../src/index.ts';
import type { ParseError } from '../src/index.ts';
import { validator } from './support/validators.ts';

const LIMIT_MS = 5;

function pendingDecode() {
  const started = deferred<undefined>();
  const gate = deferred<{ value: string }>();
  const slow = validator<string>(async () => {
    started.resolve(undefined);
    return gate.promise;
  });
  const winner = op('winner')(async () => {
    await started.promise;
    return 'winner';
  });
  return { target: decode(slow)('in'), started: started.promise, gate, winner };
}

async function doneBeforeRelease(running: Promise<unknown>): Promise<boolean> {
  const probe = settledProbe(running);
  await flushAll();
  return probe.isDone();
}

async function observeLoser(select: typeof any, late: 'resolve' | 'reject') {
  const { target, started, gate, winner } = pendingDecode();
  const running = run(select([target, winner]));
  await started;
  const early = await doneBeforeRelease(running);
  if (late === 'resolve') {
    gate.resolve({ value: 'late' });
  } else {
    gate.reject(new Error('late'));
  }
  return { early, outcome: await running };
}

describe('schema/abort-wait', () => {
  it('[SWA-01] a dispatched event leaves decode waiting until the signal aborts', async () => {
    const controller = abortController();
    const { signal } = controller;
    const before = abortListenerCount(signal);
    const answer = deferred<{ value: string }>();
    const slow = validator<string>(async () => answer.promise);
    const running = run(decode(slow)('in'), {}, { signal });
    const probe = settledProbe(running);
    await flushAll();
    signal.dispatchEvent(new Event('abort'));
    await flushAll();
    expect(probe.isDone()).toBe(false);
    const reason = { stop: true };
    controller.abort(reason);
    await flushAll();
    expect(probe.isDone()).toBe(true);
    expect(reasonOf(await running)).toBe(reason);
    expect(abortListenerCount(signal)).toBe(before);
    answer.resolve({ value: 'late' });
  });

  it('[SWA-02] [regression] encode stops before a late rejection and removes its listener', async () => {
    const controller = abortController();
    const { signal } = controller;
    const before = abortListenerCount(signal);
    const answer = deferred<string>();
    const plain = validator<string>((value) => ({ value: String(value) }));
    const paired = codec(plain, async () => answer.promise);
    const reason = { stop: true };
    const seen = await collectUnhandled(async () => {
      const running = run(encode(paired)('in'), {}, { signal });
      const probe = settledProbe(running);
      await flushAll();
      expect(probe.isDone()).toBe(false);
      controller.abort(reason);
      await flushAll();
      expect(probe.isDone()).toBe(true);
      expect(reasonOf(await running)).toBe(reason);
      expect(abortListenerCount(signal)).toBe(before);
      answer.reject(new TypeError('late'));
      await flushAll();
      expect(reasonOf(await running)).toBe(reason);
    });
    expect(seen).toStrictEqual([]);
  });

  it('[SWA-03] race waits for a losing validator and keeps the winner', async () => {
    const { early, outcome } = await observeLoser(race, 'resolve');
    expect(outcome).toStrictEqual({ kind: 'ok', value: 'winner' });
    expect(early).toBe(false);
  });

  it('[SWA-04] all waits for an encoder after caller abort and keeps the reason', async () => {
    const controller = abortController();
    const reason = { stop: true };
    const started = deferred<undefined>();
    const gate = deferred<string>();
    const plain = validator<string>((value) => ({ value: String(value) }));
    const paired = codec(plain, async () => {
      started.resolve(undefined);
      return gate.promise;
    });
    const running = run(all([encode(paired)('in')]), {}, { signal: controller.signal });
    await started.promise;
    controller.abort(reason);
    const early = await doneBeforeRelease(running);
    gate.resolve('late');
    expect(reasonOf(await running)).toBe(reason);
    expect(early).toBe(false);
  });

  it('[SWA-05] scope aborts a decoder on exit and waits for the validator', async () => {
    const { target, started, gate } = pendingDecode();
    const outer = scope<string, ParseError>(
      async (group) => {
        group.spawn(target);
        await started;
        return 'body';
      },
      { onExit: 'abort' },
    );
    const running = run(outer);
    await started;
    const early = await doneBeforeRelease(running);
    gate.resolve({ value: 'late' });
    expect(await running).toStrictEqual({ kind: 'ok', value: 'body' });
    expect(early).toBe(false);
  });

  it('[SWA-06] [regression] timeout without an outer scope returns at the deadline', async () => {
    const { target, started, gate } = pendingDecode();
    const clock = manualClock();
    const running = run(timeout(target, LIMIT_MS), {}, { clock });
    const probe = settledProbe(running);
    await started;
    await clock.advance(LIMIT_MS - 1);
    const before = probe.isDone();
    await clock.advance(1);
    const early = await doneBeforeRelease(running);
    gate.resolve({ value: 'late' });
    expect(before).toBe(false);
    expect(early).toBe(true);
    expect(await running).toStrictEqual({
      kind: 'failure',
      error: new TimeoutLimitError({ ms: LIMIT_MS }),
    });
  });

  it('[SWA-07] any waits for a losing validator even when it rejects late', async () => {
    const { early, outcome } = await observeLoser(any, 'reject');
    expect(outcome).toStrictEqual({ kind: 'ok', value: 'winner' });
    expect(early).toBe(false);
  });

  it('[SWA-08] allSettled waits for the validator on caller abort', async () => {
    const { target, started, gate } = pendingDecode();
    const controller = abortController();
    const reason = { stop: true };
    const running = run(allSettled([target]), {}, { signal: controller.signal });
    await started;
    controller.abort(reason);
    const early = await doneBeforeRelease(running);
    gate.resolve({ value: 'late' });
    expect(reasonOf(await running)).toBe(reason);
    expect(early).toBe(false);
  });

  it('[SWA-09] all waits for the validator after a sibling fails', async () => {
    const { target, started, gate } = pendingDecode();
    const failed = op<{ errors: string }>('sibling')(async (ctx) => {
      await started;
      return ctx.fail('first');
    });
    const running = run(all([target, failed]));
    await started;
    const early = await doneBeforeRelease(running);
    gate.resolve({ value: 'late' });
    expect(await running).toStrictEqual({ kind: 'failure', error: 'first' });
    expect(early).toBe(false);
  });

  it('[SWA-10] abandonAfter bounds the wait for an adopted validator', async () => {
    const { target, started, gate } = pendingDecode();
    const clock = manualClock();
    const outer = scope<string, ParseError>(
      async (group) => {
        group.spawn(target);
        await started;
        return 'body';
      },
      { onExit: 'abort', abandonAfter: LIMIT_MS },
    );
    const running = run(outer, {}, { clock });
    const probe = settledProbe(running);
    await started;
    await clock.advance(LIMIT_MS - 1);
    const before = probe.isDone();
    await clock.advance(1);
    const early = await doneBeforeRelease(running);
    gate.resolve({ value: 'late' });
    expect(before).toBe(false);
    expect(early).toBe(true);
    expect(await running).toStrictEqual({
      kind: 'defect',
      defect: new AbandonedWork({ names: ['airlock'], ms: LIMIT_MS }),
    });
  });
});
