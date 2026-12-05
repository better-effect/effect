import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { asResult, settle } from '../../kernel/src/outcome.ts';
import { recover } from '../src/recover.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { unreachable } from '../../kernel/src/unreachable.ts';
import { map, orElse } from '../src/transform.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, OpContext, RunContext, SleepOptions } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifiedBy } from '../../kernel/test/support/classified-by.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  abortAware,
  defectOf,
  early,
  failing,
  failureOf,
  flush,
  keysOf,
  reasonOf,
  returning,
  settledPlain,
  spy,
  suppressedOf,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';

class NotFound extends NamedError('NotFound')<{ resource: string }> {}
class Other extends NamedError('Other')<{ n: number }> {}
class ParseError extends NamedError('ParseError')<{ input: string }> {}

function rejecting(reason: unknown): Promise<never> {
  const pending = deferred<never>();
  pending.reject(reason);
  return pending.promise;
}

async function settleThenAbort<A, E>(
  target: Op<A, E>,
  controller: AbortController,
  abort: () => void,
  extra?: RunContext,
): Promise<Result<A, E>> {
  const pending = early(settledPlain(target, { ...extra, signal: controller.signal }));
  await flush();
  abort();
  return pending;
}

function settleAborted<A, E>(
  target: Op<A, E>,
  reason: unknown,
  extra?: RunContext,
): Promise<Result<A, E>> {
  const controller = abortController();
  return settleThenAbort(
    target,
    controller,
    () => {
      controller.abort(reason);
    },
    extra,
  );
}

function disposer(fn: () => Promise<void>): AsyncDisposable & { touch(): void } {
  return { [Symbol.asyncDispose]: fn, touch: () => undefined };
}

