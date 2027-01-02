import { describe, expect, it } from '@rstest/core';
import { ENDING_SINK, reportEnding, withSink } from '../src/internal/ending.ts';
import type { EndingSink } from '../src/internal/ending.ts';
import type { RunContext } from '../src/types.ts';
import { unreachable } from '../src/unreachable.ts';

const ENDING_STATE = Symbol.for('@better-effect/kernel/ending-state');

function received(sinks: readonly EndingSink[], value: unknown): readonly boolean[] {
  return sinks.map((sink) => sink.find(value) !== undefined);
}

function contextOf(value: unknown): RunContext {
  if (typeof value === 'object' && value !== null) return value;
  return unreachable('expected a context object');
}

describe('kernel/ending-state', () => {
  it('[MW-04] [regression] sinks on one context share reports and keep the sink property shape', () => {
    const ctx: RunContext = {};
    const first = withSink(ctx);
    const before = Reflect.ownKeys(ctx);
    const descriptorBefore = Object.getOwnPropertyDescriptor(ctx, ENDING_SINK);
    const second = withSink(ctx);
    const value = {};
    reportEnding(ctx, { kind: 'failure', value, errors: [] });
    const descriptorAfter = Object.getOwnPropertyDescriptor(ctx, ENDING_SINK);
    expect(received([first, second], value)).toStrictEqual([true, true]);
    expect(Reflect.ownKeys(ctx)).toStrictEqual(before);
    expect(descriptorAfter).toMatchObject({
      configurable: descriptorBefore?.configurable,
      enumerable: descriptorBefore?.enumerable,
      writable: descriptorBefore?.writable,
    });
  });

  it('[MW-04] [regression] a spread copy receives reports through its own sink', () => {
    const ctx: RunContext = {};
    const first = withSink(ctx);
    const copy: RunContext = { ...ctx };
    const second = withSink(copy);
    const value = {};
    reportEnding(copy, { kind: 'failure', value, errors: [] });
    expect(received([first, second], value)).toStrictEqual([false, true]);
  });

  it('[MW-04] a descriptor copy receives reports through its own sink', () => {
    const ctx: RunContext = {};
    const first = withSink(ctx);
    const copy: RunContext = Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx));
    const second = withSink(copy);
    const value = {};
    reportEnding(copy, { kind: 'failure', value, errors: [] });
    expect(received([first, second], value)).toStrictEqual([false, true]);
  });

  it('[MW-04] [regression] an object child receives reports through its own sink', () => {
    const ctx: RunContext = {};
    const first = withSink(ctx);
    const child = contextOf(Object.create(ctx));
    const second = withSink(child);
    const value = {};
    reportEnding(child, { kind: 'failure', value, errors: [] });
    expect(received([first, second], value)).toStrictEqual([false, true]);
  });

  it('[MW-04] [regression] a spread context without a sink still reaches its parent sink', () => {
    const ctx: RunContext = {};
    const sink = withSink(ctx);
    const copy: RunContext = { ...ctx };
    const value = {};
    reportEnding(copy, { kind: 'failure', value, errors: [] });
    expect(sink.find(value)).toBeDefined();
  });

  it('[MW-04] [regression] a frozen context gives its sink a copy without changing the context', () => {
    const ctx: RunContext = Object.freeze({});
    const sink = withSink(ctx);
    expect(sink.ctx).not.toBe(ctx);
    expect(Reflect.ownKeys(ctx)).toStrictEqual([]);
  });

  it('[MW-04] attaching through a proxy does not run its get trap', () => {
    let reads = 0;
    const ctx = new Proxy<RunContext>(
      {},
      {
        get: () => {
          reads += 1;
          return unreachable();
        },
      },
    );
    const first = withSink(ctx);
    const second = withSink(ctx);
    expect(first.ctx).toBe(ctx);
    expect(second.ctx).toBe(ctx);
    expect(reads).toBe(0);
  });

  it('[MW-04] descriptor traps can throw while two sinks share the proxy dispatcher', () => {
    const ctx = new Proxy<RunContext>(
      {},
      {
        getOwnPropertyDescriptor: () => unreachable(),
      },
    );
    const first = withSink(ctx);
    const second = withSink(ctx);
    const value = {};
    reportEnding(ctx, { kind: 'failure', value, errors: [] });
    expect(first.find(value)).toBe(second.find(value));
    expect(first.find(value)).toBeDefined();
  });

  it('[MW-04] the dispatcher state property has fixed hidden attributes', () => {
    const ctx: RunContext = {};
    withSink(ctx);
    const dispatcher: unknown = Reflect.get(ctx, ENDING_SINK);
    if (typeof dispatcher !== 'function') return unreachable('expected a dispatcher');
    const descriptor = Object.getOwnPropertyDescriptor(dispatcher, ENDING_STATE);
    expect(descriptor).toMatchObject({
      configurable: false,
      enumerable: false,
      writable: false,
    });
  });

  it('[MW-04] a missing dispatcher is installed again for the next sink', () => {
    const ctx: RunContext = {};
    const first = withSink(ctx);
    expect(Reflect.deleteProperty(ctx, ENDING_SINK)).toBe(true);
    const second = withSink(ctx);
    const value = {};
    reportEnding(ctx, { kind: 'failure', value, errors: [] });
    expect(received([first, second], value)).toStrictEqual([false, true]);
  });

  it('[MW-04] a target and its proxy do not share the target dispatcher', () => {
    const ctx: RunContext = {};
    const first = withSink(ctx);
    const proxy = new Proxy(ctx, {});
    const middle = withSink(proxy);
    const last = withSink(ctx);
    const value = {};
    reportEnding(ctx, { kind: 'failure', value, errors: [] });
    expect(received([first, middle, last], value)).toStrictEqual([false, false, true]);
  });
});
