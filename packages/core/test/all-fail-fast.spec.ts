import { describe, expect, it } from '@rstest/core';
import { all } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import { recover } from '../src/recover.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { map, mapError, orElse } from '../src/transform.ts';
import { returns } from './support/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  abortAware,
  defectOf,
  failAfter,
  failing,
  reasonOf,
  settledPlain,
  spy,
  suppressedOf,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { start } from './support/started.ts';
import { lingering } from './support/all.ts';

class Boom extends NamedError('Boom')<{ n: number }> {}

describe('core/all', () => {
  it('[B-Effect-coreconc01-17] the first failure aborts the running ops and prevents later ones', async () => {
    const recorded: number[] = [];
    const aborted: number[] = [];
    const sleeper = (i: number): Op<number, string> =>
      op<{ errors: string }>('sleeper')(async (ctx) => {
        const slept = await settledPlain(op('sleep')(async () => ctx.sleep(i * 100)));
        if (slept.kind !== 'ok') {
          aborted.push(i);
          return throwNow(defectOf(slept));
        }
        recorded.push(i);
        if (i === 3) {
          return ctx.fail('boom');
        }
        return i;
      });
    const started = await start(all([1, 2, 3, 4, 5].map(sleeper)));
    await started.clock.advance(300);
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(started.clock.monotonic()).toBe(300);
    expect(recorded).toStrictEqual([1, 2, 3]);
    expect(aborted.toSorted((left, right) => left - right)).toStrictEqual([4, 5]);
  });

  it('[B-Effect-coreconc01-24] bounded fail-fast aborts the running children in start order and never starts the rest', async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const c4 = op('c4')(async () => {
      log.push('start 4');
      return Promise.resolve('four');
    });
    const ops = [
      lingering('1', log, reasons),
      failAfter(100, 'boom'),
      lingering('3', log, reasons),
      c4,
    ];
    const started = await start(all(ops, { concurrency: 3 }));
    await started.clock.advance(100);
    const outcome = await started.pending;
    expect(log).toStrictEqual(['abort 1', 'clean 1', 'abort 3', 'clean 3']);
    expect(log).not.toContain('start 4');
    expect(outcome).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(suppressedOf(outcome)).toBeUndefined();
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-17] siblings see the failure as their abort reason', async () => {
    const failure = { code: 'F' };
    const reasons: unknown[] = [];
    const log: string[] = [];
    const first = await start(all([lingering('s', log, reasons), failing(failure)]));
    const outcome = await first.pending;
    expect(assertFailure(outcome)).toBe(failure);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);

    const defect = new Error('defect-reason');
    const defectReasons: unknown[] = [];
    const second = await start(all([lingering('s', log, defectReasons), throwing(defect)]));
    const defectOutcome = await second.pending;
    expect(defectOf(defectOutcome)).toBe(defect);
    expect(defectReasons).toHaveLength(1);
    expect(defectReasons[0]).toBe(defect);
  });

  it("[B-Effect-coreconc01-17] all waits for the aborted siblings' cleanup before it ends", async () => {
    const log: string[] = [];
    const sibling = lingering('sibling', log, [], { cleanupMs: 30 });
    const started = await start(all([sibling, failAfter(10, 'boom')]));
    await started.clock.advance(10);
    expect(started.isDone()).toBe(false);
    expect(log).toStrictEqual(['abort sibling']);
    await started.clock.advance(30);
    expect(log).toStrictEqual(['abort sibling', 'clean sibling']);
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
  });

  it('[B-Cause-coreconc01-02] when only aborts end the run, the outcome is aborted with the first reason', async () => {
    const started = await start(all([abortAware(), abortAware(), abortAware()]));
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(suppressedOf(outcome)).toBeUndefined();

    const mixed = await start(all([abortAware(), failAfter(10, 'boom')]));
    await mixed.clock.advance(10);
    mixed.controller.abort('halt');
    const mixedOutcome = await mixed.pending;
    expect(mixedOutcome.kind).not.toBe('aborted');
    expect(assertFailure(mixedOutcome)).toBe('boom');
  });

  it('[B-Cause-coreconc01-03] a defect wins over a failure and the failure is errors', async () => {
    const x = new Error('defect-x');
    const outcome = await settledPlain(all([failing('boom'), throwing(x)]));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    expect(suppressedOf(outcome)).toStrictEqual(['boom']);
  });

  it('[B-Cause-coreconc01-03] a failure wins over an independent abort and the abort is errors', async () => {
    const log: string[] = [];
    const started = await start(
      all([lingering('sibling', log, [], { cleanupMs: 30 }), failAfter(10, 'boom')]),
    );
    await started.clock.advance(10);
    started.controller.abort('halt');
    await started.clock.advance(30);
    expect(await started.pending).toStrictEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  it('[B-Cause-coreconc01-03] two defects become one AggregateError in observation order', async () => {
    const x1 = new Error('x1');
    const x2 = new Error('x2');
    const outcome = await settledPlain(all([throwing(x1), throwing(x2)]));
    const aggregate = defectOf(outcome);
    expect(aggregate).toBeInstanceOf(AggregateError);
    const errors: unknown[] = aggregate instanceof AggregateError ? aggregate.errors : [];
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBe(x1);
    expect(errors[1]).toBe(x2);
    const viaRun = await run(all([throwing(x1), throwing(x2)]));
    expect(viaRun.kind).toBe('defect');
    expect(viaRun.kind === 'defect' && viaRun.defect instanceof AggregateError).toBe(true);
  });

  it('[B-Cause-coreconc01-03] one aborted, one threw, two failed in one run', async () => {
    const x = new Error('defect-x');
    const go = deferred<undefined>();
    const afterGo = (end: () => never): Op<never> =>
      op('all-926')<never>(async () => {
        await go.promise;
        return end();
      });
    const failWith = (error: string): Op<never, string> =>
      op<{ errors: string }>('failWith')(async (ctx) => {
        await go.promise;
        return ctx.fail(error);
      });
    const started = await start(
      all([abortAware(), afterGo(() => throwNow(x)), failWith('f1'), failWith('f2')]),
    );
    go.resolve(undefined);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    const lost = suppressedOf(outcome) ?? [];
    expect(lost).toHaveLength(3);
    expect(new Set(lost)).toStrictEqual(new Set(['f1', 'f2', 'halt']));
    expect(lost.indexOf('f1')).toBeLessThan(lost.indexOf('f2'));
  });

  it('[B-Effect-coreconc01-18] an external abort and a child whose cleanup throws', async () => {
    const cleanupError = new Error('cleanup-c');
    const log: string[] = [];
    const started = await start(all([lingering('a', log, [], { cleanupError }), abortAware()]));
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toStrictEqual(['halt']);
  });

  it('[B-Effect-coreconc01-18] an external abort arriving after a sibling already failed', async () => {
    const log: string[] = [];
    const started = await start(
      all([lingering('slow', log, [], { cleanupMs: 30 }), failing('boom')]),
    );
    expect(log).toStrictEqual(['abort slow']);
    started.controller.abort('halt');
    await started.clock.advance(30);
    expect(await started.pending).toStrictEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  it("[B-Effect-coreconc01-18] a failure together with a sibling's cleanup defect", async () => {
    const cleanupError = new Error('cleanup-c');
    const started = await start(all([lingering('a', [], [], { cleanupError }), failing('boom')]));
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toStrictEqual(['boom']);
  });

  const wrapperRows: readonly string[] = [
    'orElse(all, spy)',
    'recover(all, { Boom: spy }) with a tagged failure',
    'map(orElse(all, onFailure), onSuccess)',
    'orElse(all, () => undefined)',
  ];
  for (const wrapper of wrapperRows) {
    it(`[B-Effect-coreconc01-88] recovery never hides a defect that came with a typed failure: ${wrapper}`, async () => {
      const x = new Error('defect-x');
      const handler = spy((e: unknown) => `handled ${String(e)}`);
      const orElseHandler = spy<[unknown], Op<string>>((e) => returns(`handled ${String(e)}`));
      const onSuccess = spy((value: string) => `folded ${value}`);
      const combined = all([failing('boom'), throwing(x)]);
      const taggedCombined = all([failing(new Boom({ n: 1 })), throwing(x)]);
      let target: Op<unknown, unknown>;
      switch (wrapper) {
        case 'orElse(all, spy)':
          target = orElse(combined, orElseHandler.fn);
          break;
        case 'recover(all, { Boom: spy }) with a tagged failure':
          target = recover(taggedCombined, { Boom: handler.fn });
          break;
        case 'map(orElse(all, onFailure), onSuccess)':
          target = map(
            orElse(combined, () => returns('fallback')),
            (value) => onSuccess.fn(String(value)),
          );
          break;
        default:
          target = orElse(combined, () => returns(undefined));
          break;
      }
      const outcome = await settledPlain(target);
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(x);
      expect(handler.calls).toStrictEqual([]);
      expect(onSuccess.calls).toStrictEqual([]);
    });
  }

  it('[B-Effect-coreconc01-88] a failure together with a sibling abort is still recoverable', async () => {
    const make = () => all([failAfter(10, 'boom'), abortAware()]);
    const onFailure = spy<[string], Op<string>>((e) => returns(`f:${e}`));
    const onSuccess = spy((value: unknown) => `folded ${String(value)}`);
    const plain = spy<[string], Op<string>>((e) => returns(`recovered ${e}`));
    const undef = spy<[string], Op<string | undefined>>((e) =>
      e === '' ? returns('x') : returns(undefined),
    );

    const a = await start(orElse(make(), plain.fn));
    await a.clock.advance(10);
    expect(await a.pending).toStrictEqual({ kind: 'ok', value: 'recovered boom' });

    const b = await start(map(orElse(make(), onFailure.fn), onSuccess.fn));
    await b.clock.advance(10);
    expect(await b.pending).toStrictEqual({ kind: 'ok', value: 'folded f:boom' });

    const c = await start(orElse(make(), undef.fn));
    await c.clock.advance(10);
    expect(await c.pending).toStrictEqual({ kind: 'ok', value: undefined });

    expect(plain.calls).toHaveLength(1);
    expect(onFailure.calls).toHaveLength(1);
    expect(onSuccess.calls).toHaveLength(1);
    expect(undef.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-88] mapError changes only the typed failure and keeps defect and abort', async () => {
    const mapper = spy((e: string) => `mapped:${e}`);
    const x = new Error('defect-x');
    const failed = await settledPlain(mapError(all([failing('boom')]), mapper.fn));
    expect(failed).toStrictEqual({ kind: 'failure', error: 'mapped:boom' });
    const defect = await settledPlain(mapError(all([throwing(x)]), mapper.fn));
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(x);
    const started = await start(mapError(all([abortAware()]), mapper.fn));
    started.controller.abort('halt');
    const aborted = await started.pending;
    expect(reasonOf(aborted)).toBe('halt');
    expect(mapper.calls).toStrictEqual([['boom']]);
  });
});
