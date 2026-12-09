import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { scope } from '../../kernel/src/scope.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { flushAll, settledPlain, throwNow, throwing } from '../../kernel/test/support/ops.ts';
import { watcher, failingAs, reasonRecorder, started } from './support/scope.ts';

describe('core/scope', () => {
  it('[DL-28] a child failure aborts the siblings and the scope ends with that failure', async () => {
    const reasons: unknown[] = [];
    const target = scope<number, string>(async (s) => {
      s.spawn(reasonRecorder('a', reasons));
      await s.spawn(failingAs('b', 'fail')).done;
      return 1;
    });
    const outcome = await settledPlain(target);
    expect(outcome).toStrictEqual({ kind: 'failure', error: 'fail' });
    expect('errors' in outcome).toBe(false);
    expect(reasons).toStrictEqual(['fail']);
  });

  it('[DL-46] a later failure of a sibling is listed in errors behind the first', async () => {
    const gate = deferred<undefined>();
    const later = op<{ errors: string }>('later')(async (ctx) => {
      await gate.promise;
      return ctx.fail('second');
    });
    const target = scope<number, string>(async (s) => {
      s.spawn(failingAs('first', 'first'));
      s.spawn(later);
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({
      kind: 'failure',
      error: 'first',
      errors: ['second'],
    });
  });

  it('[DL-28][DL-46] a child defect aborts the siblings and the scope ends with that defect', async () => {
    const failure = new Error('X');
    const log: string[] = [];
    const target = scope(async (s) => {
      s.spawn(throwing(failure));
      s.spawn(watcher('b', log));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === failure).toBe(true);
    expect(log).toStrictEqual(['b:aborted']);
  });

  it('[DL-46] a defect wins over a failure and the failure is listed in errors', async () => {
    const failure = new Error('X');
    const target = scope<number, string>(async (s) => {
      s.spawn(failingAs('f', 'f'));
      s.spawn(throwing(failure));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === failure).toBe(true);
    expect(outcome).toMatchObject({ errors: ['f'] });
  });

  it('[DL-46] two children that throw end the scope with one AggregateError', async () => {
    const first = new Error('X1');
    const second = new Error('X2');
    const target = scope(async (s) => {
      s.spawn(throwing(first));
      s.spawn(throwing(second));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(AggregateError);
    const members: unknown[] = defect instanceof AggregateError ? defect.errors : [];
    expect(members).toHaveLength(2);
    expect(members[0]).toBe(first);
    expect(members[1]).toBe(second);
  });

  it('[DL-46] a body that throws is a defect and its children are aborted and awaited', async () => {
    const thrown = new Error('body-broke');
    const log: string[] = [];
    const reasons: unknown[] = [];
    const target = scope(async (s) => {
      s.spawn(watcher('child', log));
      s.spawn(reasonRecorder('recorder', reasons));
      return Promise.reject(thrown);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === thrown).toBe(true);
    expect(log).toStrictEqual(['child:aborted']);
    expect(reasons).toStrictEqual([thrown]);
  });

  it('[DL-46] a body defect wins over an earlier child failure which is kept in errors', async () => {
    const thrown = new Error('X');
    const target = scope<number, string>(async (s) => {
      await s.spawn(failingAs('early', 'early')).done;
      return throwNow(thrown);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === thrown).toBe(true);
    expect(outcome).toMatchObject({ errors: ['early'] });
  });

  it('[DL-46] a failure that already ended the scope wins over a later caller abort', async () => {
    const log: string[] = [];
    const cleanup = deferred<undefined>();
    const controller = abortController();
    const target = scope<number, string>(
      async (s) => {
        s.spawn(watcher('slow', log, cleanup.promise));
        s.spawn(failingAs('boom', 'boom'));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(log).toStrictEqual(['slow:aborted']);
    controller.abort('halt');
    await flushAll();
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toStrictEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });
});
