/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { ok } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { provide } from '../src/provide.ts';
import { recover } from '../src/recover.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { orElse } from '../src/transform.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { ErrorOf, Op, RunContext } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { expectEqual } from '../../kernel/test/support/expect-type.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';

// ---------------------------------------------------------------- local helpers

/** Local stand-in for settle (a later unit owns the real one): wraps an op into one that never fails. */
function settleOf<A, E, R extends object>(target: Op<A, E, R>): Op<Result<A, E>, never, R> {
  return async (deps, ctx) => {
    try {
      const result = await target(deps, ctx);
      return ok(result);
    } catch (thrown) {
      const signal = ctx?.signal;
      if (signal?.aborted === true && Object.is(thrown, signal.reason)) {
        return ok({ kind: 'aborted' as const, reason: thrown });
      }
      return ok({ kind: 'defect' as const, defect: thrown });
    }
  };
}

async function settle<A, E>(target: Op<A, E>, ctx?: RunContext): Promise<Result<A, E>> {
  const result = await run(settleOf(target), {}, ctx);
  if (result.kind !== 'ok') {
    throw new Error('settle never fails');
  }
  return result.value;
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Counts calls and remembers the arguments of each call. */
function spy<Args extends unknown[], Out>(impl: (...args: Args) => Out) {
  const calls: Args[] = [];
  const fn = (...args: Args): Out => {
    calls.push(args);
    return impl(...args);
  };
  return { fn, calls };
}

/** The failure of a failure outcome; throws for any other kind so a wrong shape fails the test. */
function failureOf<A, E>(outcome: Result<A, E>): E {
  if (outcome.kind !== 'failure') {
    throw new Error(`expected a failure outcome, got ${outcome.kind}`);
  }
  return outcome.error;
}

const returns = <A>(value: A): Op<A> => op('returns')(() => Promise.resolve(value));
const failsWith = <E>(error: E): Op<never, E> =>
  op<{ errors: E }>('failsWith')(({ fail }) => fail(error));
const throws = (thrown: Error): Op<never> => op('throws')(() => Promise.reject(thrown));

/** Settles only through the signal: rejects with the abort reason. */
function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(signal.reason as Error);
      },
      { once: true },
    );
  });
}

class FailA extends NamedError('FailA')<{ n: number }> {}
class FailB extends NamedError('FailB')<{ n: number }> {}
class ParseError extends NamedError('ParseError')<{ input: string }> {}
class Forbidden extends NamedError('Forbidden')<{ detail: string }> {}
class NotFound extends NamedError('NotFound')<{ resource: string }> {}

interface DecodeOptions {
  /** When true the op has a later step that logs 'later' and upper-cases the value. */
  readonly withLater?: boolean;
  /** Value returned for valid input; defaults to the input itself. */
  readonly validValue?: string;
}

/**
 * Runs a side-effecting step (logs 'transform'), then fails with ParseError for the input 'bad'
 * or returns the input. An optional later step logs 'later' and upper-cases the value.
 */
const decodeLike = (
  input: string,
  log: string[],
  options: DecodeOptions = {},
): Op<string, ParseError> =>
  op<{ errors: ParseError }>('recover-352')(({ fail }) => {
    log.push('transform');
    if (input === 'bad') {
      return fail(new ParseError({ input }));
    }
    if (options.withLater === true) {
      log.push('later');
      return Promise.resolve(input.toUpperCase());
    }
    return Promise.resolve(options.validValue ?? input);
  });

type Defaults = { defaults: { fallback: string } };

/** Needs deps.defaults and returns its fallback. */
const lookupDefault = (): Op<string, never, Defaults> =>
  op<{ deps: Defaults }>('lookupDefault')(({ deps }) => Promise.resolve(deps.defaults.fallback));

type InheritedTag = { name: string };

type Anything =
  | FailA
  | FailB
  | { code: number }
  | string
  | number
  | null
  | undefined
  | { name: number }
  | { _tag: string };

// ---------------------------------------------------------------- spec

