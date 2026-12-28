import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { asResult, NamedError, ok, op, panic, run, settleSync } from '@better-effect/kernel';
import type { Op, RunContext } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import type { Cancellation } from '@better-effect/kernel/internal';
import { afterEach, describe, expect, it } from '@rstest/core';
import { TRACING_CHANNEL_NAME, tracingChannel } from '../src/index.ts';
import type { TracingChannelContext } from '../src/index.ts';

class NotFound extends NamedError('NotFound') {}

const EVENTS: readonly string[] = ['start', 'end', 'asyncStart', 'asyncEnd', 'error'];
const undo: (() => void)[] = [];
const failure = new NotFound();
const boom = new Error('boom');

interface Seen {
  readonly event: string;
  readonly context: Partial<TracingChannelContext>;
}

function listen(event: string, onEvent: (message: unknown) => void): void {
  const name = `tracing:${TRACING_CHANNEL_NAME}:${event}`;
  const listener = (message: unknown): void => {
    onEvent(message);
  };
  subscribe(name, listener);
  undo.push(() => {
    unsubscribe(name, listener);
  });
}

function record(events: readonly string[] = EVENTS): Seen[] {
  const seen: Seen[] = [];
  for (const event of events) {
    listen(event, (message) => {
      seen.push({ event, context: typeof message === 'object' ? { ...message } : {} });
    });
  }
  return seen;
}

function timeline(seen: readonly Seen[]): string[] {
  return seen.map(({ event, context }) =>
    [event, context.name, context.outcome].filter((part) => part !== undefined).join(':'),
  );
}

function abortingThen(controller: Cancellation, end: 'fail' | 'throw'): Op<never, NotFound> {
  return op<{ errors: NotFound }>('loadUser')(async (ctx) => {
    controller.abort('halt');
    await Promise.resolve();
    return end === 'fail' ? ctx.fail(failure) : panic(boom);
  });
}

async function endings(end: 'fail' | 'throw', hook: Partial<RunContext>): Promise<unknown[]> {
  const plain = cancellation();
  const wrapped = cancellation();
  return [
    await run(abortingThen(plain, end), {}, { signal: plain.signal, ...hook }),
    await run(asResult(abortingThen(wrapped, end)), {}, { signal: wrapped.signal, ...hook }),
  ];
}

function secondAfterFailure(
  first: Op<never, NotFound>,
  second: Op<never, NotFound>,
): Op<never, NotFound> {
  return async (deps, ctx) => {
    const tried = await first(deps, ctx);
    return tried.kind === 'failure' ? second(deps, ctx) : tried;
  };
}

async function lostInSecond(hook: Partial<RunContext>): Promise<unknown> {
  const first = op<{ errors: NotFound }>('first')(async (ctx) => {
    await Promise.resolve();
    return ctx.fail(failure);
  });
  const second = op<{ errors: NotFound }>('second')(async (ctx) => {
    settleSync(() => ctx.fail(failure));
    await Promise.resolve();
    return panic(new RangeError('second'));
  });
  const parent = op<{ errors: NotFound }>('parent')(async (ctx) =>
    ctx.use(secondAfterFailure(first, second)),
  );
  return run(parent, {}, hook);
}

