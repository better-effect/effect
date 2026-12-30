import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { early, flushAll, gate } from './support/async.ts';
import type { Gate } from './support/async.ts';
import { defectOf, suppressedOf } from './support/outcomes.ts';
import { failingRelease } from './support/resources.ts';

function releasedAfter(wait: Gate, thrown: Error | undefined): AsyncDisposable {
  return {
    [Symbol.asyncDispose]: async () => {
      await wait.promise;
      if (thrown !== undefined) panic(thrown);
    },
  };
}

interface Scenario {
  readonly held: readonly Error[];
  readonly lateError: Error;
  readonly eager?: boolean;
  readonly sibling?: (context: FactoryContext<Error>) => never;
}

function scenario({ held, lateError, eager = false, sibling }: Scenario) {
  const buildError = new Error('build failed');
  const reported: unknown[] = [];
  const brokenGate = gate();
  const lateGate = gate();
  const siblingGate = gate();
  const cleanupGate = gate();
  const app = wire(
    {
      first: () => releasedAfter(cleanupGate, held[0]),
      second: () => releasedAfter(cleanupGate, held[1]),
      broken: async () => {
        await brokenGate.promise;
        return panic(buildError);
      },
      late: async () => {
        await lateGate.promise;
        return failingRelease([], 'late', lateError);
      },
      sibling: async (_deps: object, context: FactoryContext<Error>) => {
        await siblingGate.promise;
        return sibling === undefined ? 'sibling' : sibling(context);
      },
    },
    {
      eager,
      onError: (error) => {
        reported.push(error);
      },
    },
  );
  const releaseLateWhileCleaning = async (): Promise<void> => {
    await flushAll();
    brokenGate.resolve();
    await flushAll();
    lateGate.resolve();
    await flushAll();
  };
  return { app, buildError, reported, siblingGate, cleanupGate, releaseLateWhileCleaning };
}

describe('wire/error reporter with one error object in two places', () => {
  it.each(['defect', 'typed failure'] as const)(
    '[OER-15] does not report a late disposal error that a sibling %s then gives to the run',
    async (kind) => {
      const shared = new Error('shared');
      const at = scenario({
        held: [],
        lateError: shared,
        sibling: (context) => (kind === 'defect' ? panic(shared) : context.fail(shared)),
      });
      const pending = early(run(at.app));
      await at.releaseLateWhileCleaning();
      at.siblingGate.resolve();
      await flushAll();
      at.cleanupGate.resolve();
      const outcome = await pending;
      expect(defectOf(outcome)).toBe(at.buildError);
      expect(suppressedOf(outcome)[0]).toBe(shared);
      await flushAll();
      expect(at.reported).toStrictEqual([]);
    },
  );

  it('[OER-16] does not report a late disposal error that the combined defect of the run holds', async () => {
    const shared = new Error('shared');
    const at = scenario({ held: [shared], lateError: shared });
    const pending = early(run(at.app));
    await at.releaseLateWhileCleaning();
    at.siblingGate.resolve();
    at.cleanupGate.resolve();
    const combined = defectOf(await pending);
    assert(combined instanceof SuppressedError);
    expect(combined.error).toBe(shared);
    expect(combined.suppressed).toBe(at.buildError);
    await flushAll();
    expect(at.reported).toStrictEqual([]);
  });

  it('[OER-17] reports only the combined defect of an eager build that no run received', async () => {
    const shared = new Error('shared');
    const at = scenario({ held: [shared], lateError: shared, eager: true });
    await at.releaseLateWhileCleaning();
    at.siblingGate.resolve();
    at.cleanupGate.resolve();
    await at.app[Symbol.asyncDispose]();
    expect(at.reported).toHaveLength(1);
    const combined = at.reported[0];
    assert(combined instanceof SuppressedError);
    expect(combined.error).toBe(shared);
    expect(combined.suppressed).toBe(at.buildError);
  });

  it('[OER-18] does not report the combined defect of the run when a sibling rejects with it', async () => {
    const received: { defect?: unknown } = {};
    const lateError = new Error('late');
    const at = scenario({
      held: [new Error('cleanup')],
      lateError,
      sibling: () => panic(received.defect),
    });
    const pending = early(run(at.app));
    await at.releaseLateWhileCleaning();
    at.cleanupGate.resolve();
    received.defect = defectOf(await pending);
    expect(received.defect).toBeInstanceOf(SuppressedError);
    at.siblingGate.resolve();
    await flushAll();
    expect(at.reported).toStrictEqual([lateError]);
    expect(at.reported[0]).toBe(lateError);
  });

  it('[OER-19] does not report a late disposal error that one of two failed cleanups gives to the run', async () => {
    const shared = new Error('shared');
    const other = new Error('other');
    const at = scenario({ held: [shared, other], lateError: shared });
    const pending = early(run(at.app));
    await at.releaseLateWhileCleaning();
    at.siblingGate.resolve();
    at.cleanupGate.resolve();
    const combined = defectOf(await pending);
    assert(combined instanceof SuppressedError);
    expect(combined.suppressed).toBe(at.buildError);
    const cleanup: unknown = combined.error;
    assert(cleanup instanceof SuppressedError);
    expect(cleanup.error).toBe(shared);
    expect(cleanup.suppressed).toBe(other);
    await flushAll();
    expect(at.reported).toStrictEqual([]);
  });
});
