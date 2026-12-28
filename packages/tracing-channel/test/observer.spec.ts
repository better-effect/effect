import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { op, panic, run } from '@better-effect/kernel';
import type { HookFields, Result, RunContext, RunHook } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { afterEach, describe, expect, it } from '@rstest/core';
import { TRACING_CHANNEL_NAME, tracingChannel } from '../src/index.ts';

const HALT = new Error('halt');
const CHANGED = new Error('changed');
const TWICE = new Error('read twice');
const undo: (() => void)[] = [];

type Form = 'getter' | 'proxy';
type Trap = 'aborted' | 'reason' | 'live';
type Turn = 'stable' | 'changing' | 'throwing';
type Next<G, T> = (given: G, fields?: HookFields) => Promise<T>;

const FORMS: readonly Form[] = ['getter', 'proxy'];
const TRAPS: readonly Trap[] = ['aborted', 'reason', 'live'];
const TURNS: readonly Turn[] = ['stable', 'changing', 'throwing'];
const READS_BEFORE_TURN: Readonly<Record<Trap, number>> = { aborted: 2, reason: 2, live: 3 };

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

function removeListeners(): void {
  for (const each of undo.splice(0)) each();
}

function ends(): unknown[] {
  const seen: unknown[] = [];
  listen('asyncEnd', (message) => {
    seen.push(typeof message === 'object' ? { ...message } : message);
  });
  return seen;
}

function causeOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind === 'ok') return outcome.value;
  if (outcome.kind === 'failure') return outcome.error;
  return outcome.kind === 'defect' ? outcome.defect : outcome.reason;
}

function trapped(
  form: Form,
  signal: AbortSignal,
  key: 'aborted' | 'reason',
  read: (real: unknown) => unknown,
): AbortSignal {
  const real = (): unknown => Reflect.get(AbortSignal.prototype, key, signal);
  if (form === 'getter') {
    return Object.defineProperty(signal, key, { get: () => read(real()) });
  }
  return new Proxy(signal, {
    get: (target, name): unknown => {
      if (name === key) return read(real());
      const value: unknown = Reflect.get(target, name, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

async function observedRun(
  form: Form,
  trap: Trap,
  turn: Turn,
  hook: Partial<RunContext>,
): Promise<{ outcome: Result<unknown, unknown>; reads: number }> {
  const controller = cancellation();
  if (trap !== 'live') controller.abort(HALT);
  const key = trap === 'reason' ? 'reason' : 'aborted';
  let reads = 0;
  const signal = trapped(form, controller.signal, key, (real) => {
    reads += 1;
    if (turn === 'stable' || reads <= READS_BEFORE_TURN[trap]) return real;
    if (turn === 'throwing') return panic(TWICE);
    return key === 'reason' ? CHANGED : false;
  });
  const target = op('loadUser')(async () => {
    controller.abort(HALT);
    await Promise.resolve();
    return panic(HALT);
  });
  return { outcome: await run(target, {}, { signal, ...hook }), reads };
}

function onDescriptor<G, T>(next: Next<G, T>, allowed: number): Next<G, T> {
  let reads = 0;
  return new Proxy(next, {
    getOwnPropertyDescriptor: (target, key) => {
      reads += 1;
      return reads > allowed ? panic(TWICE) : Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
}

const FORWARDS = [
  ['original', <G, T>(next: Next<G, T>): Next<G, T> => next],
  ['transparent proxy', <G, T>(next: Next<G, T>): Next<G, T> => new Proxy(next, {})],
  [
    'throwing get',
    <G, T>(next: Next<G, T>): Next<G, T> => new Proxy(next, { get: () => panic(TWICE) }),
  ],
  ['throwing descriptor', <G, T>(next: Next<G, T>): Next<G, T> => onDescriptor(next, 0)],
  ['one-read descriptor', <G, T>(next: Next<G, T>): Next<G, T> => onDescriptor(next, 1)],
  [
    'stable wrapper',
    <G, T>(next: Next<G, T>): Next<G, T> =>
      async (given, fields) =>
        next(given, fields),
  ],
] as const;

function attemptContext(values: readonly number[], hook: Partial<RunContext>) {
  let reads = 0;
  const ctx: RunContext = Object.defineProperty({ ...hook }, 'attempt', {
    get: () => {
      reads += 1;
      return values[reads - 1];
    },
  });
  return { ctx, reads: () => reads };
}

describe('tracing-channel observer', () => {
  afterEach(removeListeners);

  it.each(FORMS)(
    '[TCH-15] the hook leaves the signal reads and the ending as they are (%s)',
    async (form) => {
      const hook = tracingChannel();
      for (const trap of TRAPS) {
        for (const turn of TURNS) {
          const plain = await observedRun(form, trap, turn, {});
          const idle = await observedRun(form, trap, turn, hook);
          const seen = ends();
          const watched = await observedRun(form, trap, turn, hook);
          removeListeners();
          for (const other of [idle, watched]) {
            expect(other.reads).toBe(plain.reads);
            expect(other.outcome.kind).toBe(plain.outcome.kind);
            expect(causeOf(other.outcome)).toBe(causeOf(plain.outcome));
          }
          expect(seen).toHaveLength(1);
          if (turn === 'stable') {
            expect(seen[0]).toStrictEqual({
              name: 'loadUser',
              attempt: 1,
              outcome: 'aborted',
              error: HALT,
            });
          }
        }
      }
    },
  );

  it('[TCH-16] each forwarding form runs the body once with one read of the attempt', async () => {
    const traced = tracingChannel().runHook;
    for (const [form, forward] of FORWARDS) {
      const seen = ends();
      let calls = 0;
      const target = op('loadUser')(async (ctx) => {
        calls += 1;
        return Promise.resolve(ctx.attempt);
      });
      const runHook: RunHook = async (name, deps, ctx, next) =>
        traced(name, deps, ctx, forward(next));
      const { ctx, reads } = attemptContext([3, 7], { runHook });
      expect([form, await run(target, {}, ctx)]).toStrictEqual([form, { kind: 'ok', value: 3 }]);
      expect([form, calls, reads()]).toStrictEqual([form, 1, 1]);
      expect([form, seen]).toStrictEqual([
        form,
        [{ name: 'loadUser', attempt: 3, outcome: 'ok', result: 3 }],
      ]);
      removeListeners();
    }
  });

  it('[TCH-17] two calls that overlap on one context keep their own attempt and result', async () => {
    const hook = tracingChannel();
    const seen = ends();
    const target = op('loadUser')(async (ctx) => {
      await Promise.resolve();
      return ctx.attempt;
    });
    const { ctx } = attemptContext([3, 7], hook);
    await Promise.all([run(target, {}, ctx), run(target, {}, ctx)]);
    expect(seen).toHaveLength(2);
    expect(seen).toEqual(
      expect.arrayContaining([
        { name: 'loadUser', attempt: 3, outcome: 'ok', result: 3 },
        { name: 'loadUser', attempt: 7, outcome: 'ok', result: 7 },
      ]),
    );
  });

  it('[TCH-18] a subscriber that freezes the start event does not change the run', async () => {
    const hook = tracingChannel();
    listen('start', (message) => {
      Object.freeze(message);
    });
    const seen = ends();
    const target = op('loadUser')(async () => Promise.resolve(7));
    expect(await run(target, {}, hook)).toStrictEqual({ kind: 'ok', value: 7 });
    expect(seen).toStrictEqual([{ name: 'loadUser', attempt: 1, outcome: 'ok', result: 7 }]);
  });
});
