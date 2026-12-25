import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op } from '../../kernel/src/types.ts';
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
import { RESOURCE_OUTSIDE_OP_MESSAGE } from '../../kernel/src/internal/index.ts';
import { ResourceOutsideOp } from '../../kernel/src/resource-outside-op.ts';
import { all } from '../src/all.ts';
import { resource } from '../src/resource.ts';
import {
  SPEC_TIMEOUT_MS,
  handleOf,
  recordingRelease,
  usingBlock,
  withGates,
} from './support/resource.ts';
import type { Ctx, Handle } from './support/resource.ts';
import { started } from './support/started.ts';

describe('core/resource', () => {
  it('[B-Effect-coreconc01-77] the using code value is the result and release runs once afterwards', async () => {
    const log: string[] = [];
    const res = resource(returning(handleOf('db')), () => {
      log.push('release');
    });
    const block = usingBlock(res, (value) => (value.id === 'db' ? 42 : 0));
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: 42 });
    expect(log).toStrictEqual(['release']);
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
      const block = usingBlock(res, async (_value, ctx) => await untilAborted(ctx.signal));
      const { pending } = await started(block, { signal: controller.signal });
      controller.abort('halt');
      const outcome = await pending;
      expect(calls).toStrictEqual([[123]]);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-77] a typed failure of the using code is kept and release still runs', async () => {
    const failure = { code: 'E' };
    const release = recordingRelease();
    const block = usingBlock(resource(returning(handleOf('db')), release.fn), (_value, ctx) =>
      ctx.fail(failure),
    );
    const outcome = await run(block);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' ? outcome.error : undefined).toBe(failure);
    expect(release.calls).toHaveLength(1);
  });

  const endingRows: readonly {
    readonly ending: string;
    readonly body: (ctx: Ctx) => unknown;
    readonly abort: boolean;
    readonly expected: (thrown: Error) => Result<unknown, unknown>;
  }[] = [
    {
      ending: 'returning "v"',
      body: () => 'v',
      abort: false,
      expected: () => ({ kind: 'ok', value: 'v' }),
    },
    {
      ending: 'failing with "e"',
      body: (ctx) => ctx.fail('e'),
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
      body: async (ctx) => await untilAborted(ctx.signal),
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
        const body = row.ending.startsWith('throwing') ? (): unknown => throwNow(thrown) : row.body;
        const block = usingBlock(resource(returning(handleOf('db')), release.fn), (_v, ctx) =>
          body(ctx),
        );
        const { pending } = await started(block, { signal: controller.signal });
        if (row.abort) controller.abort('a');
        const outcome = await pending;
        expect(release.calls).toHaveLength(1);
        expect(outcome).toStrictEqual(row.expected(thrown));
        if (outcome.kind === 'defect') {
          expect(defectOf(outcome)).toBe(thrown);
        }
      },
      SPEC_TIMEOUT_MS,
    );
  }

  it('[DL-140] use gives back the acquired value itself, with no value member and no dispose member', async () => {
    const acquired = handleOf('db');
    const release = recordingRelease();
    const seen: { held?: Handle; releasedAtUse?: number } = {};
    const block = op('block')(async (ctx) => {
      const held = await ctx.use(resource(returning(acquired), release.fn));
      seen.held = held;
      seen.releasedAtUse = release.calls.length;
    });
    expect((await run(block)).kind).toBe('ok');
    expect(seen.held).toBe(acquired);
    expect(Object.keys(seen.held ?? {})).toStrictEqual(['id']);
    expect(seen.releasedAtUse).toBe(0);
  });

  it(
    '[DL-140] the release waits for the end of the op body and the op settles only after it',
    async () => {
      await withGates(['body'], async (gates) => {
        const release = recordingRelease();
        const acquired = handleOf('db');
        const block = op('block')(async (ctx) => {
          await ctx.use(resource(returning(acquired), release.fn));
          await gates['body']?.promise;
          return 'done';
        });
        const { pending, probe } = await started(block);
        expect(release.calls).toHaveLength(0);
        gates['body']?.resolve(undefined);
        const outcome = await pending;
        expect(probe.isDone()).toBe(true);
        expect(release.calls).toStrictEqual([[acquired]]);
        expect(outcome).toStrictEqual({ kind: 'ok', value: 'done' });
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it('[DL-140] a resource taken inside a child op is released when the child ends, before the parent goes on', async () => {
    const log: string[] = [];
    const child = op('child')(async (ctx) => {
      await ctx.use(
        resource(returning(handleOf('c')), () => {
          log.push('child:release');
        }),
      );
    });
    const parent = op('parent')(async (ctx) => {
      await ctx.use(child);
      log.push('parent:after');
    });
    expect((await run(parent)).kind).toBe('ok');
    expect(log).toStrictEqual(['child:release', 'parent:after']);
  });

  it('[DL-140] resources taken through all are released with the op, last acquired first', async () => {
    const log: string[] = [];
    const make = (label: string): Op<Handle, unknown> =>
      resource(returning(handleOf(label)), () => {
        log.push(`${label}:release`);
      });
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      const held = await ctx.use(all([make('a'), make('b')], { concurrency: 1 }));
      log.push('body:end');
      return held.map((entry) => entry.id);
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: ['a', 'b'] });
    expect(log).toStrictEqual(['body:end', 'b:release', 'a:release']);
  });

  const outsideRows: readonly {
    readonly how: string;
    readonly target: (res: Op<Handle, unknown>) => Op<unknown, unknown>;
  }[] = [
    { how: 'run(resource)', target: (res) => res },
    { how: 'run(all([resource]))', target: (res) => all([res]) },
  ];
  for (const row of outsideRows) {
    it(`[DL-260] no live op: ${row.how} ends with the defect ResourceOutsideOp and never opens or releases`, async () => {
      const acquire = spy(() => handleOf('db'));
      const release = recordingRelease();
      const acquiring = op('acquiring')(async () => await Promise.resolve(acquire.fn()));
      const outcome = await run(row.target(resource(acquiring, release.fn)));
      expect(outcome.kind).toBe('defect');
      const defect = defectOf(outcome);
      expect(defect).toBeInstanceOf(ResourceOutsideOp);
      expect(defect instanceof ResourceOutsideOp ? defect.name : undefined).toBe(
        'ResourceOutsideOp',
      );
      expect(defect instanceof ResourceOutsideOp ? defect.message : undefined).toBe(
        RESOURCE_OUTSIDE_OP_MESSAGE,
      );
      expect(acquire.calls).toHaveLength(0);
      expect(release.calls).toHaveLength(0);
    });
  }

  it('[DL-260] the resource op called directly rejects with ResourceOutsideOp and never opens', async () => {
    const acquire = spy(() => handleOf('db'));
    const acquiring = op('acquiring')(async () => await Promise.resolve(acquire.fn()));
    const target = resource(acquiring, () => undefined);
    await expect(target({}, undefined)).rejects.toBeInstanceOf(ResourceOutsideOp);
    expect(acquire.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-77] acquire fails: the op fails with that error, using code and release never run', async () => {
    const log: string[] = [];
    const res = resource(failing('no-connection'), () => {
      log.push('release');
    });
    const block = usingBlock(res, () => {
      log.push('using');
      return 1;
    });
    expect(await run(block)).toStrictEqual({
      kind: 'failure',
      error: 'no-connection',
    });
    expect(log).toStrictEqual([]);
  });

  it('[B-Effect-coreconc01-77] acquire that throws is a defect and release does not run', async () => {
    const opened = new Error('open-failed');
    const release = recordingRelease();
    const block = usingBlock(resource(throwing(opened), release.fn), () => 1);
    const outcome = await run(block);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(opened);
    expect(release.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-77] only release throws: the ending is a defect with that error', async () => {
    const closed = new Error('close-failed');
    const block = usingBlock(
      resource(returning(handleOf('db')), () => throwNow(closed)),
      () => 1,
    );
    const outcome = await run(block);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(closed);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-77] release that rejects asynchronously is a defect, same as a throw', async () => {
    const late = new Error('late-close');
    const block = usingBlock(
      resource(returning(handleOf('db')), async () => {
        await Promise.resolve();
        throwNow(late);
      }),
      () => 1,
    );
    const outcome = await run(block);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(late);
  });

  const invalidDeadlines: readonly number[] = [-1, Number.NaN];
  for (const releaseDeadline of invalidDeadlines) {
    it(`[B-Effect-coreconc01-77] an invalid releaseDeadline is a misuse defect at run time: ${String(releaseDeadline)}`, async () => {
      const acquire = spy(() => handleOf('db'));
      const acquiring = op('acquiring')(async () => await Promise.resolve(acquire.fn()));
      const outcome = await run(resource(acquiring, () => undefined, { releaseDeadline }));
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
      expect(acquire.calls).toHaveLength(0);
    });
  }
});
