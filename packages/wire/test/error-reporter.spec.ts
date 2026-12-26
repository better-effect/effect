import assert from 'node:assert/strict';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { ErrorReporter, FactoryContext, WireOptions } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flushAll, gate } from './support/async.ts';
import { defectOf, reasonOf, valueOf } from './support/outcomes.ts';
import { failingRelease } from './support/resources.ts';
import { expectMutual } from './support/types.ts';

let reportErrorDescriptor: PropertyDescriptor | undefined;

afterEach(() => {
  rs.restoreAllMocks();
  if (reportErrorDescriptor === undefined) {
    Reflect.deleteProperty(globalThis, 'reportError');
  } else {
    Object.defineProperty(globalThis, 'reportError', reportErrorDescriptor);
  }
  reportErrorDescriptor = undefined;
});

function setReportError(value: unknown): void {
  reportErrorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'reportError');
  Object.defineProperty(globalThis, 'reportError', { configurable: true, value });
}

describe('wire/error reporter', () => {
  it.each([
    {
      kind: 'defect' as const,
      make: (error: Error, fail: FactoryContext<Error>['fail']) => {
        void fail;
        return panic(error);
      },
    },
    {
      kind: 'typed failure' as const,
      make: (error: Error, fail: FactoryContext<Error>['fail']) => fail(error),
    },
  ])('[OER-01] reports an abandoned build that ends late in a $kind', async ({ make }) => {
    const buildGate = gate();
    const reported: unknown[] = [];
    const lateError = new Error('late build failure');
    const controller = abortController();
    const app = wire(
      {
        value: async (_deps: object, context: FactoryContext<Error>) => {
          await buildGate.promise;
          return make(lateError, context.fail);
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
  });

  it('[OER-02] reports the defect with a cleanup error after gated cleanup drains', async () => {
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
    controller.abort(new Error('caller left'));
    cleanupGate.resolve();
    await pending;
    await flushAll();
    expect(reported).toHaveLength(1);
    const combined = reported[0];
    assert(combined instanceof SuppressedError);
    expect(combined.error).toBe(cleanupError);
    expect(combined.suppressed).toBe(defect);
  });

  it('[OER-03] reports a late value disposal rejection after the run received the build defect', async () => {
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

  it('[OER-04] reports a provisional attempt disposal rejection after its build closes', async () => {
    const provisionalGate = gate();
    const reported: unknown[] = [];
    const buildError = new Error('attempt failed');
    const cleanupError = new Error('provisional disposal failed');
    const app = wire(
      {
        broken: () => panic(buildError),
        provisional: async () => {
          await provisionalGate.promise;
          return failingRelease([], 'provisional', cleanupError);
        },
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    expect(defectOf(await run(app))).toBe(buildError);
    provisionalGate.resolve();
    await flushAll();
    expect(reported).toStrictEqual([cleanupError]);
    expect(reported[0]).toBe(cleanupError);
  });

  it.each([
    {
      kind: 'defect' as const,
      make: (error: Error, fail: FactoryContext<Error>['fail']) => {
        void fail;
        return panic(error);
      },
    },
    {
      kind: 'typed failure' as const,
      make: (error: Error, fail: FactoryContext<Error>['fail']) => fail(error),
    },
  ])(
    '[OER-05] reports an eager $kind only after both disposals with retry and keep',
    async ({ make }) => {
      for (const onBuildFailure of ['retry', 'keep'] as const) {
        const error = new Error(`${onBuildFailure} eager failure`);
        const reported: unknown[] = [];
        const app = wire(
          { value: (_deps: object, context: FactoryContext<Error>) => make(error, context.fail) },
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
        await app[Symbol.asyncDispose]();
        expect(reported).toStrictEqual([error]);
        expect(reported[0]).toBe(error);
      }
    },
  );

  it('[OER-06] uses globalThis.reportError when it is a function', async () => {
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

  it('[OER-07] uses console.error when globalThis.reportError is not a function', async () => {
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

  it('[OER-09] [regression] does not report a failure another caller receives or an abort reason', async () => {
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

    const abortReason = new Error('factory abort reason');
    const rejected = wire(
      {
        value: async () => {
          return Promise.reject(abortReason);
        },
      },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    await run(rejected);
    await rejected[Symbol.asyncDispose]();
    expect(reported).toStrictEqual([]);
  });

  it('[OER-10] reports a sibling factory failure after the run has the first failure', async () => {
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

  it('[OER-11] [DL-375] keeps outcomes when onError throws and reports both errors', async () => {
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

  it('[OER-12] reads the onError getter once and keeps the first reporter', async () => {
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
    valueOf(await run(app));
    // @ts-expect-error -- a reporter must be a function that receives an unknown error
    wire({ value: () => 1 }, { onError: 'report' });
  });

  it('[OER-14] rebuilds after a kept abandoned build ends in a cleanup error', async () => {
    const buildGate = gate();
    const reported: unknown[] = [];
    const cleanupError = new Error('abandoned cleanup failure');
    const controller = abortController();
    let builds = 0;
    const app = wire(
      {
        value: async () => {
          builds += 1;
          if (builds === 1) await buildGate.promise;
          return failingRelease([], `resource-${String(builds)}`, cleanupError);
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
    buildGate.resolve();
    await flushAll();
    expect(reported).toStrictEqual([cleanupError]);
    expect(reported[0]).toBe(cleanupError);
    valueOf(await run(app));
    expect(builds).toBe(2);
  });
});