describe('core/recover', () => {
  // ---------------------------------------------------------------- valid

  const dispatch: ReadonlyArray<readonly [string, FailA | FailB, number, 'FailA' | 'FailB']> = [
    ['FailA', new FailA({ n: 10 }), 1, 'FailA'],
    ['FailB', new FailB({ n: 20 }), 2, 'FailB'],
  ];
  for (const [label, failure, value, ran] of dispatch) {
    it(`[B-Effect-coreconc01-81] only the handler whose key equals the tag runs (${label})`, async () => {
      const a = spy<[FailA], number>(() => 1);
      const b = spy<[FailB], number>(() => 2);
      const source: Op<never, FailA | FailB> = failsWith(failure);
      const result = await run(recover(source, { FailA: a.fn, FailB: b.fn }), {});
      expect(result).toEqual({ kind: 'ok', value });
      expect(a.calls.length).toBe(ran === 'FailA' ? 1 : 0);
      expect(b.calls.length).toBe(ran === 'FailB' ? 1 : 0);
      const called = ran === 'FailA' ? a.calls[0] : b.calls[0];
      expect(called?.length).toBe(1);
      expect(Object.is(called?.[0], failure)).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-81] one function listed under several keys serves several tags', async () => {
    const describeFailure = (e: FailA | FailB): string => `seen ${e.name}`;
    const fromA: Op<never, FailA | FailB> = failsWith(new FailA({ n: 1 }));
    const fromB: Op<never, FailA | FailB> = failsWith(new FailB({ n: 2 }));
    const handlers = { FailA: describeFailure, FailB: describeFailure };
    expect(await run(recover(fromA, handlers), {})).toEqual({
      kind: 'ok',
      value: 'seen FailA',
    });
    expect(await run(recover(fromB, handlers), {})).toEqual({
      kind: 'ok',
      value: 'seen FailB',
    });
  });

  it('[B-Effect-coreconc01-81] the rest is caught by orElse composed outside', async () => {
    const fallback = spy<[FailB], number>(() => 3);
    const other: Op<never, FailA | FailB> = failsWith(new FailB({ n: 1 }));
    const caught = orElse(recover(other, { FailA: () => 1 }), fallback.fn);
    expect(await run(caught, {})).toEqual({ kind: 'ok', value: 3 });
    expect(fallback.calls.length).toBe(1);

    const unused = spy<[FailB], number>(() => 3);
    const handled: Op<never, FailA | FailB> = failsWith(new FailA({ n: 1 }));
    const passed = orElse(recover(handled, { FailA: () => 1 }), unused.fn);
    expect(await run(passed, {})).toEqual({ kind: 'ok', value: 1 });
    expect(unused.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc01-81] a successful op passes through and no handler runs', async () => {
    const handler = spy<[FailA], string>(() => 'handled');
    const source: Op<string, FailA> = returns('fine');
    expect(await run(recover(source, { FailA: handler.fn }), {})).toEqual({
      kind: 'ok',
      value: 'fine',
    });
    expect(handler.calls.length).toBe(0);
  });

  it('[B-SchemaTransformation-schema03-02] a handler may return an op and its deps join the result', async () => {
    const log: string[] = [];
    const seen: { signal?: AbortSignal; at?: number } = {};
    const lookup = op<{ deps: Defaults }>('lookup')(({ deps, signal, now }) => {
      seen.signal = signal;
      seen.at = now();
      return Promise.resolve(deps.defaults.fallback);
    });
    const recovered = recover(decodeLike('bad', log), {
      ParseError: () => lookup,
    });
    const controller = new AbortController();
    const result = await run(
      recovered,
      { defaults: { fallback: 'dflt' } },
      { signal: controller.signal, clock: manualClock(1000) },
    );
    expect(result).toEqual({ kind: 'ok', value: 'dflt' });
    expect(Object.is(seen.signal, controller.signal)).toBe(true);
    expect(seen.at).toBe(1000);
  });

  it('[B-SchemaTransformation-schema03-02] valid input never touches the defaults', async () => {
    const log: string[] = [];
    const recovered = recover(decodeLike('good', log), {
      ParseError: () => lookupDefault(),
    });
    let reads = 0;
    const deps = {
      get defaults(): Defaults['defaults'] {
        reads += 1;
        return { fallback: 'dflt' };
      },
    };
    expect(await run(recovered, deps)).toEqual({ kind: 'ok', value: 'good' });
    expect(reads).toBe(0);
  });

  it('[B-SchemaTransformation-schema03-02] omitting a dep the handler needs is a compile-time error', async () => {
    const log: string[] = [];
    const recovered = recover(decodeLike('good', log), {
      ParseError: () => lookupDefault(),
    });
    // @ts-expect-error the recovered op requires `defaults`, which is missing here
    const result = await run(recovered, {});
    expect(result).toEqual({ kind: 'ok', value: 'good' });
  });

  it('[B-SchemaTransformation-schema03-02] a handler can provide the dep itself', async () => {
    const log: string[] = [];
    const recovered = recover(decodeLike('bad', log), {
      ParseError: () => provide(lookupDefault(), { defaults: { fallback: 'own' } }),
    });
    // no deps argument at all: the recovered op requires none
    expect(await run(recovered)).toEqual({ kind: 'ok', value: 'own' });
    expect(await run(recovered, {})).toEqual({ kind: 'ok', value: 'own' });
  });

  it('[B-SchemaTransformation-schema03-01] valid input never calls the handler', async () => {
    const handler = spy<[ParseError], string>(() => 'b');
    const recovered = recover(decodeLike('good', []), {
      ParseError: handler.fn,
    });
    expect(await run(recovered, {})).toEqual({ kind: 'ok', value: 'good' });
    expect(handler.calls.length).toBe(0);
  });

  it('[B-SchemaTransformation-schema03-01] invalid input is replaced by the handler value, also when it is asynchronous', async () => {
    const clock = manualClock();
    const handler = spy<[ParseError], Op<string>>(() =>
      op('handler')(async ({ sleep }) => {
        await sleep(100);
        return 'b';
      }),
    );
    const recovered = recover(decodeLike('bad', []), {
      ParseError: handler.fn,
    });
    let settled = false;
    const pending = run(recovered, {}, { clock }).then((r) => {
      settled = true;
      return r;
    });
    await flush();
    expect(settled).toBe(false);
    await clock.advance(100);
    expect(await pending).toEqual({ kind: 'ok', value: 'b' });
    expect(handler.calls.length).toBe(1);
  });

  it('[B-SchemaTransformation-schema03-01] a promise returned by a handler is awaited', async () => {
    const gate = deferred<string>();
    const recovered = recover(decodeLike('bad', []), {
      ParseError: () => gate.promise,
    });
    let settled = false;
    const pending = run(recovered, {}).then((r) => {
      settled = true;
      return r;
    });
    await flush();
    expect(settled).toBe(false);
    gate.resolve('b');
    expect(await pending).toEqual({ kind: 'ok', value: 'b' });
  });

  it('[B-SchemaTransformation-schema03-01] a handler that wants a new failure returns an op that fails (re-based)', async () => {
    const handler = spy<[ParseError], Op<never, Forbidden>>(() =>
      failsWith(new Forbidden({ detail: 'my message' })),
    );
    const recovered = recover(decodeLike('bad', []), {
      ParseError: handler.fn,
    });
    const failure = failureOf(await run(recovered, {}));
    expect(failure).toBeInstanceOf(Forbidden);
    expect(failure.name).toBe('Forbidden');
    expect(failure.detail).toBe('my message');
    expect(handler.calls.length).toBe(1);
    expect(handler.calls[0]?.[0]).toBeInstanceOf(ParseError);

    // a handler may re-raise the ParseError for some inputs and recover for others
    const reraise = (e: ParseError): Op<string, ParseError> | string =>
      e.input === 'bad' ? 'recovered' : failsWith(e);
    const mixed = (input: string): Op<string, ParseError> =>
      op<{ errors: ParseError }>('mixed')(({ fail }) => fail(new ParseError({ input })));
    expect(await run(recover(mixed('bad'), { ParseError: reraise }), {})).toEqual({
      kind: 'ok',
      value: 'recovered',
    });
    const other = mixed('worse');
    const reraised = failureOf(await run(recover(other, { ParseError: reraise }), {}));
    expect(reraised).toBeInstanceOf(ParseError);
    expect(reraised.input).toBe('worse');
  });

  it('[B-Schema-schema01-03] the handler runs once, after the transform side effect, and its value is the result', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => {
      log.push('handler');
      return 'fallback';
    });
    const result = await run(recover(decodeLike('bad', log), { ParseError: handler.fn }), {});
    expect(result).toEqual({ kind: 'ok', value: 'fallback' });
    expect(log.join(',')).toBe('transform,handler');
    expect(handler.calls.length).toBe(1);
  });

  it('[B-Schema-schema01-03] valid input returns the transformed value and the handler never runs', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => {
      log.push('handler');
      return 'fallback';
    });
    const source = decodeLike('good', log, { validValue: 'GOOD' });
    const result = await run(recover(source, { ParseError: handler.fn }), {});
    expect(result).toEqual({ kind: 'ok', value: 'GOOD' });
    expect(log.join(',')).toBe('transform');
    expect(handler.calls.length).toBe(0);
  });

  it('[B-SchemaTransformation-schema05-01] the recovered value is not pushed through the later steps', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => {
      log.push('handler');
      return 'fallback';
    });
    const source = decodeLike('bad', log, { withLater: true });
    const result = await run(recover(source, { ParseError: handler.fn }), {});
    expect(result).toEqual({ kind: 'ok', value: 'fallback' });
    expect(log.join(',')).toBe('transform,handler');
    expect(log.includes('later')).toBe(false);
  });

  it('[B-SchemaTransformation-schema05-01] valid input still runs every step and the handler never runs', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => 'fallback');
    const source = decodeLike('good', log, { withLater: true });
    const result = await run(recover(source, { ParseError: handler.fn }), {});
    expect(result).toEqual({ kind: 'ok', value: 'GOOD' });
    expect(log.join(',')).toBe('transform,later');
    expect(handler.calls.length).toBe(0);
  });

  // ---------------------------------------------------------------- data failure end to end

  it('[B-Effect-coreconc01-81] the value returned by a handler is used as is, a function is run as an op', async () => {
    const source: Op<never, FailA> = failsWith(new FailA({ n: 1 }));
    const viaOp = recover(source, { FailA: () => returns('from op') });
    expect(await run(viaOp, {})).toEqual({ kind: 'ok', value: 'from op' });
    const viaValue = recover(source, { FailA: () => ({ plain: true }) });
    expect(await run(viaValue, {})).toEqual({
      kind: 'ok',
      value: { plain: true },
    });
  });

  // ---------------------------------------------------------------- invalid: other failures pass through

  const unmatched: ReadonlyArray<readonly [string, Anything]> = [
    ['FailB', new FailB({ n: 1 })],
    ['a plain object, no tag', { code: 7 }],
    ['a plain string', 'plain string'],
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['a tag that is not a string', { name: 123 }],
    ['the old _tag discriminant', { _tag: 'FailA' }],
  ];
  for (const [label, failure] of unmatched) {
    it(`[B-Effect-coreconc01-81] a failure that no handler matches passes through unchanged (${label})`, async () => {
      const handler = spy<[FailA], number>(() => 1);
      const source: Op<never, Anything> = failsWith(failure);
      const result = await run(recover(source, { FailA: handler.fn }), {});
      expect(result.kind).toBe('failure');
      expect(Object.is(failureOf(result), failure)).toBe(true);
      expect(handler.calls.length).toBe(0);
    });
  }

  const inheritedTags: readonly InheritedTag['name'][] = [
    'toString',
    'constructor',
    'hasOwnProperty',
    '__proto__',
  ];
  for (const tag of inheritedTags) {
    it(`[B-Effect-coreconc01-81] a tag equal to an inherited key is not a handler hit (${tag})`, async () => {
      const handler = spy<[FailA | InheritedTag], number>(() => 1);
      const failure: InheritedTag = { name: tag };
      const source: Op<never, FailA | InheritedTag> = failsWith(failure);
      const result = await run(recover(source, { FailA: handler.fn }), {});
      expect(result.kind).toBe('failure');
      expect(Object.is(failureOf(result), failure)).toBe(true);
      expect(handler.calls.length).toBe(0);
    });
  }

  it('[B-Effect-coreconc01-81] an unknown handler key is a compile error', async () => {
    const source: Op<never, FailA | FailB> = failsWith(new FailA({ n: 1 }));
    // @ts-expect-error FailZ is not a tag of the failures, so an `unknownTag` argument is demanded
    const unknownKey = recover(source, { FailZ: () => 1 });
    const unmatchedResult = await run(unknownKey, {});
    expect(unmatchedResult.kind).toBe('failure');

    const handled = recover(source, { FailA: () => 1, FailB: () => 2 });
    expectEqual<ErrorOf<typeof handled>, never>();
    expect(await run(handled, {})).toEqual({ kind: 'ok', value: 1 });

    const partial = recover(source, { FailA: () => 1 });
    expectEqual<ErrorOf<typeof partial>, FailB>();
    expect(await run(partial, {})).toEqual({ kind: 'ok', value: 1 });
  });

  it('[B-Effect-coreconc01-81] a tagged failure instance is handled by its class tag', async () => {
    const failure = new NotFound({ resource: '/test' });
    const source: Op<never, NotFound | FailA> = failsWith(failure);
    const caught = recover(source, {
      NotFound: (e) => `caught: ${e.resource}`,
    });
    expect(await run(caught, {})).toEqual({
      kind: 'ok',
      value: 'caught: /test',
    });

    const otherHandler = spy<[FailA], string>(() => 'unused');
    const untouched = await run(recover(source, { FailA: otherHandler.fn }), {});
    expect(Object.is(failureOf(untouched), failure)).toBe(true);
    expect(otherHandler.calls.length).toBe(0);
  });

  // ---------------------------------------------------------------- exceptional

  const cleaningOp = (log: string[]): Op<never, FailA> =>
    op<{ errors: FailA }>('cleaningOp')(async ({ signal }) => {
      try {
        return await waitForAbort(signal);
      } finally {
        log.push('cleanup');
      }
    });

  it('[B-Effect-coreconc01-59] an aborted op runs no handler but its cleanup still runs', async () => {
    const log: string[] = [];
    const handler = spy<[FailA], string>(() => 'handled');
    const controller = new AbortController();
    const pending = settle(recover(cleaningOp(log), { FailA: handler.fn }), {
      signal: controller.signal,
    });
    await flush();
    controller.abort('stop');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'stop' });
    expect(handler.calls.length).toBe(0);
    expect(log.join(',')).toBe('cleanup');
  });

  it('[B-Effect-coreconc01-59] orElse behaves the same for an aborted op', async () => {
    const log: string[] = [];
    const handler = spy<[FailA], string>(() => 'handled');
    const controller = new AbortController();
    const pending = settle(orElse(cleaningOp(log), handler.fn), {
      signal: controller.signal,
    });
    await flush();
    controller.abort('stop');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'stop' });
    expect(handler.calls.length).toBe(0);
    expect(log.join(',')).toBe('cleanup');

    // recover over the same op ends the same way as orElse
    const recoverLog: string[] = [];
    const recoverController = new AbortController();
    const recoverPending = settle(recover(cleaningOp(recoverLog), { FailA: handler.fn }), {
      signal: recoverController.signal,
    });
    await flush();
    recoverController.abort('stop');
    expect(await recoverPending).toEqual({ kind: 'aborted', reason: 'stop' });
    expect(recoverLog.join(',')).toBe('cleanup');
  });

  it('[B-Effect-coreconc01-59] a using disposal also runs when the op is aborted under recover', async () => {
    const log: string[] = [];
    const handler = spy<[FailA], string>(() => 'handled');
    const source = op<{ errors: FailA }>('source')(async ({ signal }) => {
      await using res = {
        [Symbol.asyncDispose]: (): Promise<void> => {
          log.push('disposed');
          return Promise.resolve();
        },
      };
      log.push(typeof res);
      return await waitForAbort(signal);
    });
    const controller = new AbortController();
    const pending = settle(recover(source, { FailA: handler.fn }), {
      signal: controller.signal,
    });
    await flush();
    controller.abort('stop');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'stop' });
    expect(log.filter((entry) => entry === 'disposed').length).toBe(1);
    expect(handler.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc01-81] a defect passes through, no handler runs', async () => {
    const x = new Error('X');
    const handler = spy<[FailA], string>(() => 'handled');
    const thrower: Op<never, FailA> = throws(x);
    const outcome = await settle(recover(thrower, { FailA: handler.fn }));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, x)).toBe(true);
    expect(handler.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc01-81] a throw inside a handler is a defect with that value', async () => {
    const h = new Error('H');
    const source: Op<never, FailA> = failsWith(new FailA({ n: 1 }));
    const outcome = await settle(
      recover(source, {
        FailA: (): string => {
          throw h;
        },
      }),
    );
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, h)).toBe(true);
  });

  it('[B-Effect-coreconc01-81] a rejection inside an asynchronous handler is a defect', async () => {
    const h = new Error('H');
    const source: Op<never, FailA> = failsWith(new FailA({ n: 1 }));
    const outcome = await settle(recover(source, { FailA: () => Promise.reject(h) }));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, h)).toBe(true);
  });

  it('[B-Effect-coreconc01-81] building a recovered op runs nothing, each run calls the handler at most once', async () => {
    const handler = spy<[FailA], string>(() => 'handled');
    const sourceCalls: number[] = [];
    const source: Op<never, FailA> = op<{ errors: FailA }>('source')(({ fail }) => {
      sourceCalls.push(1);
      return fail(new FailA({ n: 1 }));
    });
    const recovered = recover(source, { FailA: handler.fn });
    expect(handler.calls.length).toBe(0);
    expect(sourceCalls.length).toBe(0);
    expect(await run(recovered, {})).toEqual({ kind: 'ok', value: 'handled' });
    expect(await run(recovered, {})).toEqual({ kind: 'ok', value: 'handled' });
    expect(handler.calls.length).toBe(2);
    expect(sourceCalls.length).toBe(2);
  });
});
