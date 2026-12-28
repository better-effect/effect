import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { run } from '../../kernel/src/run.ts';
import { map } from '../src/transform.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, SleepOptions } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { asOp, callWith } from '../../kernel/test/support/call.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  abortAware,
  defectOf,
  early,
  failing,
  failureOf,
  flush,
  reasonOf,
  returning,
  settledPlain,
  spy,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { settleThenAbort, settleAborted } from '../../kernel/test/support/outcome.ts';
import { NotFound, stackOf } from './support/outcome.ts';

function abortFromHere(controller: AbortController): Error {
  const created = new Error('stop');
  controller.abort(created);
  return created;
}

describe('core/outcome', () => {
  it('[B-Cause-coreconc01-01] a returned value is the ok outcome', async () => {
    const outcome = await settledPlain(returning(42));
    expect(outcome).toStrictEqual({ kind: 'ok', value: 42 });
    expect(Object.keys(outcome)).toStrictEqual(['kind', 'value']);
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
      expect(Object.keys(outcome)).toStrictEqual(['kind', 'error']);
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
      expect(Object.keys(outcome)).toStrictEqual(['kind', 'defect']);
      if (thrown instanceof Error) {
        expect(stackOf(thrown)).toBe(stackBefore);
        expect(thrown instanceof AggregateError).toBe(false);
        expect(Object.getPrototypeOf(defectOf(outcome))).toBe(Object.getPrototypeOf(thrown));
      }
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
    expect(Object.keys(outcome)).toStrictEqual(['kind', 'reason']);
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
      expect(log).toStrictEqual([branch]);
      if (branch === 'defect') {
        expect(seen[0]).toBeInstanceOf(Error);
        const first = seen[0];
        expect(first instanceof Error ? first.message : undefined).toBe('E');
      } else {
        expect(seen).toStrictEqual([data]);
      }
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
      sleep: async (ms: number, options?: SleepOptions) => {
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
    expect(followUp.calls).toHaveLength(0);
    expect(reads.calls).toHaveLength(0);
    const pending = early(run(composed, {}, { clock: counting }));
    await clock.advance(10);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 184 });
    expect(followUp.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc02-07] settle is always asynchronous and never rejects for defects or aborts', async () => {
    const thrown = new Error('E');
    const first = callWith(settle(throwing(thrown)), {});
    expect(first).toBeInstanceOf(Promise);
    expect(await first).toStrictEqual({
      kind: 'ok',
      value: { kind: 'defect', defect: thrown },
    });

    const controller = abortController();
    const release = deferred<undefined>();
    const target = asOp<undefined>(async (options) => {
      const { signal } = options ?? {};
      const aborted = new Promise<void>((resolve) => {
        signal?.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      await Promise.race([aborted, release.promise]);
      return signal?.aborted === true
        ? { kind: 'aborted', reason: signal.reason }
        : { kind: 'ok', value: undefined };
    });
    const second = callWith(settle(target), { signal: controller.signal });
    expect(second).toBeInstanceOf(Promise);
    await flush();
    controller.abort('stop');
    release.resolve(undefined);
    const result = await second;
    expect(result.kind === 'ok').toBe(true);
    expect(result).toStrictEqual({
      kind: 'ok',
      value: { kind: 'aborted', reason: 'stop' },
    });
  });
});
