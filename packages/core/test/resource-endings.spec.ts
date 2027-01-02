import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { all } from '../src/all.ts';
import { resource } from '../src/resource.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  defectOf,
  failing,
  flushAll,
  returning,
  settledPlain,
  suppressedOf,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { start } from './support/started.ts';

const LOST = 'lost-failure';
const HALT = 'halt';
const nothing = (): undefined => undefined;

describe('resource/endings', () => {
  it('[B-Cause-coreconc01-03] [regression] errors lost inside a failing acquire reach the caller', async () => {
    const outcome = await settledPlain(resource(all([failing('first'), failing(LOST)]), nothing));
    expect(outcome.kind).toBe('failure');
    expect(assertFailure(outcome)).toBe('first');
    expect(suppressedOf(outcome)).toStrictEqual([LOST]);
  });

  it('[B-Cause-coreconc01-03] [regression] errors lost inside a throwing acquire reach the caller', async () => {
    const boom = new Error('boom-in-acquire');
    const outcome = await settledPlain(resource(all([failing(LOST), throwing(boom)]), nothing));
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
    const started = await start(resource(acquiring, nothing));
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
    const started = await start(resource(acquiring, () => throwNow(boom)));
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
      resource(acquiring, async () => hold.promise, { releaseDeadline: 50 }),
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
      const held = await ctx.use(
        resource(returning(1), async () => hold.promise, { releaseDeadline: 50 }),
      );
      return held[Symbol.asyncDispose]();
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
    const result = await resource(reading, nothing)({}, { attempt: 3 });
    expect(result.kind === 'ok' ? result.value.value : undefined).toBe(3);
  });
});
