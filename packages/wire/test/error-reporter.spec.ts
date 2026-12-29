import assert from 'node:assert/strict';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { ErrorReporter, FactoryContext, WireOptions } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flushAll, gate } from './support/async.ts';
import { defectOf, reasonOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { FLUSHES, tolerate } from './support/provisional-log.ts';
import { failingRelease } from './support/resources.ts';
import { expectMutual } from './support/types.ts';

let restoreReportError: (() => void) | undefined;

afterEach(() => {
  rs.restoreAllMocks();
  restoreReportError?.();
  restoreReportError = undefined;
});

function setReportError(value: unknown): void {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'reportError');
  restoreReportError = () => {
    if (original === undefined) Reflect.deleteProperty(globalThis, 'reportError');
    else Object.defineProperty(globalThis, 'reportError', original);
  };
  Object.defineProperty(globalThis, 'reportError', { configurable: true, value });
}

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

  it('[OER-06] [regression] uses globalThis.reportError when it is a function', async () => {
    const error = new Error('default report');
    const reported: unknown[] = [];
    setReportError((value: unknown) => {
      reported.push(value);
    });
    const consoleError = rs.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = wire({ value: () => panic(error) }, { eager: true });
    await flushAll();
    await app[Symbol.asyncDispose]();
    expect(reported).toStrictEqual([error]);
    expect(reported[0]).toBe(error);
    expect(consoleError.mock.calls).toStrictEqual([]);
  });

  it('[OER-07] [regression] uses console.error when globalThis.reportError is not a function', async () => {
    const error = new Error('console report');
    setReportError('not a function');
    const consoleError = rs.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = wire({ value: () => panic(error) }, { eager: true });
    await flushAll();
    await app[Symbol.asyncDispose]();
    expect(consoleError.mock.calls).toStrictEqual([[error]]);
  });

  it.each([
    { mode: 'lazy', options: {} },
    { mode: 'eager retry', options: { eager: true, onBuildFailure: 'retry' as const } },
    { mode: 'eager keep', options: { eager: true, onBuildFailure: 'keep' as const } },
  ])(
    '[OER-08] [regression] does not report a $mode failure received by a run',
    async ({ options }) => {
      const reported: unknown[] = [];
      const error = new Error('received failure');
      const app = wire(
        { value: () => panic(error) },
        {
          ...options,
          onError: (item) => {
            reported.push(item);
          },
        },
      );
      expect(defectOf(await run(app))).toBe(error);
      await app[Symbol.asyncDispose]();
      expect(reported).toStrictEqual([]);
    },
  );

  it('[OER-09] [regression] does not report a failure another caller receives or the echo of an abort reason', async () => {
    const reported: unknown[] = [];
    const buildGate = gate();
    const failure = new Error('shared failure');
    const controller = abortController();
    const app = wire(
      {
        value: async () => {
          await buildGate.promise;
          return panic(failure);
        },
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    const leaving = early(run(app, {}, { signal: controller.signal }));
    const receiving = early(run(app));
    await flushAll();
    controller.abort(new Error('first caller abort'));
    await leaving;
    buildGate.resolve();
    expect(defectOf(await receiving)).toBe(failure);
    expect(reported).toStrictEqual([]);

    const echoGate = gate();
    const echoController = abortController();
    let echoed = false;
    const echoing = wire(
      {
        value: async (_deps: object, context: FactoryContext) => {
          await echoGate.promise;
          echoed = context.signal.aborted;
          context.signal.throwIfAborted();
          return 'value';
        },
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    const echoLeaving = early(run(echoing, {}, { signal: echoController.signal }));
    await flushAll();
    const abortReason = new Error('second caller abort');
    echoController.abort(abortReason);
    expect(reasonOf(await echoLeaving)).toBe(abortReason);
    echoGate.resolve();
    await flushAll();
    await echoing[Symbol.asyncDispose]();
    expect(echoed).toBe(true);
    expect(reported).toStrictEqual([]);
  });

  it('[OER-10] [regression] reports a sibling factory failure after the run has the first failure', async () => {
    const siblingGate = gate();
    const reported: unknown[] = [];
    const first = new Error('first factory failure');
    const later = new Error('sibling factory failure');
    const app = wire(
      {
        first: () => panic(first),
        sibling: async () => {
          await siblingGate.promise;
          return panic(later);
        },
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    expect(defectOf(await run(app))).toBe(first);
    siblingGate.resolve();
    await flushAll();
    expect(reported).toStrictEqual([later]);
    expect(reported[0]).toBe(later);
  });

  it('[OER-11] [regression] keeps outcomes when onError throws and reports both errors', async () => {
    const buildGate = gate();
    const original = new Error('abandoned build failure');
    const thrown = new Error('reporter threw');
    const defaultReports: unknown[] = [];
    const controller = abortController();
    setReportError((error: unknown) => {
      defaultReports.push(error);
    });
    const app = wire(
      {
        value: async () => {
          await buildGate.promise;
          return panic(original);
        },
      },
      {
        onError: () => {
          return panic(thrown);
        },
      },
    );
    const pending = early(run(app, {}, { signal: controller.signal }));
    await flushAll();
    const abortReason = new Error('caller abort');
    controller.abort(abortReason);
    expect(reasonOf(await pending)).toBe(abortReason);
    buildGate.resolve();
    await flushAll();
    await expect(app[Symbol.asyncDispose]()).resolves.toBeUndefined();
    expect(defaultReports).toStrictEqual([original, thrown]);
    expect(defaultReports[0]).toBe(original);
    expect(defaultReports[1]).toBe(thrown);
  });

  it('[OER-12] [regression] reads the onError getter once and keeps the first reporter', async () => {
    const firstReports: unknown[] = [];
    const laterReports: unknown[] = [];
    const error = new Error('getter report');
    let reads = 0;
    let current: ErrorReporter = (value) => {
      firstReports.push(value);
    };
    const options: WireOptions = {
      eager: true,
      get onError() {
        reads += 1;
        return current;
      },
    };
    const app = wire({ value: () => panic(error) }, options);
    current = (value) => {
      laterReports.push(value);
    };
    await flushAll();
    await app[Symbol.asyncDispose]();
    expect(reads).toBe(1);
    expect(firstReports).toStrictEqual([error]);
    expect(laterReports).toStrictEqual([]);
  });

  it('[OER-13] [regression] exposes the optional reporter type and accepts a call without it', async () => {
    expectMutual<ErrorReporter, NonNullable<WireOptions['onError']>>();
    const app = wire({ value: () => 1 });
    assertOk(await run(app));
    // @ts-expect-error -- a reporter must be a function that receives an unknown error
    wire({ value: () => 1 }, { onError: 'report' });
  });

  it('[OER-14] [regression] with keep, rebuilds after an abandoned build ends in a cleanup error', async () => {
    const slowGate = gate();
    const reported: unknown[] = [];
    const cleanupError = new Error('abandoned cleanup failure');
    const controller = abortController();
    let builds = 0;
    const app = wire(
      {
        resource: () => {
          builds += 1;
          return failingRelease([], 'resource', cleanupError);
        },
        slow: async () => {
          await slowGate.promise;
          return 'slow';
        },
      },
      {
        onBuildFailure: 'keep',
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
    const reportedAtLeave = [...reported];
    slowGate.resolve();
    await flushAll();
    const next = await run(app);
    expect(next.kind).toBe('ok');
    expect(builds).toBe(2);
    expect(reportedAtLeave).toStrictEqual([cleanupError]);
    expect(reported).toStrictEqual([cleanupError]);
    expect(reported[0]).toBe(cleanupError);
  });
});
