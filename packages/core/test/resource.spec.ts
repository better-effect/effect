import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Result } from '../../kernel/src/result.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import {
  defectOf,
  failing,
  reasonOf,
  returning,
  spy,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { resource } from '../src/resource.ts';
import {
  SPEC_TIMEOUT_MS,
  handleOf,
  recordingRelease,
  started,
  usingBlock,
} from './support/resource.ts';
import type { Ctx, Handle } from './support/resource.ts';

describe('core/resource', () => {
  it('[B-Effect-coreconc01-77] the using code value is the result and release runs once afterwards', async () => {
    const log: string[] = [];
    const res = resource(returning(handleOf('db')), () => {
      log.push('release');
    });
    const block = usingBlock(res, (value) => Promise.resolve(value.id === 'db' ? 42 : 0));
    expect(await run(block)).toEqual({ kind: 'ok', value: 42 });
    expect(log).toEqual(['release']);
  });

  it('[B-Effect-coreconc01-08] release gets exactly the acquired value and nothing else, also when the using code throws', async () => {
    const acquired = handleOf('db');
    const release = recordingRelease();
    const broke = new Error('use-broke');
    const block = usingBlock(resource(returning(acquired), release.fn), () => throwNow(broke));
    const outcome = await run(block);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(broke);
    expect(release.calls).toHaveLength(1);
    expect(release.calls[0]).toHaveLength(1);
    expect(release.calls[0]?.[0]).toBe(acquired);
  });

  it(
    '[B-Effect-coreconc01-60] aborted using code still releases the value 123 and the run ends aborted',
    async () => {
      const controller = abortController();
      const calls: unknown[][] = [];
      const res = resource(returning(123), (...args: unknown[]) => {
        calls.push(args);
      });
      const block = usingBlock(res, (_value, ctx) => untilAborted(ctx.signal));
      const { pending } = await started(block, { signal: controller.signal });
      controller.abort('halt');
      const outcome = await pending;
      expect(calls).toEqual([[123]]);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-77] a typed failure of the using code is kept and release still runs', async () => {
    const failure = { code: 'E' };
    const release = recordingRelease();
    const block = usingBlock(resource(returning(handleOf('db')), release.fn), (_value, ctx) =>
      Promise.resolve(ctx.fail(failure)),
    );
    const outcome = await run(block);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' ? outcome.error : undefined).toBe(failure);
    expect(release.calls).toHaveLength(1);
  });

  const endingRows: ReadonlyArray<{
    readonly ending: string;
    readonly body: (ctx: Ctx) => Promise<unknown>;
    readonly abort: boolean;
    readonly expected: (thrown: Error) => Result<unknown, unknown>;
  }> = [
    {
      ending: 'returning "v"',
      body: () => Promise.resolve('v'),
      abort: false,
      expected: () => ({ kind: 'ok', value: 'v' }),
    },
    {
      ending: 'failing with "e"',
      body: (ctx) => Promise.resolve(ctx.fail('e')),
      abort: false,
      expected: () => ({ kind: 'failure', error: 'e' }),
    },
    {
      ending: 'throwing Error("d")',
      body: () => throwNow(new Error('d')),
      abort: false,
      expected: (thrown) => ({ kind: 'defect', defect: thrown }),
    },
    {
      ending: 'being aborted with "a"',
      body: (ctx) => untilAborted(ctx.signal),
      abort: true,
      expected: () => ({ kind: 'aborted', reason: 'a' }),
    },
  ];
  for (const row of endingRows) {
    it(
      `[B-Effect-coreconc01-77] [B-Effect-coreconc01-08] release runs exactly once for every ending of the using code: ${row.ending}`,
      async () => {
        const controller = abortController();
        const release = recordingRelease();
        const thrown = new Error('d');
        const body = row.ending.startsWith('throwing')
          ? (): Promise<unknown> => throwNow(thrown)
          : row.body;
        const block = usingBlock(resource(returning(handleOf('db')), release.fn), (_v, ctx) =>
          body(ctx),
        );
        const { pending } = await started(block, { signal: controller.signal });
        if (row.abort) controller.abort('a');
        const outcome = await pending;
        expect(release.calls).toHaveLength(1);
        expect(outcome).toEqual(row.expected(thrown));
        if (outcome.kind === 'defect') {
          expect(defectOf(outcome)).toBe(thrown);
        }
      },
      SPEC_TIMEOUT_MS,
    );
  }

  it('[B-Effect-coreconc01-77] the resource exposes .value and is an async disposable', async () => {
    const acquired = handleOf('db');
    const seen: { value?: Handle; dispose?: string } = {};
    const block = op('block')(async (ctx) => {
      const held = await ctx.use(resource(returning(acquired), () => undefined));
      seen.value = held.value;
      seen.dispose = typeof held[Symbol.asyncDispose];
      await held[Symbol.asyncDispose]();
    });
    expect((await run(block)).kind).toBe('ok');
    expect(seen.value).toBe(acquired);
    expect(seen.dispose).toBe('function');
  });

  it('[B-Effect-coreconc01-77] acquire fails: the op fails with that error, using code and release never run', async () => {
    const log: string[] = [];
    const res = resource(failing('no-connection'), () => {
      log.push('release');
    });
    const block = usingBlock(res, () => {
      log.push('using');
      return Promise.resolve(1);
    });
    expect(await run(block)).toEqual({
      kind: 'failure',
      error: 'no-connection',
    });
    expect(log).toEqual([]);
  });

  it('[B-Effect-coreconc01-77] acquire that throws is a defect and release does not run', async () => {
    const opened = new Error('open-failed');
    const release = recordingRelease();
    const block = usingBlock(resource(throwing(opened), release.fn), () => Promise.resolve(1));
    const outcome = await run(block);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(opened);
    expect(release.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-77] only release throws: the ending is a defect with that error', async () => {
    const closed = new Error('close-failed');
    const block = usingBlock(
      resource(returning(handleOf('db')), () => throwNow(closed)),
      () => Promise.resolve(1),
    );
    const outcome = await run(block);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(closed);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-77] release that rejects asynchronously is a defect, same as a throw', async () => {
    const late = new Error('late-close');
    const block = usingBlock(
      resource(returning(handleOf('db')), () => Promise.reject(late)),
      () => Promise.resolve(1),
    );
    const outcome = await run(block);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(late);
  });

  const invalidDeadlines: readonly number[] = [-1, Number.NaN];
  for (const releaseDeadline of invalidDeadlines) {
    it(`[B-Effect-coreconc01-77] an invalid releaseDeadline is a misuse defect at run time: ${String(releaseDeadline)}`, async () => {
      const acquire = spy(() => handleOf('db'));
      const acquiring = op('acquiring')(() => Promise.resolve(acquire.fn()));
      const outcome = await run(resource(acquiring, () => undefined, { releaseDeadline }));
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
      expect(acquire.calls).toHaveLength(0);
    });
  }
});
