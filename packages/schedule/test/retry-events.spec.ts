import process from 'node:process';
import { DEFAULT_CLOCK, op, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { isFunction } from '@better-effect/kernel/guards';
import { fakeClock } from '@better-effect/test';
import type { FakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import type { AttemptEvent, AttemptPosition, RetryOptions } from '../src/index.ts';
import {
  blow,
  driven,
  failWith,
  flush,
  scripted,
  sequence,
  succeed,
  throwNow,
} from './support/ops.ts';
import { abortable } from './support/retry.ts';

const DRIVE_STEP = 50;
const PAST_AIRLOCK_BACKOFF = 150;
const POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';

interface Trouble {
  readonly name: 'Trouble';
  readonly n: number;
  readonly retryAfter?: number;
}
type Event = AttemptEvent<string, Trouble>;
type Options = RetryOptions<string, Trouble>;
type LooseHook = (event: Event) => unknown;

function isPendingMethod(value: unknown): value is () => unknown {
  return isFunction(value);
}

function pendingOf(clock: { readonly pending: unknown }): unknown {
  const pending = clock.pending;
  return isPendingMethod(pending) ? pending() : pending;
}

function trouble(n: number): Trouble {
  return { name: 'Trouble', n };
}

function transientError(message: string): Error {
  return Object.assign(new Error(message), { transient: true });
}

function positionOf(attempt: number): AttemptPosition {
  return { attempt, step: 0, stepAttempt: attempt };
}

function started(attempt: number): Event {
  return { kind: 'start', position: positionOf(attempt) };
}

function failed(attempt: number, delay: number | undefined, duration = 0): Event {
  return {
    kind: 'failure',
    position: positionOf(attempt),
    error: trouble(attempt),
    duration,
    delay,
  };
}

function succeeded(attempt: number, value: string, delay: number | undefined): Event {
  return { kind: 'ok', position: positionOf(attempt), value, duration: 0, delay };
}

function recorder() {
  const events: Event[] = [];
  return {
    events,
    hook: (event: Event): void => {
      events.push(event);
    },
  };
}

async function outcomeOf(
  target: Op<string, Trouble>,
  options: Options,
  clock: FakeClock = fakeClock(),
): Promise<Result<string, Trouble>> {
  return driven(clock, run(retry(target, options), {}, { clock }), DRIVE_STEP);
}

function alwaysFailing() {
  return scripted<string, Trouble>((n) => failWith(trouble(n)));
}

async function observedWith(after: LooseHook) {
  const log = recorder();
  const hook: LooseHook = (event) => {
    log.hook(event);
    return after(event);
  };
  const target = scripted<string, Trouble>(sequence([failWith(trouble(1)), succeed('done')]));
  const clock = fakeClock();
  const outcome = await outcomeOf(target.op, { times: 1, delay: 100, onAttempt: hook }, clock);
  await DEFAULT_CLOCK.sleep(PAST_AIRLOCK_BACKOFF);
  return { outcome, events: log.events, runs: target.runs(), time: clock.now() };
}

describe('schedule/retry events', () => {
  it('[AE-01] each run of a failing op gives one start and one failure with the wait that follows', async () => {
    const log = recorder();
    const outcome = await outcomeOf(alwaysFailing().op, {
      times: 2,
      delay: 100,
      onAttempt: log.hook,
    });
    expect(log.events).toStrictEqual([
      started(1),
      failed(1, 100),
      started(2),
      failed(2, 100),
      started(3),
      failed(3, undefined),
    ]);
    expect(outcome).toStrictEqual({ kind: 'failure', error: trouble(3) });
  });

  it('[AE-02] a value gives an ok event, with a delay only when retryIf asks for another run', async () => {
    const once = recorder();
    const single = scripted<string, Trouble>(() => succeed('done'));
    await outcomeOf(single.op, { times: 1, onAttempt: once.hook });
    expect(once.events).toStrictEqual([started(1), succeeded(1, 'done', undefined)]);

    const twice = recorder();
    const values = scripted<string, Trouble>(sequence([succeed('first'), succeed('second')]));
    await outcomeOf(values.op, {
      times: 1,
      delay: 30,
      retryIf: (value) => value === 'first',
      onAttempt: twice.hook,
    });
    expect(twice.events).toStrictEqual([
      started(1),
      succeeded(1, 'first', 30),
      started(2),
      succeeded(2, 'second', undefined),
    ]);
  });

  it('[AE-03] the delay of an end event is the wait that retry sleeps, hint included', async () => {
    const log = recorder();
    const clock = fakeClock();
    const hinted: Trouble = { ...trouble(1), retryAfter: 400 };
    const target = scripted<string, Trouble>(sequence([failWith(hinted), succeed('done')]));
    const options: Options = { times: 1, policy: () => 250, onAttempt: log.hook };
    const pending = run(retry(target.op, options), {}, { clock });
    await flush();
    const waits = pendingOf(clock);
    await driven(clock, pending, DRIVE_STEP);
    expect(log.events[1]).toStrictEqual({
      kind: 'failure',
      position: positionOf(1),
      error: hinted,
      duration: 0,
      delay: 400,
    });
    expect(waits).toStrictEqual([400]);
  });

  it('[AE-04] duration is the time of the run on its clock and never negative', async () => {
    const log = recorder();
    const clock = fakeClock();
    const slow = scripted<string, Trouble>(() => failWith(trouble(1), 40));
    const pending = run(retry(slow.op, { times: 0, onAttempt: log.hook }), {}, { clock });
    await flush();
    await clock.advance(40);
    await pending;
    expect(log.events).toStrictEqual([started(1), failed(1, undefined, 40)]);

    const backwards = recorder();
    const reversed = fakeClock({ now: 1_000 });
    const rewinding = op<{ errors: Trouble }>('rewinding')(async (ctx): Promise<string> => {
      await reversed.setTime(500);
      return ctx.fail(trouble(1));
    });
    await outcomeOf(rewinding, { times: 0, onAttempt: backwards.hook }, reversed);
    expect(backwards.events).toStrictEqual([started(1), failed(1, undefined, 0)]);

    const patient = recorder();
    const deciding = fakeClock();
    const valued = scripted<string, Trouble>(() => succeed('done'));
    const slowDecision: Options = {
      times: 1,
      retryIf: async () => {
        await deciding.sleep(70);
        return false;
      },
      onAttempt: patient.hook,
    };
    await outcomeOf(valued.op, slowDecision, deciding);
    expect(patient.events).toStrictEqual([started(1), succeeded(1, 'done', undefined)]);
  });

  it('[AE-05] an op that throws gives one defect event before the retry ends with that defect', async () => {
    const boom = new Error('boom');
    const log = recorder();
    const crashing = scripted<string, Trouble>(() => blow(boom));
    const outcome = await outcomeOf(crashing.op, { times: 3, onAttempt: log.hook });
    expect(log.events).toStrictEqual([
      started(1),
      { kind: 'defect', position: positionOf(1), defect: boom, duration: 0 },
    ]);
    expect(outcome).toStrictEqual({ kind: 'defect', defect: boom });
    expect(crashing.runs()).toBe(1);

    const cleanup = new Error('cleanup failed');
    const order: unknown[] = [];
    const leaky = op<{ errors: Trouble }>('leaky')(async (ctx): Promise<string> => {
      order.push('body');
      try {
        await flush();
        return ctx.fail(trouble(1));
      } finally {
        throwNow(cleanup);
      }
    });
    const watched: Options = {
      times: 3,
      onAttempt: (event) => {
        order.push(event.kind === 'defect' ? event.defect : event.kind);
      },
    };
    const clock = fakeClock();
    const settling = async (): Promise<Result<string, Trouble>> => {
      const ended = await run(retry(leaky, watched), {}, { clock });
      order.push('settled');
      return ended;
    };
    const second = await driven(clock, settling(), DRIVE_STEP);
    expect(order).toStrictEqual(['start', 'body', cleanup, 'settled']);
    expect(second).toStrictEqual({ kind: 'defect', defect: cleanup, errors: [trouble(1)] });
  });

  it('[AE-06] an abort gives one aborted event in a run and no event in a wait', async () => {
    const log = recorder();
    const clock = fakeClock();
    const waiting = scripted<string, Trouble>(() => succeed('late', 60_000));
    const host = abortable(retry(waiting.op, { times: 3, onAttempt: log.hook }), clock);
    const pending = host.start();
    await flush();
    host.abort('stop');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(log.events).toStrictEqual([
      started(1),
      { kind: 'aborted', position: positionOf(1), reason: 'stop', duration: 0 },
    ]);

    const between = recorder();
    const options: Options = { times: 3, delay: 1_000, onAttempt: between.hook };
    const sleeping = abortable(retry(alwaysFailing().op, options), fakeClock());
    const asleep = sleeping.start();
    await flush();
    const beforeAbort = [...between.events];
    sleeping.abort('halt');
    expect(await asleep).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(beforeAbort).toStrictEqual([started(1), failed(1, 1_000)]);
    expect(between.events).toStrictEqual(beforeAbort);
  });

  it('[AE-07] a hook that throws, rejects or never settles changes nothing and gets each event once', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const broken = transientError('hook broke');
      const quiet = await observedWith(() => undefined);
      expect(quiet.events).toStrictEqual([
        started(1),
        failed(1, 100),
        started(2),
        succeeded(2, 'done', undefined),
      ]);
      expect(await observedWith(() => throwNow(broken))).toStrictEqual(quiet);
      expect(await observedWith(async () => Promise.reject(broken))).toStrictEqual(quiet);
      const { promise: never } = Promise.withResolvers<undefined>();
      expect(await observedWith(async () => never)).toStrictEqual(quiet);
      expect(unhandled).toStrictEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('[AE-08] the last end event has no delay when the filter, the policy or times ends the retry', async () => {
    const endings: readonly Options[] = [
      { times: 3, delay: 100, retryOnError: () => false },
      { times: 3, policy: () => undefined },
      { times: 0, delay: 100 },
    ];
    for (const options of endings) {
      const log = recorder();
      await outcomeOf(alwaysFailing().op, { ...options, onAttempt: log.hook });
      expect(log.events).toStrictEqual([started(1), failed(1, undefined)]);
    }
  });

  it('[AE-09] a decision that throws keeps the one end event and stays the defect of the retry', async () => {
    const broken = transientError('policy broke');
    let asked = 0;
    const thrown = recorder();
    const policy = (): number => {
      asked += 1;
      return throwNow(broken);
    };
    const first = await outcomeOf(alwaysFailing().op, { times: 3, policy, onAttempt: thrown.hook });
    expect(thrown.events).toStrictEqual([started(1), failed(1, undefined)]);
    expect(first.kind === 'defect' && first.defect).toBe(broken);
    expect(asked).toBe(1);

    const invalid = recorder();
    const options: Options = { times: 3, policy: () => -1, onAttempt: invalid.hook };
    const second = await outcomeOf(alwaysFailing().op, options);
    expect(invalid.events).toStrictEqual([started(1), failed(1, undefined)]);
    expect(second).toStrictEqual({ kind: 'defect', defect: new RangeError(POLICY_RESULT_MESSAGE) });

    const picky = recorder();
    const valued = scripted<string, Trouble>(() => succeed('done'));
    const third = await outcomeOf(valued.op, {
      times: 3,
      retryIf: () => throwNow(broken),
      onAttempt: picky.hook,
    });
    expect(picky.events).toStrictEqual([started(1), succeeded(1, 'done', undefined)]);
    expect(third.kind === 'defect' && third.defect).toBe(broken);
  });
});
