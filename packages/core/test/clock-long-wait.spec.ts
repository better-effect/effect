import { afterEach, describe, expect, it } from '@rstest/core';
import { restOfWait } from '../../kernel/src/internal/context.ts';
import { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { op } from '../../kernel/src/op.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { timeout } from '../src/timeout.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { controlledHost, drain } from '../../kernel/test/support/controlled-host.ts';
import type { Host } from '../../kernel/test/support/controlled-host.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, untilAborted } from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { watch } from './support/started.ts';

const LIMIT = 2_147_483_647;
const LATE = 60_000;

const installed: Host[] = [];

function useHost(): Host {
  const host = controlledHost();
  installed.push(host);
  return host;
}

afterEach(() => {
  for (const host of installed.splice(0)) host.restore();
});

interface Running<A, E> {
  readonly pending: Promise<Result<A, E>>;
  readonly isDone: () => boolean;
}

async function started<A, E>(target: Op<A, E>, signal?: AbortSignal): Promise<Running<A, E>> {
  const pending = early(run(target, {}, signal === undefined ? undefined : { signal }));
  const { isDone } = watch(pending);
  await drain();
  return { pending, isDone };
}

function sleeping(ms: number): Op<string> {
  return op('long-wait-sleep')(async (ctx) => {
    await ctx.sleep(ms);
    return 'woke';
  });
}

interface Waiting {
  readonly target: Op<never>;
  isAborted: () => boolean;
}

function waitingForAbort(): Waiting {
  let seen: AbortSignal | undefined;
  const target = op('long-wait-abort')<never>(async (ctx) => {
    seen = ctx.signal;
    return untilAborted(ctx.signal);
  });
  return { target, isAborted: () => seen?.aborted === true };
}

const WOKE = { kind: 'ok', value: 'woke' };

function expectTimeout(result: Result<unknown, unknown>): void {
  expect(result.kind).toBe('failure');
  expect(result.kind === 'failure' ? result.error : undefined).toBeInstanceOf(TimeoutLimitError);
}

describe('core/clock-long-wait', () => {
  it('[LW-01] a wait one millisecond above the limit takes two timers', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT + 1));
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, 1]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
    expect(host.live()).toBe(0);
  });

  it('[LW-02] the parts of a long wait run one after the other', async () => {
    const host = useHost();
    const sleep = await started(sleeping(2 * LIMIT + 5));
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT, 5]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);

    const before = host.timers.length;
    const fraction = await started(sleeping(LIMIT + 0.5));
    await host.fireOnTime();
    expect(host.delays().slice(before)).toStrictEqual([LIMIT, 1]);
    await host.fireOnTime();
    expect(await fraction.pending).toMatchObject(WOKE);
  });

  it('[LW-03] [regression] a wait of exactly the limit takes one timer', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT));
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
    expect(host.timers).toHaveLength(1);
  });

  for (const ms of [0, -5, Number.NaN, 250]) {
    it(`[LW-04] [regression] a wait of ${String(ms)} reaches the host as given`, async () => {
      const host = useHost();
      const sleep = await started(sleeping(ms));
      expect(host.delays()).toStrictEqual([ms]);
      await host.fireOnTime();
      expect(await sleep.pending).toMatchObject(WOKE);
      expect(host.timers).toHaveLength(1);
    });
  }

  for (const ms of [Number.POSITIVE_INFINITY, Number.MAX_VALUE]) {
    it(`[LW-05] a wait of ${String(ms)} lasts until its signal aborts`, async () => {
      const host = useHost();
      const controller = abortController();
      const sleep = await started(sleeping(ms), controller.signal);
      const listening = abortListenerCount(controller.signal);
      expect(listening).toBeGreaterThan(0);
      for (let part = 1; part <= 3; part += 1) {
        await host.fireOnTime();
        expect(abortListenerCount(controller.signal)).toBe(listening);
      }
      expect(sleep.isDone()).toBe(false);
      expect(host.delays()).toStrictEqual([LIMIT, LIMIT, LIMIT, LIMIT]);
      controller.abort('halt');
      await drain();
      expect(await sleep.pending).toMatchObject({ kind: 'aborted', reason: 'halt' });
      expect(host.timers.at(-1)?.state).toBe('cleared');
      expect(host.live()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    });
  }

  it('[LW-06] an abort during a later part ends the wait', async () => {
    const host = useHost();
    const controller = abortController();
    const sleep = await started(sleeping(2 * LIMIT + 5), controller.signal);
    const listening = abortListenerCount(controller.signal);
    expect(listening).toBeGreaterThan(0);
    await host.fireOnTime();
    expect(abortListenerCount(controller.signal)).toBe(listening);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT]);
    controller.abort('halt');
    await drain();
    expect(await sleep.pending).toMatchObject({ kind: 'aborted', reason: 'halt' });
    expect(host.timers.at(-1)?.state).toBe('cleared');
    expect(host.timers).toHaveLength(2);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[LW-07] [regression] a long wait on an aborted signal arms no timer', async () => {
    const host = useHost();
    const controller = abortController();
    controller.abort('halt');
    const refused = op('long-wait-refused')(async (ctx) =>
      rejectionOf(ctx.sleep(LIMIT + 1, { signal: controller.signal })),
    );
    const sleep = await started(refused);
    expect(await sleep.pending).toMatchObject({ kind: 'ok', value: 'halt' });
    expect(host.timers).toHaveLength(0);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[LW-08] a deadline above the limit is not reached by the first timer', async () => {
    const host = useHost();
    const waiting = waitingForAbort();
    const deadline = await started(timeout(waiting.target, LIMIT + 10));
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    expect(waiting.isAborted()).toBe(false);
    expect(deadline.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, 10]);
    await host.fireOnTime();
    expect(waiting.isAborted()).toBe(true);
    expectTimeout(await deadline.pending);
  });

  it('[LW-09] a late timer ends a wait whose end has passed', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT + 10));
    await host.fireAt(LIMIT + LATE);
    expect(sleep.isDone()).toBe(true);
    expect(await sleep.pending).toMatchObject(WOKE);
    expect(host.delays()).toStrictEqual([LIMIT]);
  });

  it('[LW-09] a late timer orders only what is left', async () => {
    const host = useHost();
    const sleep = await started(sleeping(2 * LIMIT));
    await host.fireAt(LIMIT + 100);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT - 100]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
  });

  it('[LW-09] a late timer ends a deadline that has passed', async () => {
    const host = useHost();
    const deadline = await started(timeout(waitingForAbort().target, LIMIT + 10));
    await host.fireAt(LIMIT + LATE);
    expect(deadline.isDone()).toBe(true);
    expectTimeout(await deadline.pending);
    expect(host.delays()).toStrictEqual([LIMIT]);
  });

  it('[LW-10] an early timer does not end the wait early', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT + 1));
    await host.fireAt(LIMIT - 0.5);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, 2]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
  });

  const restRows: readonly (readonly [string, number, number, bigint])[] = [
    ['L + 0.5', LIMIT + 0.5, 0, BigInt(LIMIT) + 1n],
    ['L + 1', LIMIT + 1, LIMIT - 0.5, 2n],
    ['L + 10', LIMIT + 10, LIMIT + LATE, -59_990n],
    ['2 ** 54', 2 ** 54, LIMIT, 2n ** 54n - BigInt(LIMIT)],
    ['Number.MAX_VALUE', Number.MAX_VALUE, LIMIT, BigInt(Number.MAX_VALUE) - BigInt(LIMIT)],
  ];
  for (const [name, ms, elapsed, rest] of restRows) {
    it(`[LW-11] the rest of a wait of ${name} is exact`, () => {
      expect(restOfWait(ms, elapsed)).toBe(rest);
    });
  }
});
