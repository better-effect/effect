import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Op } from '../../kernel/src/types.ts';
import { all } from '../src/all.ts';
import { THENABLE_RESOURCE_MESSAGE, ThenableResource, resource } from '../src/resource.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  defectOf,
  failing,
  failureOf,
  flushAll,
  returning,
  settledPlain,
  suppressedOf,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { recordingAny, thenableGetter, thenableWith } from './support/resource.ts';
import { start } from './support/started.ts';

const LOST = 'lost-failure';
const HALT = 'halt';
const nothing = (): undefined => undefined;

function holding<A, E>(res: Op<A, E>): Op<A, E> {
  return op<{ errors: E }>('holding')(async (ctx) => await ctx.use(res));
}

describe('resource/endings', () => {
  it('[B-Cause-coreconc01-03] [regression] errors lost inside a failing acquire reach the caller', async () => {
    const outcome = await settledPlain(
      holding(resource(all([failing('first'), failing(LOST)]), nothing)),
    );
    expect(outcome.kind).toBe('failure');
    expect(failureOf(outcome)).toBe('first');
    expect(suppressedOf(outcome)).toStrictEqual([LOST]);
  });

  it('[B-Cause-coreconc01-03] [regression] errors lost inside a throwing acquire reach the caller', async () => {
    const boom = new Error('boom-in-acquire');
    const outcome = await settledPlain(
      holding(resource(all([failing(LOST), throwing(boom)]), nothing)),
    );
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toStrictEqual([LOST]);
  });

  it('[B-Effect-coreconc01-07] [regression] a defect of an acquire that ends after the abort keeps the reason as lost error', async () => {
    const gate = deferred<undefined>();
    const boom = new Error('boom-late');
    const acquiring = op('acquiring')(async (ctx) => {
      await gate.promise;
      return ctx.use(throwing(boom));
    });
    const started = await start(holding(resource(acquiring, nothing)));
    started.controller.abort(HALT);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await started.pending;
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toStrictEqual([HALT]);
  });

  it('[B-Effect-coreconc01-07] [regression] a release that throws after the acquire ended aborted keeps the reason as lost error', async () => {
    const gate = deferred<undefined>();
    const boom = new Error('boom-release');
    const acquiring = op('acquiring')(async () => {
      await gate.promise;
      return 1;
    });
    const started = await start(holding(resource(acquiring, () => throwNow(boom))));
    started.controller.abort(HALT);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await started.pending;
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toStrictEqual([HALT]);
  });

  it('[B-Effect-coreconc01-26] [regression] a release past its deadline after the acquire ended aborted is a defect with the reason as lost error', async () => {
    const gate = deferred<undefined>();
    const hold = deferred<undefined>();
    const acquiring = op('acquiring')(async () => {
      await gate.promise;
      return 1;
    });
    const started = await start(
      holding(resource(acquiring, async () => hold.promise, { releaseDeadline: 50 })),
    );
    started.controller.abort(HALT);
    await flushAll();
    gate.resolve(undefined);
    await flushAll();
    await started.clock.advance(50);
    const outcome = await started.pending;
    expect(defectOf(outcome)).toBeInstanceOf(Error);
    expect(suppressedOf(outcome)).toStrictEqual([HALT]);
    hold.resolve(undefined);
  });

  it('[B-Effect-coreconc01-26] [new] the release deadline defect names the limit that was passed', async () => {
    const hold = deferred<undefined>();
    const disposing = op('disposing')(async (ctx) => {
      await ctx.use(resource(returning(1), async () => hold.promise, { releaseDeadline: 50 }));
      return 'done';
    });
    const started = await start(disposing);
    await flushAll();
    await started.clock.advance(50);
    const defect = defectOf(await started.pending);
    hold.resolve(undefined);
    expect(defect).toBeInstanceOf(Error);
    expect(defect instanceof Error ? defect.name : undefined).toBe('ResourceReleaseTimeoutError');
    expect(defect instanceof Error ? defect.message : undefined).toBe(
      'release did not finish within 50 ms',
    );
    expect(defect instanceof Error ? Reflect.get(defect, 'ms') : undefined).toBe(50);
  });

  it('[B-Effect-coreconc01-77] [regression] acquire sees the attempt of the caller', async () => {
    const reading = op('reading')(async (ctx) => Promise.resolve(ctx.attempt));
    const result = await run(holding(resource(reading, nothing)), {}, { attempt: 3 });
    expect(result.kind === 'ok' ? result.value : undefined).toBe(3);
  });

  it('[DL-260] two releases that throw: both run, the last acquired first, and the ending is that defect with the other error listed', async () => {
    const ea = new Error('release-a');
    const eb = new Error('release-b');
    const log: string[] = [];
    const make = (label: string, thrown: Error): Op<number, unknown> =>
      resource(returning(1), () => {
        log.push(label);
        throwNow(thrown);
      });
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await ctx.use(make('a', ea));
      await ctx.use(make('b', eb));
      return 'done';
    });
    expect(await run(block)).toStrictEqual({ kind: 'defect', defect: eb, errors: [ea] });
    expect(log).toStrictEqual(['b', 'a']);
  });

  it('[DL-260] a body that throws and two releases that throw: the last release is the defect and the body error leads the errors', async () => {
    const ea = new Error('release-a');
    const eb = new Error('release-b');
    const bodyError = new Error('body');
    const make = (thrown: Error): Op<number, unknown> =>
      resource(returning(1), () => throwNow(thrown));
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await ctx.use(make(ea));
      await ctx.use(make(eb));
      return throwNow(bodyError);
    });
    expect(await run(block)).toStrictEqual({
      kind: 'defect',
      defect: eb,
      errors: [bodyError, ea],
    });
  });

  it('[DL-357] a value with a callable then ends the op as the defect ThenableResource after one release', async () => {
    const reads: string[] = [];
    const release = recordingAny();
    const value = thenableGetter(() => {
      reads.push('then');
      return () => undefined;
    });
    const outcome = await run(holding(resource(returning<unknown>(value), release.fn)));
    expect(outcome.kind).toBe('defect');
    const defect = defectOf(outcome);
    expect(defect).toBeInstanceOf(ThenableResource);
    expect(defect instanceof ThenableResource ? defect.name : undefined).toBe('ThenableResource');
    expect(defect instanceof ThenableResource ? defect.message : undefined).toBe(
      THENABLE_RESOURCE_MESSAGE,
    );
    expect(release.calls).toStrictEqual([[value]]);
    expect(reads).toStrictEqual(['then']);
  });

  it('[DL-357] a function value with a callable then is also refused', async () => {
    const release = recordingAny();
    const value = thenableWith(
      () => 1,
      () => undefined,
    );
    const outcome = await run(holding(resource(returning<unknown>(value), release.fn)));
    expect(defectOf(outcome)).toBeInstanceOf(ThenableResource);
    expect(release.calls).toHaveLength(1);
  });

  it('[DL-357] a thenable value whose release throws X ends as ThenableResource and lists X', async () => {
    const thrown = new Error('release-x');
    const value = thenableWith({}, () => undefined);
    const outcome = await run(holding(resource(returning<unknown>(value), () => throwNow(thrown))));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBeInstanceOf(ThenableResource);
    expect(outcome.kind === 'defect' ? outcome.errors : undefined).toStrictEqual([thrown]);
  });

  it('[DL-357] a then getter that throws T is released and rethrown as the defect', async () => {
    const thrown = new Error('getter-t');
    const release = recordingAny();
    const value = thenableGetter(() => throwNow(thrown));
    const outcome = await run(holding(resource(returning<unknown>(value), release.fn)));
    expect(outcome).toStrictEqual({ kind: 'defect', defect: thrown });
    expect(release.calls).toHaveLength(1);
  });

  it('[DL-357] a value whose then is not callable is delivered like any plain value', async () => {
    const release = recordingAny();
    const value = thenableWith({}, 5);
    const block = op('block')(async (ctx) => {
      const held = await ctx.use(resource(returning<unknown>(value), release.fn));
      return held === value;
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: true });
    expect(release.calls).toStrictEqual([[value]]);
  });

  it('[DL-357] a plain value without a then member is delivered and released at the end of the op', async () => {
    const release = recordingAny();
    const value = { query: 1 };
    const outcome = await run(holding(resource(returning<unknown>(value), release.fn)));
    expect(outcome).toStrictEqual({ kind: 'ok', value });
    expect(release.calls).toStrictEqual([[value]]);
  });
});