function passOn(outcome: Result<unknown, string>, ctx: OpContext<string, object>): unknown {
  switch (outcome.kind) {
    case 'ok':
      return outcome.value;
    case 'failure':
      return ctx.fail(outcome.error);
    case 'defect':
      return throwNow(outcome.defect);
    case 'aborted':
      return throwNow(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

function logging(sub: Op<unknown, string>, log: string[]): Op<unknown, string> {
  return op<{ errors: string }>('outcome-647')(async (ctx) => {
    const outcome = await ctx.use(settle(sub));
    log.push(outcome.kind);
    return passOn(outcome, ctx);
  });
}

function onlyFailureE1(
  sub: Op<unknown, string>,
  onMatch: (error: string, ctx: OpContext<string, object>) => unknown,
): Op<unknown, string> {
  return op<{ errors: string }>('outcome-659')(async (ctx) => {
    const outcome = await ctx.use(settle(sub));
    if (outcome.kind === 'failure' && outcome.error === 'e1') {
      return onMatch(outcome.error, ctx);
    }
    return passOn(outcome, ctx);
  });
}

function decodeLike(
  validate: (input: string) => string | null,
): (input: string) => Op<string, ParseError> {
  return (input) =>
    op<{ errors: ParseError }>('outcome-673')((ctx) => {
      const text = validate(input);
      return Promise.resolve(text === null ? ctx.fail(new ParseError({ input })) : text);
    });
}

function explosion(message: string): {
  readonly thrower: () => never;
  readonly captured: () => { error?: Error; stack?: string | undefined };
} {
  const state: { error?: Error; stack?: string | undefined } = {};
  return {
    thrower: (): never => {
      const created = new Error(message);
      state.error = created;
      state.stack = created.stack;
      return throwNow(created);
    },
    captured: () => state,
  };
}

function abortFromHere(controller: AbortController): Error {
  const created = new Error('stop');
  controller.abort(created);
  return created;
}

function stackOf(value: unknown): string {
  return value instanceof Error && typeof value.stack === 'string' ? value.stack : '';
}

describe('core/outcome', () => {
  it('[B-Cause-coreconc01-01] a returned value is the ok outcome', async () => {
    const outcome = await settledPlain(returning(42));
    expect(outcome).toEqual({ kind: 'ok', value: 42 });
    expect(Object.keys(outcome)).toEqual(['kind', 'value']);
  });

  const failures: [string, unknown][] = [
    ["'text'", 'text'],
    ['{ code: 7 }', { code: 7 }],
    ['NotFound instance', new NotFound({ resource: '/a' })],
    ['undefined', undefined],
    ['null', null],
    ['0', 0],
  ];
  for (const [label, failure] of failures) {
    it(`[B-Cause-coreconc01-01] a failure is reported with the identical failure value: ${label}`, async () => {
      const outcome = await settledPlain(failing(failure));
      expect(outcome.kind).toBe('failure');
      expect(failureOf(outcome)).toBe(failure);
      expect(Object.keys(outcome)).toEqual(['kind', 'error']);
    });
  }

  const thrownValues: [string, unknown][] = [
    ["new Error('x')", new Error('x')],
    ["new TypeError('t')", new TypeError('t')],
    ["'a string'", 'a string'],
    ['{ code: 1 }', { code: 1 }],
    ['undefined', undefined],
    ['null', null],
  ];
  for (const [label, thrown] of thrownValues) {
    it(`[B-Cause-coreconc01-01] a thrown value is reported as the defect, never wrapped: ${label}`, async () => {
      const stackBefore = stackOf(thrown);
      const outcome = await settledPlain(throwing(thrown));
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(thrown);
      expect(Object.keys(outcome)).toEqual(['kind', 'defect']);
      const errorFacts =
        thrown instanceof Error
          ? {
              stack: stackOf(thrown),
              aggregate: thrown instanceof AggregateError,
              sameProto: Object.getPrototypeOf(defectOf(outcome)) === Object.getPrototypeOf(thrown),
            }
          : undefined;
      expect(errorFacts).toEqual(
        thrown instanceof Error
          ? { stack: stackBefore, aggregate: false, sameProto: true }
          : undefined,
      );
    });
  }

  it('[B-Cause-coreconc01-01] a throw after an await is also a defect with the same identity', async () => {
    const clock = manualClock();
    const thrown = new Error('late');
    const target = op('target')(async (ctx) => {
      await ctx.sleep(1);
      return throwNow(thrown);
    });
    const pending = early(settledPlain(target, { clock }));
    await clock.advance(1);
    const outcome = await pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
  });

  it('[B-Cause-coreconc01-01] an abort is reported as aborted with the signal reason', async () => {
    const clock = manualClock();
    const reason = { why: 'stop' };
    const target = op('target')(async (ctx) => {
      await ctx.sleep(1000);
    });
    const outcome = await settleAborted(target, reason, { clock });
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(reason);
    expect(Object.keys(outcome)).toEqual(['kind', 'reason']);
  });

  const falsyReasons: [string, unknown][] = [
    ['0', 0],
    ["''", ''],
    ['null', null],
    ['false', false],
  ];
  for (const [label, reason] of falsyReasons) {
    it(`[B-Cause-coreconc01-01] falsy abort reasons are kept as they are: ${label}`, async () => {
      const outcome = await settleAborted(abortAware(), reason);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe(reason);
    });
  }

  it('[B-Effect-coreconc02-11] an abort without a reason reports the platform AbortError', async () => {
    const controller = abortController();
    const outcome = await settleThenAbort(abortAware(), controller, () => {
      controller.abort();
    });
    expect(outcome.kind).toBe('aborted');
    const reason = reasonOf(outcome);
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason instanceof DOMException ? reason.name : '').toBe('AbortError');
    expect(reason).toBe(controller.signal.reason);
  });

  it('[B-Effect-coreconc02-11] an abort with an Error shows the aborting call site', async () => {
    const controller = abortController();
    let created: Error | undefined;
    const outcome = await settleThenAbort(abortAware(), controller, () => {
      created = abortFromHere(controller);
    });
    expect(outcome.kind).toBe('aborted');
    expect(created).toBeInstanceOf(Error);
    expect(reasonOf(outcome)).toBe(created);
    expect(stackOf(reasonOf(outcome))).toContain('abortFromHere');
  });

  const branchRows: [string, () => Op<unknown, string>, string, unknown][] = [
    ['returns 42', () => returning(42), 'ok', 42],
    ['fails with test error', () => failing('test error'), 'failure', 'test error'],
    ['throws the Error E', () => throwing(new Error('E')), 'defect', undefined],
  ];
  for (const [source, build, branch, data] of branchRows) {
    it(`[B-Effect-coreconc02-07] exactly one branch of a switch on kind runs: ${source}`, async () => {
      const log: string[] = [];
      const seen: unknown[] = [];
      const o = await settledPlain(build());
      switch (o.kind) {
        case 'ok':
          log.push('ok');
          seen.push(o.value);
          break;
        case 'failure':
          log.push('failure');
          seen.push(o.error);
          break;
        case 'defect':
          log.push('defect');
          seen.push(o.defect);
          break;
        case 'aborted':
          log.push('aborted');
          seen.push(o.reason);
          break;
        default:
          return o satisfies never;
      }
      expect(typeof o).toBe('object');
      expect(o).not.toBeNull();
      expect(log).toEqual([branch]);
      const reasons = seen.map((reason) => (reason instanceof Error ? reason.message : reason));
      expect(reasons).toEqual(branch === 'defect' ? ['E'] : [data]);
    });
  }

  it('[B-Effect-coreconc02-07] nothing runs before the op is executed and the follow-up runs once', async () => {
    const clock = manualClock();
    const reads = spy(() => undefined);
    const counting = {
      now: () => {
        reads.fn();
        return clock.now();
      },
      sleep: (ms: number, options?: SleepOptions) => {
        reads.fn();
        return clock.sleep(ms, options);
      },
    };
    const target = op('target')(async (ctx) => {
      await ctx.sleep(10);
      return 42;
    });
    const followUp = spy((o: Result<number, never>) => (o.kind === 'ok' ? o.value * 2 + 100 : 0));
    const settledOp = settle(target);
    const composed = map(settledOp, followUp.fn);
    expect(followUp.calls.length).toBe(0);
    expect(reads.calls.length).toBe(0);
    const pending = early(run(composed, {}, { clock: counting }));
    await clock.advance(10);
    expect(await pending).toEqual({ kind: 'ok', value: 184 });
    expect(followUp.calls.length).toBe(1);
  });

  it('[B-Effect-coreconc02-07] settle is always asynchronous and never rejects for defects or aborts', async () => {
    const thrown = new Error('E');
    const first = settle(throwing(thrown))({}, {});
    expect(first).toBeInstanceOf(Promise);
    expect(await first).toEqual({
      kind: 'ok',
      value: { kind: 'defect', defect: thrown },
    });

    const controller = abortController();
    const second = settle(abortAware())({}, { signal: controller.signal });
    expect(second).toBeInstanceOf(Promise);
    await flush();
    controller.abort('stop');
    const result = await second;
    expect(result.kind === 'ok').toBe(true);
    expect(result).toEqual({
      kind: 'ok',
      value: { kind: 'aborted', reason: 'stop' },
    });
  });

  it('[B-Effect-coreconc01-76] settle, report, pass on the failure unchanged', async () => {
    const log: string[] = [];
    const failure = 'e1';
    const result = await run(logging(failing(failure), log));
    expect(log).toEqual(['failure']);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
  });

  it('[B-Effect-coreconc01-76] the same recipe passes a defect on by rethrowing it', async () => {
    const log: string[] = [];
    const thrown = new Error('E');
    const outcome = await settledPlain(logging(throwing(thrown) as Op<unknown, string>, log));
    expect(log).toEqual(['defect']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
  });

  it('[B-Effect-coreconc01-76] the same recipe sees an abort and passes it on', async () => {
    const log: string[] = [];
    const outcome = await settleAborted(logging(abortAware() as Op<unknown, string>, log), 'halt');
    expect(log).toEqual(['aborted']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-76] the same recipe passes an ok value on', async () => {
    const log: string[] = [];
    const result = await run(logging(returning(7) as Op<unknown, string>, log));
    expect(log).toEqual(['ok']);
    expect(result).toEqual({ kind: 'ok', value: 7 });
  });

  it('[B-Effect-coreconc01-87] conditional recovery on a matching failure', async () => {
    const recipe = onlyFailureE1(failing('e1'), (error) => 'recovered: ' + error);
    expect(await run(recipe)).toEqual({ kind: 'ok', value: 'recovered: e1' });
  });

  it('[B-Effect-coreconc01-87] conditional replacement with a new failure', async () => {
    const recipe = onlyFailureE1(failing('e1'), (_error, ctx) => ctx.fail('e2'));
    expect(await run(recipe)).toEqual({ kind: 'failure', error: 'e2' });
  });

  it('[B-Effect-coreconc01-87] a tap-like step runs once and the failure passes on as e1', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(failing('e1'), (error, ctx) => {
      log.push('tap');
      return ctx.fail(error);
    });
    const result = await run(recipe);
    expect(log).toEqual(['tap']);
    expect(result).toEqual({ kind: 'failure', error: 'e1' });
  });

  it('[B-Effect-coreconc01-87] a non-matching failure triggers nothing', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(failing('other'), (error, ctx) => {
      log.push('handler');
      return ctx.fail(error);
    });
    const result = await run(recipe);
    expect(log).toEqual([]);
    expect(result).toEqual({ kind: 'failure', error: 'other' });
  });

  it('[B-Effect-coreconc01-87] on success no failure handler runs', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(returning(42), () => {
      log.push('handler');
      return 'unexpected';
    });
    const result = await run(recipe);
    expect(log).toEqual([]);
    expect(result).toEqual({ kind: 'ok', value: 42 });
  });

  const exitRows: [string, () => Op<unknown, string>, string, unknown][] = [
    ['returns 42', () => returning(42), 'success:42', { kind: 'ok', value: 42 }],
    ['fails with e1', () => failing('e1'), 'other:failure', { kind: 'failure', error: 'e1' }],
  ];
  for (const [label, build, entry, ending] of exitRows) {
    it(`[B-Effect-coreconc01-87] an exit-style handler also runs for success: ${label}`, async () => {
      const log: string[] = [];
      const recipe = op<{ errors: string }>('recipe')(async (ctx) => {
        const outcome = await ctx.use(settle(build()));
        log.push(
          outcome.kind === 'ok' ? 'success:' + String(outcome.value) : 'other:' + outcome.kind,
        );
        return passOn(outcome, ctx);
      });
      const result = await run(recipe);
      expect(log).toEqual([entry]);
      expect(result).toEqual(ending);
    });
  }

  it('[B-Effect-coreconc01-80] dropping the outcome swallows a defect', async () => {
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(throwing(new Error('E'))));
      expect(dropped.kind).toBe('defect');
      return 'continued';
    });
    expect(await run(body)).toEqual({ kind: 'ok', value: 'continued' });
  });

  it('[B-Effect-coreconc01-80] dropping the outcome swallows an abort of the sub-op', async () => {
    const controller = abortController();
    const seen: string[] = [];
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(abortAware()));
      seen.push(dropped.kind);
      return ctx.signal.aborted;
    });
    const pending = early(run(body, {}, { signal: controller.signal }));
    await flush();
    controller.abort('stop');
    expect(await pending).toEqual({ kind: 'ok', value: true });
    expect(seen).toEqual(['aborted']);
  });

  it('[B-Effect-coreconc01-80] dropping the outcome of a successful sub-op changes nothing', async () => {
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(returning(1)));
      expect(dropped).toEqual({ kind: 'ok', value: 1 });
      return 'done';
    });
    expect(await run(body)).toEqual({ kind: 'ok', value: 'done' });
  });

  function counter() {
    const counts = new Map<string, number>();
    return {
      add(n: number, attrs: { outcome: string }): void {
        counts.set(attrs.outcome, (counts.get(attrs.outcome) ?? 0) + n);
      },
      sum(attr?: string): number {
        let total = 0;
        for (const [key, value] of counts) {
          if (attr === undefined || key === attr) total += value;
        }
        return total;
      },
    };
  }

  function counted(sub: Op<unknown, number>, c: ReturnType<typeof counter>): Op<unknown, number> {
    return op<{ errors: number }>('outcome-1065')(async (ctx) => {
      const outcome = await ctx.use(settle(sub));
      c.add(1, { outcome: outcome.kind });
      switch (outcome.kind) {
        case 'ok':
          return outcome.value;
        case 'failure':
          return ctx.fail(outcome.error);
        case 'defect':
          return throwNow(outcome.defect);
        case 'aborted':
          return throwNow(outcome.reason);
        default:
          return outcome satisfies never;
      }
    });
  }

  it('[B-Metric-coreother03-01] counting outcomes by kind with one counter and an attribute', async () => {
    const c = counter();
    const first = await run(counted(returning(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toEqual([1, 0, 0]);
    const second = await run(counted(failing(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toEqual([2, 1, 0]);
    const third = await run(counted(throwing(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toEqual([3, 1, 1]);
    expect(first).toEqual({ kind: 'ok', value: 1 });
    expect(second).toEqual({ kind: 'failure', error: 1 });
    expect(third).toEqual({ kind: 'defect', defect: 1 });
  });

  it('[B-Metric-coreother03-01] an aborted op is counted as aborted and not as a failure', async () => {
    const c = counter();
    const controller = abortController();
    const pending = early(
      settledPlain(counted(abortAware() as Op<unknown, number>, c), {
        signal: controller.signal,
      }),
    );
    await flush();
    controller.abort('halt');
    const outcome = await pending;
    expect(c.sum('aborted')).toBe(1);
    expect(c.sum('failure')).toBe(0);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-SchemaParser-schema05-04] asResult turns a typed failure into a value', async () => {
    expect(await run(asResult(failing('bad')))).toEqual({
      kind: 'ok',
      value: { kind: 'failure', error: 'bad' },
    });
    const failure = { code: 'bad' };
    const body = op<{ errors: { code: string } }>('body')(async (ctx) => {
      const r = await ctx.use(asResult(failing(failure)));
      if (r.kind === 'failure') return ctx.fail(r.error);
      if (r.kind !== 'ok') return unreachable(`unexpected ${r.kind}`);
      return r.value;
    });
    const result = await run(body);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
  });

  it('[B-SchemaParser-schema05-04] asResult of a success is the success data', async () => {
    expect(await run(asResult(returning(5)))).toEqual({
      kind: 'ok',
      value: { kind: 'ok', value: 5 },
    });
  });

  it('[B-SchemaParser-schema05-03] asResult does not hide a defect or an abort', async () => {
    const thrown = new Error('E');
    const defect = await settledPlain(asResult(throwing(thrown)));
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(thrown);
    const aborted = await settleAborted(asResult(abortAware()), 'halt');
    expect(aborted).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-SchemaParser-schema05-04] a rejected input is a failure tagged ParseError', async () => {
    const outcome = await settledPlain(decodeLike(() => null)('bad'));
    expect(outcome.kind).toBe('failure');
    const error = failureOf(outcome);
    expect(error).toBeInstanceOf(ParseError);
    expect(error instanceof ParseError ? error.name : '').toBe('ParseError');
  });

  it('[B-SchemaParser-schema05-04] run resolves a failure whose error is the very ParseError (re-based, DL-27: no OpFailure)', async () => {
    const target = decodeLike(() => null)('bad');
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('failure');
    const viaRun = await run(target);
    expect(viaRun.kind).toBe('failure');
    const error = viaRun.kind === 'failure' ? viaRun.error : undefined;
    expect(error).toBeInstanceOf(ParseError);
    expect(error).toEqual(failureOf(outcome));
  });

  it('[B-SchemaParser-schema05-04] valid input gives the validator output through all three shapes', async () => {
    const target = decodeLike(() => 'OK')('good');
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 'OK' });
    const asRun = await run(asResult(target));
    expect(asRun).toEqual({ kind: 'ok', value: { kind: 'ok', value: 'OK' } });
    expect(await run(target)).toEqual({ kind: 'ok', value: 'OK' });
    const r = asRun.kind === 'ok' ? asRun.value : undefined;
    expect(r?.kind === 'ok' ? r.value : undefined).toBe('OK');
  });

  it('[B-SchemaParser-schema05-03] a validator that throws is a defect with the identical thrown value', async () => {
    const thrown = new Error('V');
    const target = decodeLike(() => throwNow(thrown))('x');
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
    const viaRun = await run(target);
    expect(viaRun).toEqual({ kind: 'defect', defect: thrown });
    expect(viaRun.kind === 'defect' && Object.is(viaRun.defect, thrown)).toBe(true);
  });

  it('[B-SchemaParser-schema05-03] building the decoding op does not throw, running it does', async () => {
    const validator = spy((): string | null => throwNow(new Error('V')));
    const decode = decodeLike(validator.fn);
    const built = decode('input');
    expect(validator.calls.length).toBe(0);
    const outcome = await settledPlain(built);
    expect(validator.calls.length).toBe(1);
    expect(outcome.kind).toBe('defect');
  });

  it('[B-SchemaParser-schema05-03] a throw inside a union member stops later members', async () => {
    const thrown = new Error('V');
    const memberB = spy((): string | null => 'B');
    const first = decodeLike(() => throwNow(thrown))('x');
    const target = orElse(first, () => decodeLike(memberB.fn)('x'));
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
    expect(memberB.calls.length).toBe(0);
  });

  it('[B-SchemaParser-schema05-03] a throw inside a nested element is a defect, a rejection inside it is a failure', async () => {
    const thrown = new Error('V');
    function overList(validate: (input: string) => string | null): Op<string[], ParseError> {
      const decode = decodeLike(validate);
      return op<{ errors: ParseError }>('outcome-1217')(async (ctx) => {
        const out: string[] = [];
        for (const item of ['ok1', 'boom', 'ok2']) {
          out.push(await ctx.use(decode(item)));
        }
        return out;
      });
    }
    const throwsOnBoom = await settledPlain(
      overList((s) => {
        if (s === 'boom') return throwNow(thrown);
        return s;
      }),
    );
    expect(throwsOnBoom.kind).toBe('defect');
    expect(defectOf(throwsOnBoom)).toBe(thrown);
    const rejectsBoom = await settledPlain(overList((s) => (s === 'boom' ? null : s)));
    expect(rejectsBoom.kind).toBe('failure');
    expect(failureOf(rejectsBoom)).toBeInstanceOf(ParseError);
  });

  it('[B-SchemaParser-schema05-03] a throwing validator under asResult and a custom check', async () => {
    const thrown = new Error('V');
    const check = decodeLike((s) => {
      if (s.length >= 0) return throwNow(thrown);
      return s;
    });
    const viaCheck = await run(asResult(check('x')));
    expect(viaCheck).toEqual({ kind: 'defect', defect: thrown });
    const viaTransform = await run(
      asResult(map(decodeLike((s) => s)('x'), () => throwNow(thrown))),
    );
    expect(viaTransform).toEqual({ kind: 'defect', defect: thrown });
  });

  it('[B-Data-coreother02-03] a tagged failure instance is reported as the failure and can be recovered', async () => {
    const failure = new NotFound({ resource: '/test' });
    const source = op<{ errors: NotFound | Other }>('source')((ctx) => ctx.fail(failure));
    const outcome = await settledPlain(source);
    expect(outcome.kind).toBe('failure');
    const error = failureOf(outcome);
    expect(error).toBe(failure);
    expect(failure.name).toBe('NotFound');
    expect(failure.resource).toBe('/test');
    const recovered = recover(source, {
      NotFound: (e) => 'caught: ' + e.resource,
    });
    expect(await run(recovered)).toEqual({
      kind: 'ok',
      value: 'caught: /test',
    });
    const untouched = await run(recover(source, { Other: () => 'other' }));
    expect(untouched.kind).toBe('failure');
    expect(untouched.kind === 'failure' ? untouched.error : undefined).toBe(failure);
  });

  it('[B-Cause-coreconc01-05] a defect thrown by an op body keeps its native stack', async () => {
    const body = explosion('body');
    const outcome = await settledPlain(
      op('outcome-1276')(() => {
        body.thrower();
        return Promise.resolve(1);
      }),
    );
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(body.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(body.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by an airlock classifier', async () => {
    const exploded = explosion('mapper');
    const target = classifiedBy(exploded.thrower, () => rejecting('r'));
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(exploded.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by a map callback', async () => {
    const exploded = explosion('map');
    const outcome = await settledPlain(map(returning(1), exploded.thrower));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(exploded.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by an orElse handler', async () => {
    const exploded = explosion('handler');
    const outcome = await settledPlain(orElse(failing('x'), exploded.thrower));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(exploded.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
    const defect = defectOf(outcome);
    expect(defect instanceof AggregateError).toBe(false);
    expect(Object.getPrototypeOf(defect)).toBe(Error.prototype);
  });

  it('[B-Effect-coreconc01-74] a body that succeeds but whose finally throws is a defect, never ok', async () => {
    const cleanupError = new Error('cleanup');
    const target = op('target')(async () => {
      try {
        await Promise.resolve();
        return 'value';
      } finally {
        throwNow(cleanupError);
      }
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-74] a reporting step that throws after the body succeeded is a defect', async () => {
    const reported = new Error('R');
    const report = (outcome: Result<number, never>): Promise<never> =>
      rejecting(outcome.kind === 'ok' ? reported : undefined);
    const target = op('target')(async (ctx) => {
      const o = await ctx.use(settle(returning(1)));
      await report(o);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(reported);
  });

  it('[B-Effect-coreconc01-74] twenty thousand nested settle-and-rethrow layers finish', async () => {
    const last = new Error('LAST');
    let current: Op<unknown> = throwing(last);
    for (let layer = 0; layer < 20_000; layer += 1) {
      const inner = current;
      current = op('outcome-1359')(async (ctx) => {
        const o = await ctx.use(settle(inner));
        if (o.kind === 'defect') return throwNow(o.defect);
        return undefined;
      });
    }
    const outcome = await settledPlain(current);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(last);
  }, 60_000);

  it('[B-Effect-coreconc01-73] a typed failure followed by a throwing cleanup is a defect with the failure errors', async () => {
    const cleanupError = new Error('C');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      await using guard = disposer(() => rejecting(cleanupError));
      guard.touch();
      return ctx.fail('e1');
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toEqual(['e1']);
    expect(defectOf(outcome) instanceof SuppressedError).toBe(false);
  });

  it('[B-Effect-coreconc01-73] a throwing reporter in a finally block after a typed failure', async () => {
    const reported = new Error('R');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      try {
        await ctx.use(failing('e1'));
      } finally {
        await rejecting(reported);
      }
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(reported);
    expect(suppressedOf(outcome)).toEqual(['e1']);
  });

  it('[B-Effect-coreconc01-73] several throwing cleanups after a failure keep the first as the defect and the rest as errors in order', async () => {
    const c1 = new Error('C1');
    const c2 = new Error('C2');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      await using first = disposer(() => rejecting(c2));
      await using second = disposer(() => rejecting(c1));
      first.touch();
      second.touch();
      return ctx.fail('e1');
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c1);
    expect(suppressedOf(outcome)).toEqual(['e1', c2]);
  });

  it('[B-Effect-coreconc01-73] an abort followed by a throwing cleanup still runs the outer cleanup', async () => {
    const c = new Error('C');
    const log: string[] = [];
    const inner = op('inner')(async (ctx) => {
      try {
        await untilAborted(ctx.signal);
      } finally {
        throwNow(c);
      }
    });
    const outer = op('outer')(async (ctx) => {
      try {
        await ctx.use(inner);
      } finally {
        log.push('outer');
      }
    });
    const outcome = await settleAborted(outer, 'halt');
    expect(log).toEqual(['outer']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c);
    expect(suppressedOf(outcome)).toEqual(['halt']);
  });

  function abortCleanupThrows(thrown: unknown): Op<never> {
    return op('outcome-1440')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } finally {
        throwNow(thrown);
      }
    });
  }

  it('[B-Effect-coreconc02-09] abort cleanup that throws an Error without cause gets the reason as its cause', async () => {
    const r1 = new Error('R1');
    const outcome = await settleAborted(abortCleanupThrows(new Error('boom')), r1);
    expect(outcome.kind).toBe('defect');
    const defect = defectOf(outcome);
    expect(defect).toBeInstanceOf(Error);
    expect((defect as Error).message).toBe('boom');
    expect((defect as Error).cause).toBe(r1);
    expect(suppressedOf(outcome)).toEqual([r1]);
  });

  const causeRows: [string, unknown, (defect: unknown) => boolean][] = [
    ["new Error('a')", new Error('a'), (d) => (d as Error).cause === 'halt'],
    [
      "new Error('b', { cause: 'own' })",
      new Error('b', { cause: 'own' }),
      (d) => (d as Error).cause === 'own',
    ],
    ["'plain string'", 'plain string', (d) => d === 'plain string'],
    ['{ code: 3 }', { code: 3 }, (d) => !('cause' in (d as object))],
  ];
  for (const [label, thrown, causeIsRight] of causeRows) {
    it(`[B-Effect-coreconc02-09] the cause is only set when it is free and the thrown value is an Error: ${label}`, async () => {
      const outcome = await settleAborted(abortCleanupThrows(thrown), 'halt');
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(thrown);
      expect(suppressedOf(outcome)).toEqual(['halt']);
      expect(causeIsRight(defectOf(outcome))).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-73] lost endings reach settle through the library side channel and never pollute the thrown value', async () => {
    const c = new Error('C');
    const keysBefore = Object.keys(c);
    const source = op<{ errors: string }>('source')(async (ctx) => {
      await using guard = disposer(() => rejecting(c));
      guard.touch();
      return ctx.fail('e1');
    });
    const wrapped = map(
      map(source, (v) => v),
      (v) => v,
    );
    const outcome = await settledPlain(wrapped);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c);
    expect(suppressedOf(outcome)).toEqual(['e1']);
    expect(Object.keys(c)).toEqual(keysBefore);
    expect(Object.getOwnPropertySymbols(c)).toEqual([]);
    const x = new Error('X');
    const plain = await settledPlain(throwing(x));
    expect(plain.kind).toBe('defect');
    expect('errors' in plain).toBe(false);
  });

  it('[B-Effect-coreconc01-73] a lost-ending record is used only for the very ending it was written for', async () => {
    const d1 = new Error('D1');
    const d2 = new Error('D2');
    const inner = op<{ errors: string }>('inner')(async (ctx) => {
      await using guard = disposer(() => rejecting(d1));
      guard.touch();
      return ctx.fail('e1');
    });
    const outer = op<{ errors: string }>('outer')(async (ctx) => {
      expect(await rejectionOf(ctx.use(inner))).toBe(d1);
      return throwNow(d2);
    });
    const outcome = await settledPlain(outer);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(d2);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc02-11] a rejection counts as an abort only when it is the signal reason', async () => {
    const reason = new Error('R');
    const other = new Error('O');
    const catching = op('catching')(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(other);
    });
    const defect = await settleAborted(catching, reason);
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(other);

    const rethrowing = op('rethrowing')(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(ctx.signal.reason);
    });
    const aborted = await settleAborted(rethrowing, reason);
    expect(aborted).toEqual({ kind: 'aborted', reason });
    expect(reasonOf(aborted)).toBe(reason);

    const gate = deferred<undefined>();
    const ignoring = op('ignoring')(async () => {
      await gate.promise;
      return 'late';
    });
    const controller = abortController();
    const late = await settleThenAbort(ignoring, controller, () => {
      controller.abort(reason);
      gate.resolve(undefined);
    });
    expect(late).toEqual({ kind: 'ok', value: 'late' });
  });

  it('[B-Effect-coreconc01-73] precedence: a defect wins over a failure and a failure wins over an abort', async () => {
    const c = new Error('C');
    const withDefect = op<{ errors: string }>('withDefect')(async (ctx) => {
      await using guard = disposer(() => rejecting(c));
      guard.touch();
      return ctx.fail('e1');
    });
    const first = await settledPlain(withDefect);
    expect(first.kind).toBe('defect');
    expect(defectOf(first)).toBe(c);
    expect(suppressedOf(first)).toEqual(['e1']);

    const withFailure = op<{ errors: string }>('withFailure')(async (ctx) => {
      await using guard = disposer(() => Promise.resolve());
      guard.touch();
      await ctx.use(settle(abortAware()));
      return ctx.fail('e1');
    });
    const second = await settleAborted(withFailure, 'halt');
    expect(second.kind).toBe('failure');
    expect(failureOf(second)).toBe('e1');
    expect(suppressedOf(second)).toEqual(['halt']);
  });

  it('[B-Effect-coreconc01-73] errors is absent, not empty, when nothing was lost', async () => {
    const outcomes = [
      await settledPlain(returning(1)),
      await settledPlain(failing('e')),
      await settledPlain(throwing(new Error('X'))),
      await settleAborted(abortAware(), 'halt'),
    ];
    expect(outcomes.map((o) => o.kind)).toEqual(['ok', 'failure', 'defect', 'aborted']);
    for (const outcome of outcomes) {
      expect('errors' in outcome).toBe(false);
      expect(keysOf(outcome)).not.toContain('errors');
    }
  });
});