describe('tracing-channel', () => {
  afterEach(() => {
    for (const each of undo.splice(0)) each();
  });

  it('[TCH-01] an op that ends ok publishes start, end, asyncStart and asyncEnd in order', async () => {
    const seen = record();
    const outcome = await run(
      op('loadUser')(async () => Promise.resolve(7)),
      {},
      tracingChannel(),
    );
    expect(outcome).toStrictEqual({ kind: 'ok', value: 7 });
    const ended = { name: 'loadUser', attempt: 1, outcome: 'ok', result: 7 };
    expect(seen).toStrictEqual([
      { event: 'start', context: { name: 'loadUser', attempt: 1 } },
      { event: 'end', context: { name: 'loadUser', attempt: 1 } },
      { event: 'asyncStart', context: ended },
      { event: 'asyncEnd', context: ended },
    ]);
  });

  it('[TCH-02] a typed failure publishes error once, before asyncStart, with the same value', async () => {
    const seen = record();
    const target = op<{ errors: NotFound }>('loadUser')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    const outcome = await run(target, {}, tracingChannel());
    expect(outcome).toStrictEqual({ kind: 'failure', error: failure });
    expect(timeline(seen)).toStrictEqual([
      'start:loadUser',
      'end:loadUser',
      'error:loadUser:failure',
      'asyncStart:loadUser:failure',
      'asyncEnd:loadUser:failure',
    ]);
    expect(seen[2]?.context.error).toBe(failure);
  });

  it('[TCH-03] a defect publishes error once, before asyncStart, with the same value', async () => {
    const seen = record();
    const target = op('loadUser')(async () => {
      await Promise.resolve();
      return panic(boom);
    });
    const outcome = await run(target, {}, tracingChannel());
    expect(outcome).toStrictEqual({ kind: 'defect', defect: boom });
    expect(timeline(seen)).toStrictEqual([
      'start:loadUser',
      'end:loadUser',
      'error:loadUser:defect',
      'asyncStart:loadUser:defect',
      'asyncEnd:loadUser:defect',
    ]);
    expect(seen[2]?.context.error).toBe(boom);
  });

  it('[TCH-04] an aborted op publishes the outcome aborted and the abort reason', async () => {
    const seen = record();
    const reason = new Error('stopped');
    const target = op('loadUser')(async () => Promise.resolve(1));
    const ctx = { signal: AbortSignal.abort(reason), ...tracingChannel() };
    expect(await run(target, {}, ctx)).toStrictEqual({ kind: 'aborted', reason });
    expect(timeline(seen)).toStrictEqual([
      'start:loadUser',
      'end:loadUser',
      'error:loadUser:aborted',
      'asyncStart:loadUser:aborted',
      'asyncEnd:loadUser:aborted',
    ]);
    expect(seen.at(-1)?.context.error).toBe(reason);
  });

  it('[TCH-05] a sub-op publishes its own events and ends before its parent', async () => {
    const seen = record(['start', 'asyncEnd']);
    const child = op('child')(async () => Promise.resolve(1));
    await run(
      op('parent')(async (ctx) => ctx.use(child)),
      {},
      tracingChannel(),
    );
    expect(timeline(seen)).toStrictEqual([
      'start:parent',
      'start:child',
      'asyncEnd:child:ok',
      'asyncEnd:parent:ok',
    ]);
  });

  it('[TCH-06] with no subscriber the hook reads nothing from the context', async () => {
    let reads = 0;
    const ctx: RunContext = {
      get attempt() {
        reads += 1;
        return 3;
      },
    };
    const given = ok(1);
    const { runHook } = tracingChannel();
    const call = async (): Promise<unknown> =>
      runHook('loadUser', {}, ctx, async () => {
        await Promise.resolve();
        return given;
      });
    expect(await call()).toBe(given);
    expect(reads).toBe(0);
    const seen = record(['start']);
    expect(await call()).toBe(given);
    expect(reads).toBe(1);
    expect(seen).toStrictEqual([{ event: 'start', context: { name: 'loadUser', attempt: 3 } }]);
  });

  it('[TCH-07] the events hold the name, the attempt, the outcome and the result, never the deps', async () => {
    const seen = record();
    const target = op<{ deps: { secret: string } }>('loadUser')(async () => Promise.resolve(5));
    await run(target, { secret: 'hidden' }, { attempt: 2, ...tracingChannel() });
    const ended = { name: 'loadUser', attempt: 2, outcome: 'ok', result: 5 };
    expect(seen).toStrictEqual([
      { event: 'start', context: { name: 'loadUser', attempt: 2 } },
      { event: 'end', context: { name: 'loadUser', attempt: 2 } },
      { event: 'asyncStart', context: ended },
      { event: 'asyncEnd', context: ended },
    ]);
  });

  it('[TCH-08] a subscriber of error alone gets the failure', async () => {
    const seen = record(['error']);
    const target = op<{ errors: NotFound }>('loadUser')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    await run(target, {}, tracingChannel());
    expect(timeline(seen)).toStrictEqual(['error:loadUser:failure']);
    expect(seen[0]?.context.error).toBe(failure);
  });

  it('[TCH-09] an op that ends after an abort has the same result with the hook', async () => {
    const seen = record(['asyncEnd']);
    expect(await endings('fail', tracingChannel())).toStrictEqual(await endings('fail', {}));
    expect(await endings('throw', tracingChannel())).toStrictEqual(await endings('throw', {}));
    expect(timeline(seen)).toStrictEqual([
      'asyncEnd:loadUser:failure',
      'asyncEnd:loadUser:failure',
      'asyncEnd:loadUser:defect',
      'asyncEnd:loadUser:defect',
    ]);
  });

  it('[TCH-10] two ops on one context keep the lost errors with the hook', async () => {
    const seen = record(['asyncEnd']);
    const expected = { kind: 'defect', defect: new RangeError('second'), errors: [failure] };
    expect(await lostInSecond({})).toStrictEqual(expected);
    expect(await lostInSecond(tracingChannel())).toStrictEqual(expected);
    expect(timeline(seen)).toStrictEqual([
      'asyncEnd:first:failure',
      'asyncEnd:second:defect',
      'asyncEnd:parent:defect',
    ]);
  });

  it('[TCH-11] a sub-op that rejects with the abort reason is aborted, as its parent', async () => {
    const seen = record(['asyncEnd']);
    const controller = cancellation();
    const reason = new Error('halt');
    const child = op('child')(async () => {
      controller.abort(reason);
      await Promise.resolve();
      return panic(reason);
    });
    const parent = op('parent')(async (ctx) => ctx.use(child));
    const ctx = { signal: controller.signal, ...tracingChannel() };
    expect(await run(parent, {}, ctx)).toStrictEqual({ kind: 'aborted', reason });
    expect(timeline(seen)).toStrictEqual(['asyncEnd:child:aborted', 'asyncEnd:parent:aborted']);
  });
});
