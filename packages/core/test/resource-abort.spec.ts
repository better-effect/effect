import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  defectOf,
  delayed,
  failAfter,
  flushAll,
  reasonOf,
  returning,
  spy,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { ResourceOutsideOp } from '../../kernel/src/resource-outside-op.ts';
import { landing, rejectionOf, resolutionOf } from '../../kernel/test/support/landing.ts';
import type { Landing } from '../../kernel/test/support/landing.ts';
import { resource } from '../src/resource.ts';
import { shield } from '../src/shield.ts';
import {
  SPEC_TIMEOUT_MS,
  TEN_TURNS,
  handleOf,
  recordingRelease,
  usingBlock,
  withGates,
} from './support/resource.ts';
import type { Handle } from './support/resource.ts';
import { started } from './support/started.ts';

describe('core/resource', () => {
  it(
    '[B-Effect-coreconc01-07] abort during acquisition lets it finish, releases the value, never runs the using code',
    async () => {
      const clock = manualClock();
      const controller = abortController();
      const log: string[] = [];
      const release = spy((value: number): undefined => {
        log.push(`release:${String(value)}`);
        return undefined;
      });
      const block = usingBlock(resource(delayed(100, 123), release.fn), () => {
        log.push('using');
        return 1;
      });
      const { pending } = await started(block, {
        clock,
        signal: controller.signal,
      });
      await clock.advance(10);
      controller.abort('halt');
      await clock.advance(100);
      const outcome = await pending;
      expect(release.calls).toStrictEqual([[123]]);
      expect(log).toStrictEqual(['release:123']);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
    },
    SPEC_TIMEOUT_MS,
  );

  it.todo(
    '[B-Effect-coreconc01-26] the same inside a scope: the acquired value is never leaked (needs scope, wave B)',
  );
  it.todo(
    '[B-Effect-coreconc01-09] shield(a scope with one child sleeping 100 ms) runs to completion (needs scope, wave B)',
  );

  const shieldedRows: readonly {
    readonly inner: string;
    readonly build: (log: string[], release: (value: Handle) => undefined) => Op<unknown, unknown>;
    readonly logged: readonly string[];
  }[] = [
    {
      inner: 'an acquisition of a resource that takes 100 ms',
      build: (log, release) =>
        usingBlock(resource(delayed(100, handleOf('slow')), release), () => {
          log.push('used');
          return 'inner-value';
        }),
      logged: ['used'],
    },
    {
      inner: 'a resource use whose using code sleeps 100 ms then logs "after use"',
      build: (log, release) =>
        usingBlock(resource(returning(handleOf('db')), release), async (_value, ctx) => {
          await ctx.sleep(100);
          log.push('after use');
          return 'inner-value';
        }),
      logged: ['after use'],
    },
  ];
  for (const row of shieldedRows) {
    it(
      `[B-Effect-coreconc01-09] shield(op) runs to completion when the caller aborts, then the caller ends aborted: ${row.inner}`,
      async () => {
        const clock = manualClock();
        const controller = abortController();
        const log: string[] = [];
        const release = recordingRelease();
        const { pending } = await started(shield(row.build(log, release.fn)), {
          clock,
          signal: controller.signal,
        });
        await clock.advance(10);
        controller.abort('halt');
        await clock.advance(100);
        const outcome = await pending;
        expect(log).toStrictEqual(row.logged);
        expect(release.calls).toHaveLength(1);
        expect(outcome.kind).toBe('aborted');
        expect(reasonOf(outcome)).toBe('halt');
        expect(JSON.stringify(outcome)).not.toContain('inner-value');
      },
      SPEC_TIMEOUT_MS,
    );
  }

  it(
    '[B-Effect-coreconc01-09] a defect raised inside the shield wins over the abort',
    async () => {
      const clock = manualClock();
      const controller = abortController();
      const inner = new Error('inner');
      const release = recordingRelease();
      const block = usingBlock(
        resource(returning(handleOf('db')), release.fn),
        async (_value, ctx) => {
          await ctx.sleep(100);
          return throwNow(inner);
        },
      );
      const { pending } = await started(shield(block), {
        clock,
        signal: controller.signal,
      });
      await clock.advance(10);
      controller.abort('halt');
      await clock.advance(100);
      const outcome = await pending;
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(inner);
      expect(release.calls).toHaveLength(1);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-60] release is not cut short by an abort that arrives while it runs',
    async () => {
      await withGates(['release'], async (gates) => {
        const controller = abortController();
        const log: string[] = [];
        const block = usingBlock(
          resource(returning(handleOf('db')), async () => {
            await gates['release']?.promise;
            log.push('release end');
          }),
          () => 'done',
        );
        const { pending, probe } = await started(block, {
          signal: controller.signal,
        });
        controller.abort('halt');
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gates['release']?.resolve(undefined);
        const outcome = await pending;
        expect(log).toStrictEqual(['release end']);
        if (outcome.kind === 'ok') {
          expect(outcome.value).toBe('done');
        } else {
          expect(outcome.kind).toBe('aborted');
          expect(reasonOf(outcome)).toBe('halt');
        }
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-60] a using code that ignores the abort delays the release until it has stopped',
    async () => {
      await withGates(['body'], async (gates) => {
        const controller = abortController();
        const release = recordingRelease();
        const acquired = handleOf('db');
        const block = usingBlock(resource(returning(acquired), release.fn), async () => {
          await gates['body']?.promise;
          return 'done';
        });
        const { pending, probe } = await started(block, {
          signal: controller.signal,
        });
        controller.abort('halt');
        await flushAll(TEN_TURNS);
        expect(release.calls).toHaveLength(0);
        expect(probe.isDone()).toBe(false);
        gates['body']?.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
        expect(release.calls).toHaveLength(1);
        expect(release.calls[0]?.[0]).toBe(acquired);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-26] an already aborted caller signal never calls acquire', async () => {
    const controller = abortController();
    controller.abort('gone');
    const acquire = spy(() => handleOf('db'));
    const release = recordingRelease();
    const outcome = await run(
      resource(
        op('acquiring')(async () => await Promise.resolve(acquire.fn())),
        release.fn,
      ),
      {},
      { signal: controller.signal },
    );
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe('gone');
    expect(acquire.calls).toHaveLength(0);
    expect(release.calls).toHaveLength(0);
  });

  it(
    '[B-Effect-coreconc01-07] acquire fails while the caller is aborted: the failure is dropped, nothing is released',
    async () => {
      const clock = manualClock();
      const controller = abortController();
      const release = recordingRelease();
      const block = usingBlock(resource(failAfter(100, 'no-conn'), release.fn), () => 1);
      const { pending } = await started(block, {
        clock,
        signal: controller.signal,
      });
      await clock.advance(10);
      controller.abort('halt');
      await clock.advance(100);
      const outcome = await pending;
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
      expect(release.calls).toHaveLength(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-260] an acquisition in flight when its op ends is released at once and its use rejects with ResourceOutsideOp',
    async () => {
      await withGates(['open'], async (gates) => {
        const log: string[] = [];
        const acquired = handleOf('late');
        const acquiring = op('acquiring')(async () => {
          await gates['open']?.promise;
          return acquired;
        });
        const release = spy((value: Handle): undefined => {
          log.push(`release:${value.id}`);
          return undefined;
        });
        const landings: Promise<Landing>[] = [];
        const block = op('block')(async (ctx) => {
          landings.push(
            landing(ctx.use(resource(acquiring, release.fn)), () => log.push('settled')),
          );
          return await Promise.resolve('done');
        });
        expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
        expect(release.calls).toHaveLength(0);
        gates['open']?.resolve(undefined);
        const seen = await landings[0];
        expect(release.calls).toStrictEqual([[acquired]]);
        expect(rejectionOf(seen)).toBeInstanceOf(ResourceOutsideOp);
        expect(resolutionOf(seen)).toBeUndefined();
        expect(log).toStrictEqual(['release:late', 'settled']);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-260] the same with a release that throws X: the pending use rejects with X',
    async () => {
      await withGates(['open'], async (gates) => {
        const thrown = new Error('release-x');
        const acquiring = op('acquiring')(async () => {
          await gates['open']?.promise;
          return handleOf('late');
        });
        const landings: Promise<Landing>[] = [];
        const block = op('block')(async (ctx) => {
          landings.push(landing(ctx.use(resource(acquiring, () => throwNow(thrown)))));
          return await Promise.resolve('done');
        });
        expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
        gates['open']?.resolve(undefined);
        expect(rejectionOf(await landings[0])).toBe(thrown);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-260] [regression] an op aborted while the acquisition waits: the late value is released and the pending use rejects with the abort reason',
    async () => {
      await withGates(['open'], async (gates) => {
        const controller = abortController();
        const acquired = handleOf('late');
        const acquiring = op('acquiring')(async () => {
          await gates['open']?.promise;
          return acquired;
        });
        const release = recordingRelease();
        const landings: Promise<Landing>[] = [];
        const block = op('block')(async (ctx) => {
          landings.push(landing(ctx.use(resource(acquiring, release.fn))));
          return await untilAborted(ctx.signal);
        });
        const { pending } = await started(block, { signal: controller.signal });
        controller.abort('halt');
        const outcome = await pending;
        expect(outcome.kind).toBe('aborted');
        gates['open']?.resolve(undefined);
        const seen = await landings[0];
        expect(release.calls).toStrictEqual([[acquired]]);
        expect(rejectionOf(seen)).toBe('halt');
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it('[DL-260] a use kept after its op settled rejects with ResourceOutsideOp and never opens', async () => {
    const acquire = spy(() => handleOf('db'));
    const acquiring = op('acquiring')(async () => await Promise.resolve(acquire.fn()));
    const kept: { use?: () => Promise<Handle> } = {};
    const block = op('block')(async (ctx) => {
      kept.use = async () => await ctx.use(resource(acquiring, () => undefined));
      return await Promise.resolve('done');
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    const late = kept.use?.();
    expect(rejectionOf(await landing(late ?? Promise.resolve('missing')))).toBeInstanceOf(
      ResourceOutsideOp,
    );
    expect(acquire.calls).toHaveLength(0);
  });
});
