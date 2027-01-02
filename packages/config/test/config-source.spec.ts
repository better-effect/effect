import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import type { StandardResult } from '@better-effect/schema';
import { ConfigError, config } from '../src/index.ts';
import type { ConfigRecord, SourceFunction } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { flushAll, onAbort, reasonOf, throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import {
  Host,
  SOURCE_FAILED,
  WithDefaults,
  recorder,
  validator,
  withoutPrototype,
} from './support/config.ts';

describe('config', () => {
  it('[B-ConfigProvider-coreother01-01] [regression] a function source is called once for each run, with the signal of the run', async () => {
    const signals: AbortSignal[] = [];
    const answers = [{ HOST: 'a.local' }, Promise.resolve({ HOST: 'b.local' })];
    const pending = deferred<ConfigRecord>();
    const target = config(Host, (signal): ConfigRecord | Promise<ConfigRecord> => {
      signals.push(signal);
      return answers[signals.length - 1] ?? pending.promise;
    });
    expect(assertOk(await run(target))).toStrictEqual({ HOST: 'a.local' });
    expect(signals).toHaveLength(1);
    expect(assertOk(await run(target))).toStrictEqual({ HOST: 'b.local' });
    expect(signals).toHaveLength(2);
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(target, {}, { signal: controller.signal });
    await flushAll();
    expect(signals).toHaveLength(3);
    expect(signals[2]?.aborted).toBe(false);
    controller.abort(stop);
    expect(signals[2]?.aborted).toBe(true);
    expect(signals[2]?.reason).toBe(stop);
    expect(reasonOf(await running)).toBe(stop);
  });

  it('[B-ConfigProvider-coreother01-02] [regression] a source that throws or rejects gives a ConfigError with the same cause, also when each key has a default', async () => {
    const thrown = new Error('disk is gone');
    const rejected = { code: 'EACCES' };
    const throwing = assertFailure(await run(config(WithDefaults, () => throwNow(thrown))));
    const rejecting = assertFailure(
      await run(
        config(WithDefaults, async () => {
          await flushAll(1);
          return throwNow(rejected);
        }),
      ),
    );
    expect(throwing).toBeInstanceOf(ConfigError);
    expect(rejecting).toBeInstanceOf(ConfigError);
    expect(throwing.cause).toBe(thrown);
    expect(rejecting.cause).toBe(rejected);
    expect([throwing.issues, rejecting.issues]).toStrictEqual([
      [{ message: SOURCE_FAILED, path: [] }],
      [{ message: SOURCE_FAILED, path: [] }],
    ]);
  });

  it('[CNFG-05] [regression] a ConfigError that a source throws, rejects with, returns or resolves with is the failure itself and the validator is not called', async () => {
    const given = new ConfigError({ issues: [{ message: 'no file', path: ['file'] }] });
    const sources: Readonly<Record<string, SourceFunction>> = {
      throws: () => throwNow(given),
      rejects: async () => {
        await flushAll(1);
        return throwNow(given);
      },
      returns: () => given,
      resolves: async () => Promise.resolve(given),
    };
    const { schema, seen } = recorder();
    const same: (readonly [string, boolean])[] = [];
    for (const [form, source] of Object.entries(sources)) {
      same.push([form, assertFailure(await run(config(schema, source))) === given]);
    }
    expect(same).toStrictEqual([
      ['throws', true],
      ['rejects', true],
      ['returns', true],
      ['resolves', true],
    ]);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-08] [regression] an abort while the source is pending ends aborted at once and a late answer changes nothing', async () => {
    const answer = deferred<ConfigRecord>();
    const { schema, seen } = recorder();
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(
      config(schema, async () => answer.promise),
      {},
      { signal: controller.signal },
    );
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    controller.abort(stop);
    await flushAll();
    expect(probe.isDone()).toBe(true);
    answer.resolve({ HOST: 'late.local' });
    await flushAll();
    expect(reasonOf(await running)).toBe(stop);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-09] [regression] an abort while the validator is pending ends aborted at once', async () => {
    const answer = deferred<StandardResult<string>>();
    const calls: unknown[] = [];
    const slow = validator<string>(async (value) => {
      calls.push(value);
      return answer.promise;
    });
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(config(slow, { HOST: 'a.local' }), {}, { signal: controller.signal });
    const probe = settledProbe(running);
    await flushAll();
    expect(calls).toHaveLength(1);
    expect(probe.isDone()).toBe(false);
    controller.abort(stop);
    await flushAll();
    expect(probe.isDone()).toBe(true);
    answer.resolve({ value: 'late' });
    await flushAll();
    expect(reasonOf(await running)).toBe(stop);
  });

  it('[CNFG-20] [regression] a thrown error whose name getter throws becomes the cause of one ConfigError', async () => {
    const hostile = new Error('hostile');
    Object.defineProperty(hostile, 'name', { get: () => throwNow(new Error('name exploded')) });
    const failure = assertFailure(await run(config(Host, () => throwNow(hostile))));
    expect(failure).toBeInstanceOf(ConfigError);
    expect(failure.cause === hostile).toBe(true);
    expect(failure.issues).toStrictEqual([{ message: SOURCE_FAILED, path: [] }]);
  });

  it('[CNFG-21] [regression] a record with the keys name and issues is data, not a failure, and each key is read once', async () => {
    const reads: string[] = [];
    const record = {
      get name(): string {
        reads.push('name');
        return 'ConfigError';
      },
      get issues(): readonly unknown[] {
        reads.push('issues');
        return [];
      },
    };
    const { schema, seen } = recorder();
    const direct = await run(config(schema, record));
    const returned = await run(config(schema, () => record));
    expect([direct.kind, returned.kind]).toStrictEqual(['ok', 'ok']);
    const data = withoutPrototype({ name: 'ConfigError', issues: [] });
    expect(seen).toStrictEqual([data, data]);
    expect(reads).toStrictEqual(['name', 'issues', 'name', 'issues']);
  });

  it('[CNFG-22] [regression] a thrown error with the name ConfigError and no list of issues becomes the cause of a new ConfigError', async () => {
    const bare = Object.assign(new Error('no list'), { name: 'ConfigError' });
    const text = Object.assign(new Error('text'), { name: 'ConfigError', issues: 'none' });
    for (const thrown of [bare, text]) {
      const failure = assertFailure(await run(config(Host, () => throwNow(thrown))));
      expect(failure).toBeInstanceOf(ConfigError);
      expect(failure.cause).toBe(thrown);
      expect(failure.issues).toStrictEqual([{ message: SOURCE_FAILED, path: [] }]);
    }
  });

  it('[CNFG-23] [regression] a late rejection of an abandoned source does not leak', async () => {
    const answer = deferred<ConfigRecord>();
    const stop = new Error('stop');
    const controller = abortController();
    const unhandled = await collectUnhandled(async () => {
      const target = config(Host, async () => answer.promise);
      const running = run(target, {}, { signal: controller.signal });
      await flushAll();
      controller.abort(stop);
      await flushAll();
      answer.reject(new Error('late failure'));
      await flushAll();
      expect(reasonOf(await running)).toBe(stop);
    });
    expect(unhandled).toStrictEqual([]);
  });

  it('[CNFG-29] abort wins when the pending source rejects with a distinct error during abort', async () => {
    const answer = deferred<ConfigRecord>();
    const { schema, seen } = recorder();
    const rejected: Error[] = [];
    const target = config(schema, (signal): ConfigRecord | Promise<ConfigRecord> => {
      onAbort(signal, () => {
        const failed = new Error('source stopped');
        rejected.push(failed);
        answer.reject(failed);
      });
      return answer.promise;
    });
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(target, {}, { signal: controller.signal });
    await flushAll();
    controller.abort(stop);
    const outcome = await running;
    expect(rejected).toHaveLength(1);
    expect(seen).toStrictEqual([]);
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(stop);
  });
});
