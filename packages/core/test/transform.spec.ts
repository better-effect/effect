/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { ok } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { map, mapError, orElse, tap } from '../src/transform.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, RunContext } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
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

const returns = <A>(value: A): Op<A> => op('returns')(() => Promise.resolve(value));
const failsWith = <E>(error: E): Op<never, E> =>
  op<{ errors: E }>('failsWith')(({ fail }) => fail(error));
const throws = (thrown: Error): Op<never> => op('throws')(() => Promise.reject(thrown));

/** An op that settles only through its signal: it rejects with the abort reason. */
const waitsForAbort = (): Op<never> =>
  op('waitsForAbort')(
    ({ signal }) =>
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            reject(signal.reason as Error);
          },
          { once: true },
        );
      }),
  );

class ConfigProblem extends NamedError('ConfigProblem')<{
  path: string;
  reason: 'missing' | 'invalid';
  message: string;
}> {}

type Env = Readonly<Record<string, string | undefined>>;

const readKey = (name: string, env: Env): Op<string, ConfigProblem> =>
  op<{ errors: ConfigProblem }>('readKey')(({ fail }) => {
    const value = env[name];
    if (value === undefined) {
      return fail(
        new ConfigProblem({
          path: name,
          reason: 'missing',
          message: `config ${name} is missing`,
        }),
      );
    }
    if (!/^\d+$/.test(value)) {
      return fail(
        new ConfigProblem({
          path: name,
          reason: 'invalid',
          message: `config ${name} is invalid`,
        }),
      );
    }
    return Promise.resolve(value);
  });

// ---------------------------------------------------------------- spec

