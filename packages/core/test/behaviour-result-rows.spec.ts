import { inspect } from 'node:util';
import { describe, expect, it } from '@rstest/core';
import { all } from '../src/all.ts';
import { map, mapError, orElse } from '../src/transform.ts';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  flushAll,
  returning,
  settledPlain,
  spy,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { failsWith, returns } from './support/transform.ts';

const MANY = 10_000;

describe('core/result behaviour rows', () => {
  it('[B-Result-coreother04-05] map changes only the value of an ok and mapError only the error of a failure', async () => {
    const onValue = spy((n: number) => n + 1);
    expect(await run(map(returns(1), onValue.fn))).toStrictEqual({ kind: 'ok', value: 2 });
    const skipped = spy((n: never) => n);
    const failure = { name: 'Carried' };
    const failed = await run(map(failsWith(failure), skipped.fn));
    expect(failed.kind === 'failure' ? failed.error : undefined).toBe(failure);
    expect(skipped.calls).toHaveLength(0);
    const onError = spy((e: string) => `${e}!`);
    expect(await run(mapError(failsWith('e'), onError.fn))).toStrictEqual({
      kind: 'failure',
      error: 'e!',
    });
    const unused = spy((e: never) => e);
    expect(await run(mapError(returns(5), unused.fn))).toStrictEqual({ kind: 'ok', value: 5 });
    expect(unused.calls).toHaveLength(0);
    const both = map(
      mapError(failsWith('e'), (e) => `${e}!`),
      (n: number) => n,
    );
    expect(await run(both)).toStrictEqual({ kind: 'failure', error: 'e!' });
  });

  it('[B-Result-coreother04-07] orElse returns an ok unchanged and replaces a typed failure by what the handler yields', async () => {
    const handler = spy((e: string) => returns(`${e}-recovered`));
    expect(await run(orElse(returns('v'), handler.fn))).toStrictEqual({ kind: 'ok', value: 'v' });
    expect(handler.calls).toHaveLength(0);
    expect(await run(orElse(failsWith('e'), handler.fn))).toStrictEqual({
      kind: 'ok',
      value: 'e-recovered',
    });
    expect(await run(orElse(failsWith('e'), (e) => failsWith(`${e}2`)))).toStrictEqual({
      kind: 'failure',
      error: 'e2',
    });
  });

  it('[B-Result-coreother04-08] all of nothing is an empty ok, all keeps the input order and one failure fails the whole', async () => {
    expect(await run(all([]))).toStrictEqual({ kind: 'ok', value: [] });
    const clock = manualClock();
    const slow = op('slow')(async (ctx) => {
      await ctx.sleep(5);
      return 'a';
    });
    const ordered = run(all([slow, returning('b')], { concurrency: 'unbounded' }), {}, { clock });
    await flushAll();
    await clock.advance(5);
    expect(await ordered).toStrictEqual({ kind: 'ok', value: ['a', 'b'] });
    const log: string[] = [];
    const sleeping = op('sleeping')(async (ctx) => {
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      log.push('sibling aborted');
      return throwNow(thrown);
    });
    const late = op<{ errors: string }>('late')(async (ctx) => {
      await ctx.sleep(5);
      return ctx.fail('late');
    });
    expect(
      await run(
        all([sleeping, failsWith('boom'), late], { concurrency: 'unbounded' }),
        {},
        { clock },
      ),
    ).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(log).toStrictEqual(['sibling aborted']);
    expect(await run(all([failsWith('first'), failsWith('second')]))).toStrictEqual({
      kind: 'failure',
      error: 'first',
      errors: ['second'],
    });
  });

  it('[B-Exit-coreconc02-01] results are plain data: JSON and inspect show the same object and nothing is hidden', async () => {
    const failure = await run(failsWith('boom'));
    const success = await run(returns(1));
    expect(JSON.stringify(failure)).toBe('{"kind":"failure","error":"boom"}');
    expect(JSON.stringify(success)).toBe('{"kind":"ok","value":1}');
    expect(inspect(failure, { breakLength: Infinity })).toBe("{ kind: 'failure', error: 'boom' }");
    expect(inspect(success, { breakLength: Infinity })).toBe("{ kind: 'ok', value: 1 }");
    for (const result of [failure, success]) {
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(Reflect.ownKeys(result)).toHaveLength(2);
      expect(Reflect.has(result, 'toJSON')).toBe(false);
    }
  });

  it('[B-Effect-coreconc02-08] ten thousand sequential awaits under one signal leave no abort listener and raise no warning', async () => {
    const controller = abortController();
    const warnings: string[] = [];
    const onWarning = (warning: Error): void => {
      warnings.push(warning.name);
    };
    process.on('warning', onWarning);
    const before = abortListenerCount(controller.signal);
    try {
      const target = op('many')(async (ctx) => {
        for (let index = 0; index < MANY; index += 1) await ctx.use(returning(index));
        await ctx.use(all([returning(1), returning(2)]));
        return 'done';
      });
      expect(await run(target, {}, { signal: controller.signal })).toStrictEqual({
        kind: 'ok',
        value: 'done',
      });
      await settledPlain(returning(1), { signal: controller.signal });
    } finally {
      process.off('warning', onWarning);
    }
    expect(abortListenerCount(controller.signal)).toBe(before);
    expect(warnings).not.toContain('MaxListenersExceededWarning');
  });
});
