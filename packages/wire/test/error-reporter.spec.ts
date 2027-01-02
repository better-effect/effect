import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flushAll, gate } from './support/async.ts';
import { defectOf, reasonOf } from './support/outcomes.ts';
import { FLUSHES, tolerate } from './support/provisional-log.ts';
import { failingRelease } from './support/resources.ts';

describe('wire/error reporter', () => {
  it.each(['defect', 'typed failure'] as const)(
    '[OER-01] [regression] reports an abandoned build that ends late in a %s',
    async (kind) => {
      const buildGate = gate();
      const reported: unknown[] = [];
      const lateError = new Error('late build failure');
      const controller = abortController();
      const app = wire(
        {
          value: async (_deps: object, context: FactoryContext<Error>) => {
            await buildGate.promise;
            return kind === 'defect' ? panic(lateError) : context.fail(lateError);
          },
        },
        {
          onError: (error) => {
            reported.push(error);
          },
        },
      );
      const pending = early(run(app, {}, { signal: controller.signal }));
      await flushAll();
      const abortReason = new Error('caller left');
      controller.abort(abortReason);
      expect(reasonOf(await pending)).toBe(abortReason);
      buildGate.resolve();
      await flushAll();
      expect(reported).toStrictEqual([lateError]);
      expect(reported[0]).toBe(lateError);
    },
  );

  it('[OER-02] [regression] reports the defect with a cleanup error after gated cleanup drains', async () => {
    const cleanupGate = gate();
    const reported: unknown[] = [];
    const defect = new Error('build defect');
    const cleanupError = new Error('cleanup defect');
    const controller = abortController();
    const app = wire(
      {
        resource: () => ({
          [Symbol.asyncDispose]: async () => {
            await cleanupGate.promise;
            return Promise.reject(cleanupError);
          },
        }),
        broken: () => panic(defect),
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    const pending = early(run(app, {}, { signal: controller.signal }));
    await flushAll();
    const abortReason = new Error('caller left');
    controller.abort(abortReason);
    cleanupGate.resolve();
    const outcome = await pending;
    const reportedWhenSettled = [...reported];
    expect(reportedWhenSettled).toHaveLength(1);
    expect(reasonOf(outcome)).toBe(abortReason);
    await flushAll();
    expect(reported).toHaveLength(1);
    const combined = reported[0];
    assert(combined instanceof SuppressedError);
    expect(combined.error).toBe(cleanupError);
    expect(combined.suppressed).toBe(defect);
  });

  it('[OER-03] [regression] reports a late value disposal rejection after the run received the build defect', async () => {
    const lateGate = gate();
    const reported: unknown[] = [];
    const buildError = new Error('build failed');
    const cleanupError = new Error('late cleanup failed');
    const app = wire(
      {
        broken: () => panic(buildError),
        late: async () => {
          await lateGate.promise;
          return failingRelease([], 'late', cleanupError);
        },
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    expect(defectOf(await run(app))).toBe(buildError);
    lateGate.resolve();
    await flushAll();
    expect(reported).toStrictEqual([cleanupError]);
    expect(reported[0]).toBe(cleanupError);
  });

  it('[OER-04] [regression] reports a provisional attempt disposal rejection after its build closes', async () => {
    const slowGate = gate();
    const brokenGate = gate();
    const reported: unknown[] = [];
    const log: string[] = [];
    const buildError = new Error('attempt failed');
    const cleanupError = new Error('provisional disposal failed');
    let attempts = 0;
    const app = wire(
      {
        provisional: async (deps: { readonly slow: string }) => {
          attempts += 1;
          const first = attempts === 1;
          await tolerate(() => deps.slow);
          return first ? failingRelease(log, 'provisional', cleanupError) : 'provisional';
        },
        slow: async () => {
          await slowGate.promise;
          return 'slow';
        },
        broken: async () => {
          await brokenGate.promise;
          return panic(buildError);
        },
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    const pending = early(run(app));
    await flushAll(FLUSHES);
    slowGate.resolve();
    await flushAll(FLUSHES);
    brokenGate.resolve();
    expect(defectOf(await pending)).toBe(buildError);
    await flushAll(FLUSHES);
    expect(attempts).toBe(2);
    expect(log).toStrictEqual(['acquire provisional', 'release provisional']);
    expect(reported).toStrictEqual([cleanupError]);
    expect(reported[0]).toBe(cleanupError);
  });

  it.each([
    ['defect', 'retry'],
    ['defect', 'keep'],
    ['typed failure', 'retry'],
    ['typed failure', 'keep'],
  ] as const)(
    '[OER-05] [regression] reports an eager %s with %s once, by the first disposal',
    async (kind, onBuildFailure) => {
      const error = new Error('eager failure');
      const reported: unknown[] = [];
      const app = wire(
        {
          value: (_deps: object, context: FactoryContext<Error>) =>
            kind === 'defect' ? panic(error) : context.fail(error),
        },
        {
          eager: true,
          onBuildFailure,
          onError: (item) => {
            reported.push(item);
          },
        },
      );
      await flushAll();
      expect(reported).toStrictEqual([]);
      await app[Symbol.asyncDispose]();
      expect(reported).toStrictEqual([error]);
      expect(reported[0]).toBe(error);
      await app[Symbol.asyncDispose]();
      expect(reported).toStrictEqual([error]);
    },
  );
});
