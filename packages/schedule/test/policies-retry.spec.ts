import { op, run } from '@better-effect/core';
import type { Policy } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { exponential, jitter, maxElapsed, retry } from '../src/index.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { failWith, scripted, throwNow } from './support/ops.ts';
import { fail } from './support/retry.ts';
import type { Fail } from './support/retry.ts';

function clock() {
  let now = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    clock: {
      now: () => now,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        now += ms;
        await Promise.resolve();
      },
    },
  };
}

describe('schedule/policy retry integration', () => {
  it('[SPOL-08] retry sleeps for exponential and jittered policy waits', async () => {
    let runs = 0;
    const alwaysFails = op<{ errors: Fail }>('alwaysFails')((ctx) => {
      runs += 1;
      return ctx.fail(fail(runs));
    });
    const first = clock();
    const outcome = await run(
      retry(alwaysFails, { times: 3, policy: exponential({ base: 100 }) }),
      {},
      { clock: first.clock },
    );
    expect(first.sleeps).toStrictEqual([100, 200, 400]);
    expect(outcome).toStrictEqual({ kind: 'failure', error: fail(4) });

    runs = 0;
    const second = clock();
    const jittered = await run(
      retry(alwaysFails, { times: 3, policy: jitter(exponential({ base: 100 })) }),
      {},
      { clock: second.clock, random: () => 0.5 },
    );
    expect(second.sleeps).toStrictEqual([50, 100, 200]);
    expect(jittered).toStrictEqual({ kind: 'failure', error: fail(4) });
  });

  it('[SPOL-09] elapsed policy stops after its inclusive limit [B-Schedule-coreconc03-06]', async () => {
    let runs = 0;
    const alwaysFails = op<{ errors: Fail }>('alwaysFails')((ctx) => {
      runs += 1;
      return ctx.fail(fail(runs));
    });
    const first = clock();
    const outcome = await run(
      retry(alwaysFails, { policy: maxElapsed(() => 500, 1000) }),
      {},
      { clock: first.clock },
    );
    expect(first.sleeps).toStrictEqual([500, 500, 500]);
    expect(runs).toBe(4);
    expect(outcome).toStrictEqual({ kind: 'failure', error: fail(4) });

    runs = 0;
    const limited = clock();
    const limitedOutcome = await run(
      retry(alwaysFails, { times: 1, policy: maxElapsed(() => 500, 1000) }),
      {},
      { clock: limited.clock },
    );
    expect(runs).toBe(2);
    expect(limitedOutcome).toStrictEqual({ kind: 'failure', error: fail(2) });
  });

  it('[SPOL-10] a throwing wrapped policy remains a defect with its thrown value', async () => {
    const boom = new Error('policy failed');
    const target = op<{ errors: Fail }>('target')((ctx) => ctx.fail(fail(1)));
    for (const policy of [
      jitter(() => {
        return throwNow(boom);
      }),
      maxElapsed(() => {
        return throwNow(boom);
      }, 100),
    ]) {
      const outcome = await run(retry(target, { times: 3, policy }));
      expect(outcome).toStrictEqual({ kind: 'defect', defect: boom });
    }
  });

  it('[SPOL-11] policy wrappers retain typed failures and reject invalid options', async () => {
    interface Transient {
      readonly name: 'Transient';
    }
    interface Permanent {
      readonly name: 'Permanent';
    }
    type ChargeError = Transient | Permanent;
    const custom: Policy<ChargeError> = (info) =>
      info.error?.name === 'Transient' ? 0 : undefined;
    const transient = { name: 'Transient' } as const;
    const permanent = { name: 'Permanent' } as const;
    const passing = scripted<never, ChargeError>(() => failWith(transient));
    const first = clock();
    const retried = await run(
      retry(passing.op, {
        times: 3,
        policy: jitter(exponential({ base: 100 })),
        retryOnError: 'Transient',
      }),
      {},
      { clock: first.clock, random: () => 0.5 },
    );
    expect(passing.runs()).toBe(4);
    expect(retried).toStrictEqual({ kind: 'failure', error: transient });

    const lasting = scripted<never, ChargeError>(() => failWith(permanent));
    const second = await run(
      retry(lasting.op, { policy: maxElapsed(custom, 30_000) }),
      {},
      { clock: clock().clock },
    );
    expect(lasting.runs()).toBe(1);
    expect(second).toStrictEqual({ kind: 'failure', error: permanent });
    expectType<Policy<ChargeError>>()(jitter(custom));
    expectType<Policy<ChargeError>>()(maxElapsed(custom, 1));
    const plain: Policy = maxElapsed(jitter(exponential({ base: 250, maxDelay: 10_000 })), 60_000);
    expect(typeof plain).toBe('function');
    typeOnly(() => {
      // @ts-expect-error -- exponential requires a base
      exponential({});
      // @ts-expect-error -- the retry count is `times`, not `max`
      exponential({ base: 100, max: 5 });
      // @ts-expect-error -- a jitter range requires both bounds
      jitter(custom, { min: 0.8 });
    });
  });
});