describe('core/transform', () => {
  // ---------------------------------------------------------------- map

  it('[B-Effect-coreconc02-03] map turns the value of a successful op', async () => {
    const f = spy((n: number) => n * 2);
    const result = await run(map(returns(5), f.fn), {});
    expect(result).toEqual({ kind: 'ok', value: 10 });
    expect(f.calls.length).toBe(1);
  });

  it('[B-Effect-coreconc02-03] map after a delay on the manual clock', async () => {
    const clock = manualClock();
    const f = spy((n: number) => n + 5);
    const source = op('source')(async ({ sleep }) => {
      await sleep(1);
      return 10;
    });
    const pending = run(map(source, f.fn), {}, { clock });
    await flush();
    expect(f.calls.length).toBe(0);
    await clock.advance(1);
    expect(await pending).toEqual({ kind: 'ok', value: 15 });
    expect(f.calls.length).toBe(1);
  });

  it('[B-Effect-coreconc02-03] map is skipped for a typed failure', async () => {
    const f = spy((n: never) => n);
    const result = await run(map(failsWith('error'), f.fn), {});
    expect(result).toEqual({ kind: 'failure', error: 'error' });
    expect(f.calls.length).toBe(0);
  });

  const failure = { _tag: 'Carried' };
  it('[B-Effect-coreconc02-03] map is skipped for a typed failure object and keeps its identity', async () => {
    const f = spy((n: never) => n);
    const result = await run(map(failsWith(failure), f.fn), {});
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
    expect(f.calls.length).toBe(0);
  });

  // The arity table of "callbacks receive exactly one argument and no receiver".
  interface Seen {
    readonly args: number;
    readonly self: unknown;
    readonly extras: readonly unknown[];
  }
  const arityRows = ['map/0', 'map/3', 'tap/2', 'mapError/2', 'orElse/4'] as const;
  for (const row of arityRows) {
    it(`[B-Effect-coreconc01-85] callbacks receive exactly one argument and no receiver (${row})`, async () => {
      const seen: Seen[] = [];
      let succeeded: boolean;
      switch (row) {
        case 'map/0':
          succeeded =
            (
              await run(
                map(returns(7), function (this: unknown) {
                  seen.push({ args: arguments.length, self: this, extras: [] });
                  return 1;
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'map/3':
          succeeded =
            (
              await run(
                map(returns(7), function (this: unknown, _a: number, b?: unknown, c?: unknown) {
                  seen.push({
                    args: arguments.length,
                    self: this,
                    extras: [b, c],
                  });
                  return 1;
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'tap/2':
          succeeded =
            (
              await run(
                tap(returns(7), function (this: unknown, _a: number, b?: unknown) {
                  seen.push({
                    args: arguments.length,
                    self: this,
                    extras: [b],
                  });
                  return 1;
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'mapError/2':
          succeeded =
            (
              await run(
                mapError(failsWith('x'), function (this: unknown, _a: string, b?: unknown) {
                  seen.push({
                    args: arguments.length,
                    self: this,
                    extras: [b],
                  });
                  return 'y';
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'orElse/4':
          succeeded =
            (
              await run(
                orElse(
                  failsWith('x'),
                  function (this: unknown, _a: string, b?: unknown, c?: unknown, d?: unknown) {
                    seen.push({
                      args: arguments.length,
                      self: this,
                      extras: [b, c, d],
                    });
                    return 'y';
                  },
                ),
                {},
              )
            ).kind === 'ok';
          break;
      }
      expect(seen.length).toBe(1);
      expect(seen[0]?.args).toBe(1);
      expect(seen[0]?.self).toBeUndefined();
      expect(seen[0]?.extras.every((extra) => extra === undefined)).toBe(true);
      expect(succeeded).toBe(row !== 'mapError/2');
    });
  }

  it('[B-Effect-coreconc02-03] a promise returned by a map callback is the value as is', async () => {
    const promise = Promise.resolve(99);
    const result = await run(
      map(returns(1), () => promise),
      {},
    );
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value : undefined).toBe(promise);
  });

  it('[B-Effect-coreconc02-03] a function returned by a map callback is not run as an op', async () => {
    const inner = spy(() => 'inner');
    const result = await run(
      map(returns(1), () => inner.fn),
      {},
    );
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value : undefined).toBe(inner.fn);
    expect(inner.calls.length).toBe(0);
  });

  // ---------------------------------------------------------------- mapError

  it('[B-Effect-coreconc02-04] mapError leaves a successful op alone', async () => {
    const g = spy((e: never) => e);
    const result = await run(mapError(returns(5), g.fn), {});
    expect(result).toEqual({ kind: 'ok', value: 5 });
    expect(g.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc02-04] mapError rewrites a typed failure', async () => {
    const g = spy((e: string) => e.toUpperCase());
    const result = await run(mapError(failsWith('original error'), g.fn), {});
    expect(result).toEqual({ kind: 'failure', error: 'ORIGINAL ERROR' });
    expect(g.calls).toEqual([['original error']]);
  });

  it('[B-Effect-coreconc02-04] mapError after a delay on the manual clock', async () => {
    const clock = manualClock();
    const source = op<{ errors: string }>('source')(async ({ sleep, fail }) => {
      await sleep(10);
      return fail('late');
    });
    const pending = run(
      mapError(source, (e) => 'wrapped:' + e),
      {},
      { clock },
    );
    await clock.advance(10);
    expect(await pending).toEqual({ kind: 'failure', error: 'wrapped:late' });
  });

  const bothRows = [
    {
      source: 'returns 3',
      fCalls: 1,
      gCalls: 0,
      expected: { kind: 'ok', value: 6 },
    },
    {
      source: "fails with 'bad'",
      fCalls: 0,
      gCalls: 1,
      expected: { kind: 'failure', error: 'BAD' },
    },
  ] as const;
  for (const row of bothRows) {
    it(`[B-Effect-coreconc02-04] both sides combined run exactly one callback (${row.source})`, async () => {
      const f = spy((n: number) => n * 2);
      const g = spy((e: string) => e.toUpperCase());
      const source: Op<number, string> = row.gCalls === 1 ? failsWith('bad') : returns(3);
      const result = await run(map(mapError(source, g.fn), f.fn), {});
      expect(f.calls.length).toBe(row.fCalls);
      expect(g.calls.length).toBe(row.gCalls);
      expect(result).toEqual(row.expected);
    });
  }

  it('[B-Effect-coreconc01-82] a per-tag tap recipe built on mapError runs only for its tag', async () => {
    class NotFound extends NamedError('A') {}
    class Denied extends NamedError('B') {}
    const seen: string[] = [];
    const recipe = <E>(sub: Op<never, E>): Op<never, E> =>
      mapError(sub, (e) => {
        if (typeof e === 'object' && e !== null && 'name' in e && e.name === 'A') {
          seen.push('A');
        }
        return e;
      });
    const notFound = new NotFound();
    const denied = new Denied();
    const first = await run(recipe(failsWith(notFound)), {});
    expect(seen).toEqual(['A']);
    expect(first.kind === 'failure' ? first.error : undefined).toBe(notFound);
    const second = await run(recipe(failsWith(denied)), {});
    expect(seen).toEqual(['A']);
    expect(second.kind === 'failure' ? second.error : undefined).toBe(denied);
    const third = await run(recipe(failsWith('untagged')), {});
    expect(seen).toEqual(['A']);
    expect(third).toEqual({ kind: 'failure', error: 'untagged' });
  });

  // ---------------------------------------------------------------- tap

  it('[B-Result-coreother04-06] tap observes the value once and passes it on', async () => {
    const f = spy<[string], string>(() => 'ignored');
    const result = await run(tap(returns('v'), f.fn), {});
    expect(f.calls).toEqual([['v']]);
    expect(result).toEqual({ kind: 'ok', value: 'v' });
  });

  it('[B-Result-coreother04-06] tap waits for an asynchronous callback before the value passes on', async () => {
    const gate = deferred<undefined>();
    const pending = run(
      tap(returns('v'), () => gate.promise),
      {},
    );
    let finished = false;
    void pending.then(() => {
      finished = true;
    });
    await flush();
    expect(finished).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'ok', value: 'v' });
  });

  it('[B-Result-coreother04-06] tap is not called for a typed failure', async () => {
    const f = spy<[never], number>(() => 1);
    const result = await run(tap(failsWith('nope'), f.fn), {});
    expect(f.calls.length).toBe(0);
    expect(result).toEqual({ kind: 'failure', error: 'nope' });
  });

  // ---------------------------------------------------------------- orElse

  it('[B-Effect-coreconc02-05] orElse passes a success through without calling the handler', async () => {
    const h = spy<[never], number>(() => 0);
    const result = await run(orElse(returns(42), h.fn), {});
    expect(result).toEqual({ kind: 'ok', value: 42 });
    expect(h.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc02-05] orElse with a plain value handler recovers', async () => {
    const result = await run(
      orElse(failsWith('original error'), (e) => 'recovered: ' + e),
      {},
    );
    expect(result).toEqual({ kind: 'ok', value: 'recovered: original error' });
  });

  it('[B-Effect-coreconc02-05] orElse after a delay on the manual clock', async () => {
    const clock = manualClock();
    const h = spy((e: string) => 'recovered: ' + e);
    const source = op<{ errors: string }>('source')(async ({ sleep, fail }) => {
      await sleep(20);
      return fail('slow');
    });
    const pending = run(orElse(source, h.fn), {}, { clock });
    await flush();
    expect(h.calls.length).toBe(0);
    await clock.advance(20);
    expect(await pending).toEqual({ kind: 'ok', value: 'recovered: slow' });
    expect(h.calls.length).toBe(1);
  });

  it('[B-Effect-coreconc01-83] orElse handler returning an op that fails replaces the failure', async () => {
    const result = await run(
      orElse(failsWith('e1'), () => failsWith('e2')),
      {},
    );
    expect(result).toEqual({ kind: 'failure', error: 'e2' });
  });

  it('[B-Effect-coreconc01-83] orElse handler returning an op that succeeds ends ok with its value', async () => {
    const result = await run(
      orElse(failsWith('e1'), () => returns('second')),
      {},
    );
    expect(result).toEqual({ kind: 'ok', value: 'second' });
  });

  it('[B-Effect-coreconc01-83] the op returned by a handler runs with the same deps and context', async () => {
    const source = op<{ errors: string; deps: { greeting: string } }>('source')(({ fail }) =>
      fail('e1'),
    );
    const seen: { greeting?: string; signal?: AbortSignal; at?: number } = {};
    const second = op<{ deps: { greeting: string } }>('second')(({ deps, signal, now }) => {
      seen.greeting = deps.greeting;
      seen.signal = signal;
      seen.at = now();
      return Promise.resolve('second');
    });
    const controller = new AbortController();
    const result = await run(
      orElse(source, () => second),
      { greeting: 'hi' },
      { signal: controller.signal, clock: manualClock(1000) },
    );
    expect(result.kind).toBe('ok');
    expect(seen.greeting).toBe('hi');
    expect(Object.is(seen.signal, controller.signal)).toBe(true);
    expect(seen.at).toBe(1000);
  });

  const conditionalRows = [
    { failure: { _tag: 'ErrorA' }, label: 'ErrorA', fixed: true },
    { failure: { _tag: 'ErrorB' }, label: 'ErrorB', fixed: false },
    { failure: 'e1', label: 'e1', fixed: false },
  ] as const;
  const isErrorA = (e: unknown): boolean =>
    typeof e === 'object' && e !== null && '_tag' in e && e._tag === 'ErrorA';
  for (const row of conditionalRows) {
    it(`[B-Effect-coreconc01-83] a conditional handler leaves a non-matching failure unchanged (${row.label})`, async () => {
      const result = await run(
        orElse(failsWith<unknown>(row.failure), (e) => (isErrorA(e) ? 'fixed' : failsWith(e))),
        {},
      );
      if (row.fixed) {
        expect(result).toEqual({ kind: 'ok', value: 'fixed' });
      } else {
        expect(result.kind).toBe('failure');
        expect(result.kind === 'failure' ? result.error : undefined).toBe(row.failure);
      }
    });
  }

  it('[B-Effect-coreconc01-83] a non-matching failure can be sent on to a chained fallback', async () => {
    const failure = { _tag: 'ErrorB' };
    const inner = spy((e: unknown) => (isErrorA(e) ? 'fixed' : failsWith(e)));
    const outer = spy<[unknown], string>(() => 'fallback');
    const result = await run(orElse(orElse(failsWith<unknown>(failure), inner.fn), outer.fn), {});
    expect(result).toEqual({ kind: 'ok', value: 'fallback' });
    expect(inner.calls.length).toBe(1);
    expect(outer.calls.length).toBe(1);
    expect(outer.calls[0]?.[0]).toBe(failure);
  });

  it('[B-Effect-coreconc01-83] orElse on success passes the value and a handler that re-fails with the same error leaves it unchanged', async () => {
    const h = spy((e: string) => failsWith(e));
    const first = await run(orElse(returns(1), h.fn), {});
    expect(first).toEqual({ kind: 'ok', value: 1 });
    expect(h.calls.length).toBe(0);
    const second = await run(orElse(failsWith('same'), h.fn), {});
    expect(second).toEqual({ kind: 'failure', error: 'same' });
    expect(h.calls.length).toBe(1);
  });

  it('[B-Effect-coreconc01-83] an asynchronous handler is awaited before it decides', async () => {
    const gate = deferred<string>();
    const pending = run(
      orElse(failsWith('e1'), () => gate.promise),
      {},
    );
    let finished = false;
    void pending.then(() => {
      finished = true;
    });
    await flush();
    expect(finished).toBe(false);
    gate.resolve('late value');
    expect(await pending).toEqual({ kind: 'ok', value: 'late value' });
  });

  it('[B-Effect-coreconc01-83] a handler may return an op wrapped in a promise', async () => {
    const result = await run(
      orElse(failsWith('e1'), () => Promise.resolve(returns('from op'))),
      {},
    );
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value : undefined).toBe('from op');
  });

  it('[B-Effect-coreconc01-79] dropping a failure with an undefined-returning handler', async () => {
    const methods = ['log', 'warn', 'error', 'info', 'debug'] as const;
    const originals = methods.map((name) => Reflect.get(console, name) as unknown);
    const called: string[] = [];
    for (const name of methods) {
      Reflect.set(console, name, () => {
        called.push(name);
      });
    }
    try {
      const dropped = await run(
        orElse(failsWith('boom'), () => undefined),
        {},
      );
      expect(dropped.kind).toBe('ok');
      expect(dropped.kind === 'ok' ? dropped.value : 'not ok').toBeUndefined();
      const kept = await run(
        orElse(returns(1), () => undefined),
        {},
      );
      expect(kept).toEqual({ kind: 'ok', value: 1 });
    } finally {
      methods.forEach((name, index) => {
        Reflect.set(console, name, originals[index]);
      });
    }
    expect(called).toEqual([]);
  });

  // The folding recipe: re-based so the handler returns a plain value.
  const foldRows = [
    {
      sub: "returns 'a'",
      build: (): Op<string, unknown> => returns('a'),
      value: 'got a',
    },
    {
      sub: "fails with 'bad'",
      build: (): Op<string, unknown> => failsWith<unknown>('bad'),
      value: 'got failed with bad',
    },
    {
      sub: "fails with new Error('oops')",
      build: (): Op<string, unknown> => failsWith<unknown>(new Error('oops')),
      value: 'got failed with oops',
    },
  ];
  const describeFailure = (e: unknown): string => (e instanceof Error ? e.message : String(e));
  for (const row of foldRows) {
    it(`[B-Effect-coreconc01-84] folding both outcomes into one value (${row.sub})`, async () => {
      const onFailure = spy((e: unknown) => 'failed with ' + describeFailure(e));
      const onSuccess = spy((v: string) => 'got ' + v);
      const recipe = map(
        orElse(row.build(), (e) => onFailure.fn(e)),
        (v) => onSuccess.fn(v),
      );
      const result = await run(recipe, {});
      expect(result).toEqual({ kind: 'ok', value: row.value });
      const failed = row.sub !== "returns 'a'";
      expect(onFailure.calls.length).toBe(failed ? 1 : 0);
      expect(onSuccess.calls.length).toBe(1);
      expect(onSuccess.calls[0]?.length).toBe(1);
      if (failed) {
        expect(onFailure.calls[0]?.length).toBe(1);
      }
    });
  }

  it('[B-Effect-coreconc02-06] folding outcomes after a delay on the manual clock', async () => {
    const clock = manualClock();
    const onFailure = spy((e: string) => 'failed with ' + e);
    const onSuccess = spy((v: string) => 'got ' + v);
    const sub = op<{ errors: string }>('sub')(async ({ sleep, fail }) => {
      await sleep(5);
      return fail('bad');
    });
    const pending = run(
      map(
        orElse(sub, (e) => onFailure.fn(e)),
        (v) => onSuccess.fn(v),
      ),
      {},
      { clock },
    );
    await flush();
    expect(onFailure.calls.length).toBe(0);
    expect(onSuccess.calls.length).toBe(0);
    await clock.advance(5);
    expect(await pending).toEqual({ kind: 'ok', value: 'got failed with bad' });
    expect(onFailure.calls.length).toBe(1);
    expect(onSuccess.calls.length).toBe(1);
  });

  it('[B-Effect-coreconc02-06] the folding recipe can be run twice and picks one branch each time', async () => {
    let calls = 0;
    const sub = op<{ errors: string }>('sub')(({ fail }) => {
      calls += 1;
      return calls === 1 ? Promise.resolve('a') : fail('b');
    });
    const onFailure = spy((e: string) => 'failed with ' + e);
    const onSuccess = spy((v: string) => 'got ' + v);
    const recipe = map(
      orElse(sub, (e) => onFailure.fn(e)),
      (v) => onSuccess.fn(v),
    );
    const first = await run(recipe, {});
    const second = await run(recipe, {});
    expect(first).toEqual({ kind: 'ok', value: 'got a' });
    expect(second).toEqual({ kind: 'ok', value: 'got failed with b' });
    expect(onFailure.calls.length).toBe(1);
    expect(onSuccess.calls.length).toBe(2);
  });

  it('[B-Effect-coreconc01-84] a throwing handler in the match recipe is a defect', async () => {
    const e1 = new Error('E1');
    const onFailure = spy<[never], string>(() => 'unused');
    const recipe = map(orElse(returns(1), onFailure.fn), (): string => {
      throw e1;
    });
    const outcome = await settle(recipe);
    expect(outcome).toEqual({ kind: 'defect', defect: e1 });
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, e1)).toBe(true);
  });

  it('[B-Effect-coreconc01-84] a defect of the source never reaches the failure handler', async () => {
    const e2 = new Error('E2');
    const onFailure = spy<[never], string>(() => 'unused');
    const onSuccess = spy((v: unknown) => v);
    const outcome = await settle(map(orElse(throws(e2), onFailure.fn), onSuccess.fn));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, e2)).toBe(true);
    expect(onFailure.calls.length).toBe(0);
    expect(onSuccess.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc01-89] first-success chain stops at the first success', async () => {
    const ran: string[] = [];
    const candidate = (name: string, outcome: Op<string, string>): Op<string, string> =>
      op<{ errors: string }>('candidate')(async ({ use }) => {
        ran.push(name);
        return use(outcome);
      });
    const first = candidate('first', failsWith('e1'));
    const second = candidate('second', returns('success'));
    const third = candidate('third', returns('never'));
    const chain = orElse(first, () => orElse(second, () => third));
    const result = await run(chain, {});
    expect(result).toEqual({ kind: 'ok', value: 'success' });
    expect(ran.join(',')).toBe('first,second');
  });

  it('[B-Effect-coreconc01-89] the loop recipe and the chain end with the last failure when all fail', async () => {
    const firstSuccess = (candidates: readonly Op<string, string>[]): Op<string, string> =>
      op<{ errors: string }>('firstSuccess')(async ({ use }) => {
        const [head, ...rest] = candidates;
        if (head === undefined) {
          throw new RangeError('no candidate');
        }
        let chain: Op<string, string> = head;
        for (const next of rest) {
          const previous = chain;
          chain = orElse(previous, () => next);
        }
        return use(chain);
      });
    const candidates = [failsWith('e1'), failsWith('e2'), failsWith('e3')];
    const looped = await run(firstSuccess(candidates), {});
    expect(looped).toEqual({ kind: 'failure', error: 'e3' });
    const [a, b, c] = candidates;
    const nested = await run(
      orElse(a ?? failsWith('x'), () => orElse(b ?? failsWith('x'), () => c ?? failsWith('x'))),
      {},
    );
    expect(nested).toEqual({ kind: 'failure', error: 'e3' });
  });

  it('[B-Effect-coreconc01-89] an empty candidate list is a defect', async () => {
    const firstSuccess = (candidates: readonly Op<string, string>[]): Op<string, string> =>
      op<{ errors: string }>('firstSuccess')(async ({ use }) => {
        const [head, ...rest] = candidates;
        if (head === undefined) {
          throw new RangeError('no candidate');
        }
        let chain: Op<string, string> = head;
        for (const next of rest) {
          const previous = chain;
          chain = orElse(previous, () => next);
        }
        return use(chain);
      });
    const outcome = await settle(firstSuccess([]));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect instanceof RangeError).toBe(true);
    // The helper itself must not rely on orElse for this check, so also prove orElse is reachable.
    expect(
      await run(
        orElse(returns(1), () => 2),
        {},
      ),
    ).toEqual({ kind: 'ok', value: 1 });
  });

  // ---------------------------------------------------------------- laziness

  interface Counters {
    source: number;
    f: number;
    g: number;
    h: number;
  }
  const lazyRows: readonly {
    readonly expression: string;
    readonly build: (
      source: Op<string, string>,
      f: (v: string) => string,
      g: (e: string) => string,
      h: (v: string) => string,
    ) => unknown;
  }[] = [
    { expression: 'map(source, f)', build: (source, f) => map(source, f) },
    {
      expression: 'mapError(source, f)',
      build: (source, f) => mapError(source, f),
    },
    { expression: 'tap(source, f)', build: (source, f) => tap(source, f) },
    {
      expression: 'orElse(source, f)',
      build: (source, f) => orElse(source, f),
    },
    {
      expression: 'map(orElse(mapError(source, g), f), h)',
      build: (source, f, g, h) => map(orElse(mapError(source, g), f), h),
    },
  ];
  for (const row of lazyRows) {
    it(`[B-Config-coreother01-13] building a combinator runs nothing (${row.expression})`, () => {
      const counters: Counters = { source: 0, f: 0, g: 0, h: 0 };
      const source: Op<string, string> = op<{ errors: string }>('source')(({ fail }) => {
        counters.source += 1;
        return fail('x');
      });
      const built = row.build(
        source,
        (v) => {
          counters.f += 1;
          return v;
        },
        (e) => {
          counters.g += 1;
          return e;
        },
        (v) => {
          counters.h += 1;
          return v;
        },
      );
      expect(typeof built).toBe('function');
      expect(counters).toEqual({ source: 0, f: 0, g: 0, h: 0 });
    });
  }

  it('[B-Config-coreother01-13] each run calls the source once and each callback at most once', async () => {
    const counters: Counters = { source: 0, f: 0, g: 0, h: 0 };
    const source: Op<string, string> = op<{ errors: string }>('source')(({ fail }) => {
      counters.source += 1;
      return fail('x');
    });
    const wrapped = map(
      orElse(
        mapError(source, (e) => {
          counters.g += 1;
          return e + 'g';
        }),
        (e) => {
          counters.h += 1;
          return e + 'h';
        },
      ),
      (v) => {
        counters.f += 1;
        return v + 'f';
      },
    );
    const first = await run(wrapped, {});
    expect(first).toEqual({ kind: 'ok', value: 'xghf' });
    expect(counters).toEqual({ source: 1, f: 1, g: 1, h: 1 });
    await run(wrapped, {});
    expect(counters).toEqual({ source: 2, f: 2, g: 2, h: 2 });
  });

  // ---------------------------------------------------------------- config-style recovery

  it('[B-Config-coreother01-08] a handler runs for a missing key and for an invalid value', async () => {
    const seen: ConfigProblem[] = [];
    const recovered = (env: Env): Op<string> =>
      orElse(readKey('PORT', env), (error) => {
        seen.push(error);
        return 'default for ' + error.message;
      });
    const missing = await run(recovered({}), {});
    expect(seen.length).toBe(1);
    expect(seen[0]).toBeInstanceOf(ConfigProblem);
    expect(seen[0]?.reason).toBe('missing');
    expect(missing.kind).toBe('ok');
    expect(missing.kind === 'ok' ? missing.value : '').toContain('PORT');
    const invalid = await run(recovered({ PORT: 'abc' }), {});
    expect(seen.length).toBe(2);
    expect(seen[1]?.reason).toBe('invalid');
    expect(invalid.kind === 'ok' ? invalid.value : '').toContain('PORT');
  });

  it('[B-Config-coreother01-08] the handler is not called when the read succeeds, and may return another op', async () => {
    const handler = spy<[ConfigProblem], Op<string, ConfigProblem>>(() =>
      readKey('FALLBACK_PORT', { FALLBACK_PORT: '81' }),
    );
    const present = await run(orElse(readKey('PORT', { PORT: '80' }), handler.fn), {});
    expect(present).toEqual({ kind: 'ok', value: '80' });
    expect(handler.calls.length).toBe(0);
    const absent = await run(orElse(readKey('PORT', {}), handler.fn), {});
    expect(absent).toEqual({ kind: 'ok', value: '81' });
    expect(handler.calls.length).toBe(1);
  });

  it('[B-Config-coreother01-08] sequential reads fail with their own path', async () => {
    const env: Env = { HOST: '10' };
    const body = op<{ errors: ConfigProblem }>('body')(async ({ use }) => {
      const host = await use(readKey('HOST', env));
      const port = await use(readKey('PORT', env));
      return host + ':' + port;
    });
    const failed = await run(body, {});
    expect(failed.kind).toBe('failure');
    const problem = failed.kind === 'failure' ? failed.error : undefined;
    expect(problem).toBeInstanceOf(ConfigProblem);
    expect(problem?.path).toBe('PORT');
    const recovered = await run(
      orElse(body, (e) => e.path),
      {},
    );
    expect(recovered).toEqual({ kind: 'ok', value: 'PORT' });
  });

  // ---------------------------------------------------------------- invalid: defects and aborts pass through

  type Wrap = (
    source: Op<unknown, unknown>,
    spyFn: (value: unknown) => unknown,
  ) => Op<unknown, unknown>;
  const wraps: readonly { readonly name: string; readonly wrap: Wrap }[] = [
    { name: 'map', wrap: (source, f) => map(source, f) },
    { name: 'mapError', wrap: (source, f) => mapError(source, f) },
    { name: 'tap', wrap: (source, f) => tap(source, f) },
    { name: 'orElse', wrap: (source, f) => orElse(source, f) },
  ];

  for (const { name, wrap } of wraps) {
    it(`[B-Cause-coreconc01-04] no callback runs for a defect and the same thrown value comes out (${name})`, async () => {
      const x = new Error('X');
      const callback = spy((v: unknown) => v);
      const outcome = await settle(wrap(throws(x), callback.fn));
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, x)).toBe(true);
      expect(callback.calls.length).toBe(0);
    });

    it(`[B-Exit-coreconc02-02] no callback runs for an abort and the same reason comes out (${name})`, async () => {
      const reason = { why: 'R' };
      const controller = new AbortController();
      const callback = spy((v: unknown) => v);
      const pending = settle(wrap(waitsForAbort(), callback.fn), {
        signal: controller.signal,
      });
      await flush();
      controller.abort(reason);
      const outcome = await pending;
      expect(outcome.kind).toBe('aborted');
      expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
      expect(callback.calls.length).toBe(0);
    });
  }

  it('[B-Cause-coreconc01-04] mapError leaves an ok outcome untouched', async () => {
    const f = spy((e: never) => e);
    const outcome = await settle(mapError(returns('v'), f.fn));
    expect(outcome).toEqual({ kind: 'ok', value: 'v' });
    expect(f.calls.length).toBe(0);
  });

  // ---------------------------------------------------------------- exceptional: throwing callbacks

  const boom = new Error('T');
  const throwingRows: readonly {
    readonly name: string;
    readonly build: () => Op<unknown, unknown>;
  }[] = [
    {
      name: 'map',
      build: () =>
        map(returns(1), (): number => {
          throw boom;
        }),
    },
    {
      name: 'mapError',
      build: () =>
        mapError(failsWith('e'), (): string => {
          throw boom;
        }),
    },
    {
      name: 'tap',
      build: () =>
        tap(returns(1), () => {
          throw boom;
        }),
    },
    {
      name: 'orElse',
      build: () =>
        orElse(failsWith('e'), (): string => {
          throw boom;
        }),
    },
  ];
  for (const row of throwingRows) {
    it(`[B-Effect-coreconc01-85] a throw inside a callback is a defect with that value (${row.name})`, async () => {
      const target = row.build();
      const outcome = await settle(target);
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, boom)).toBe(true);
      const raw = await run(target, {});
      expect(raw.kind).toBe('defect');
      expect(raw.kind === 'defect' && Object.is(raw.defect, boom)).toBe(true);
    });
  }

  const rejectedRows: readonly {
    readonly name: string;
    readonly build: () => Op<unknown, unknown>;
  }[] = [
    { name: 'tap', build: () => tap(returns(1), () => Promise.reject(boom)) },
    {
      name: 'orElse',
      build: () => orElse(failsWith('e'), () => Promise.reject(boom)),
    },
  ];
  for (const row of rejectedRows) {
    it(`[B-Result-coreother04-06] a rejection inside an asynchronous callback is a defect (${row.name})`, async () => {
      const outcome = await settle(row.build());
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, boom)).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-56] a callback that aborts its own run stops the next callback', async () => {
    const controller = new AbortController();
    const f1 = spy<[number], number>(() => {
      controller.abort('stop');
      return 2;
    });
    const f2 = spy((n: number) => n);
    const outcome = await settle(map(map(returns(1), f1.fn), f2.fn), {
      signal: controller.signal,
    });
    expect(f1.calls.length).toBe(1);
    expect(f2.calls.length).toBe(0);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'stop' });
  });

  const guardRows = ['tap', 'map', 'orElse'] as const;
  for (const next of guardRows) {
    it(`[B-Effect-coreconc01-56] the abort check also guards tap, mapError and orElse (${next})`, async () => {
      const controller = new AbortController();
      const spyFn = spy((v: unknown) => v);
      let wrapped: Op<unknown, unknown>;
      if (next === 'orElse') {
        const inner = mapError(failsWith('x'), (e) => {
          controller.abort('stop');
          return e;
        });
        wrapped = orElse(inner, spyFn.fn);
      } else {
        const inner = map(returns(1), (n) => {
          controller.abort('stop');
          return n;
        });
        wrapped = next === 'tap' ? tap(inner, spyFn.fn) : map(inner, spyFn.fn);
      }
      const outcome = await settle(wrapped, { signal: controller.signal });
      expect(spyFn.calls.length).toBe(0);
      expect(outcome).toEqual({ kind: 'aborted', reason: 'stop' });
    });
  }

  it('[B-Effect-coreconc01-90] twenty thousand nested orElse layers do not overflow the stack', async () => {
    const last = new Error('LAST');
    let layer: Op<never, number> = failsWith(0);
    for (let k = 1; k < 20_000; k += 1) {
      const below = layer;
      layer = orElse(below, (e) => failsWith(e + 1));
    }
    const chain = orElse(layer, (): never => {
      throw last;
    });
    let finalized = 0;
    const body = op('body')(async ({ use }) => {
      try {
        return await use(chain);
      } finally {
        finalized += 1;
      }
    });
    const outcome = await settle(body);
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, last)).toBe(true);
    expect(outcome.kind === 'defect' && outcome.defect instanceof RangeError).toBe(false);
    expect(finalized).toBe(1);
  });

  it('[B-Effect-coreconc01-90] a handler throw is a defect, so outer handlers are not reached', async () => {
    const t = new Error('T');
    const spyOuter = spy<[unknown], string>(() => 'outer');
    const outcome = await settle(
      orElse(
        orElse(failsWith('e'), (): never => {
          throw t;
        }),
        spyOuter.fn,
      ),
    );
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, t)).toBe(true);
    expect(spyOuter.calls.length).toBe(0);
  });
});
