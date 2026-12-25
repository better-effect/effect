import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  defectOf,
  flushAll,
  reasonOf,
  returning,
  suppressedOf,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { DEFAULT_RELEASE_DEADLINE_MS, resource } from '../src/resource.ts';
import {
  SPEC_TIMEOUT_MS,
  TEN_TURNS,
  handleOf,
  twoResources,
  usingBlock,
  withGates,
} from './support/resource.ts';
import type { Handle } from './support/resource.ts';
import { started } from './support/started.ts';

function reachable(outcome: Result<unknown, unknown>): unknown[] {
  const seen: unknown[] = [];
  const collect = (value: unknown): void => {
    seen.push(value);
    if (value instanceof SuppressedError) {
      collect(value.error);
      collect(value.suppressed);
    }
  };
  if (outcome.kind === 'defect') collect(outcome.defect);
  for (const entry of suppressedOf(outcome) ?? []) collect(entry);
  return seen;
}

describe('core/resource', () => {
  it('[B-Effect-coreconc01-26] the default bound is 30 000 ms', () => {
    expect(DEFAULT_RELEASE_DEADLINE_MS).toBe(30000);
  });

  it(
    '[B-Effect-coreconc01-26] a release that exceeds releaseDeadline is a defect naming the deadline',
    async () => {
      await withGates(['release'], async (gates) => {
        const clock = manualClock();
        const block = usingBlock(
          resource(
            returning(handleOf('db')),
            async () => {
              await gates['release']?.promise;
            },
            { releaseDeadline: 500 },
          ),
          () => 'done',
        );
        const { pending } = await started(block, { clock });
        await clock.advance(500);
        const outcome = await pending;
        expect(outcome.kind).toBe('defect');
        const error = defectOf(outcome);
        expect(error).toBeInstanceOf(Error);
        expect(error instanceof Error ? error.message : '').toContain('500');
        expect(
          error instanceof Error ? Reflect.get(error, '_tag') : 'not an error',
        ).toBeUndefined();
        gates['release']?.resolve(undefined);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-26] a release that finishes inside the bound is not affected',
    async () => {
      const clock = manualClock();
      const log: string[] = [];
      const block = usingBlock(
        resource(
          returning(handleOf('db')),
          async () => {
            await clock.sleep(499);
            log.push('released');
          },
          { releaseDeadline: 500 },
        ),
        () => 'done',
      );
      const { pending } = await started(block, { clock });
      await clock.advance(499);
      expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
      expect(log).toStrictEqual(['released']);
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-26] without an option the default 30 000 ms bound applies',
    async () => {
      await withGates(['release'], async (gates) => {
        const clock = manualClock();
        const block = usingBlock(
          resource(returning(handleOf('db')), async () => {
            await gates['release']?.promise;
          }),
          () => 'done',
        );
        const { pending, probe } = await started(block, { clock });
        await clock.advance(29_999);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        await clock.advance(1);
        const outcome = await pending;
        expect(outcome.kind).toBe('defect');
        const error = defectOf(outcome);
        expect(error instanceof Error ? error.message : '').toContain('30000');
        gates['release']?.resolve(undefined);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Scope-coreconc03-01] several resources are released last-in first-out, one at a time',
    async () => {
      await withGates(['first', 'middle', 'last'], async (gates) => {
        const log: string[] = [];
        const make = (label: string): Op<Handle, unknown> =>
          resource(returning(handleOf(label)), async () => {
            log.push(`${label}:start`);
            await gates[label]?.promise;
            log.push(`${label}:end`);
          });
        const block = op<{ errors: unknown }>('block')(async (ctx) => {
          await ctx.use(make('first'));
          await ctx.use(make('middle'));
          await ctx.use(make('last'));
          return 'done';
        });
        const { pending } = await started(block);
        expect(log).toStrictEqual(['last:start']);
        gates['last']?.resolve(undefined);
        await flushAll();
        expect(log.slice(0, 2)).toStrictEqual(['last:start', 'last:end']);
        expect(log).not.toContain('middle:end');
        expect(log).not.toContain('first:start');
        gates['middle']?.resolve(undefined);
        gates['first']?.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
        expect(log).toStrictEqual([
          'last:start',
          'last:end',
          'middle:start',
          'middle:end',
          'first:start',
          'first:end',
        ]);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Scope-coreconc03-02] an abort during cleanup cuts nothing short',
    async () => {
      const controller = abortController();
      const log: string[] = [];
      const earlier = resource(returning(handleOf('earlier')), () => {
        log.push('earlier:end');
      });
      const later = resource(returning(handleOf('later')), async () => {
        controller.abort('halt');
        await Promise.resolve();
        log.push('later:end');
      });
      const block = twoResources(earlier, later, () => 'done');
      const outcome = await run(block, {}, { signal: controller.signal });
      expect(log).toStrictEqual(['later:end', 'earlier:end']);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Scope-coreconc03-02] an abort that arrives while a cleanup runs still runs every remaining cleanup',
    async () => {
      await withGates(['later'], async (gates) => {
        const controller = abortController();
        const log: string[] = [];
        const earlier = resource(returning(handleOf('earlier')), () => {
          log.push('earlier:end');
        });
        const later = resource(returning(handleOf('later')), async () => {
          await gates['later']?.promise;
          log.push('later:end');
        });
        const block = twoResources(earlier, later, () => 'done');
        const { pending } = await started(block, { signal: controller.signal });
        controller.abort('halt');
        await flushAll(TEN_TURNS);
        gates['later']?.resolve(undefined);
        const outcome = await pending;
        expect(log).toStrictEqual(['later:end', 'earlier:end']);
        expect(outcome.kind).toBe('aborted');
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it('[DL-140] the same resource op used twice in one body acquires twice and releases each value once, the second first', async () => {
    const log: string[] = [];
    const opened: Handle[] = [];
    const acquiring = op('acquiring')(async () => {
      await Promise.resolve();
      const value = handleOf(`h${String(opened.length + 1)}`);
      opened.push(value);
      return value;
    });
    const twice = resource(acquiring, (value: Handle) => {
      log.push(`${value.id}:release`);
    });
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await ctx.use(twice);
      await ctx.use(twice);
      return 'done';
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(opened).toHaveLength(2);
    expect(log).toStrictEqual(['h2:release', 'h1:release']);
  });

  it('[B-Scope-coreconc03-03] one release throws: earlier-acquired resources are still released and the ending is that defect', async () => {
    const log: string[] = [];
    const broke = new Error('release');
    const make = (label: string, fails: boolean): Op<Handle, unknown> =>
      resource(returning(handleOf(label)), async () => {
        await Promise.resolve();
        log.push(label);
        if (fails) throwNow(broke);
      });
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await ctx.use(make('first', false));
      await ctx.use(make('middle', true));
      await ctx.use(make('last', false));
      return 'done';
    });
    const outcome = await run(block);
    expect(log).toStrictEqual(['last', 'middle', 'first']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(broke);
  });

  it('[B-Effect-coreconc01-78] the using code fails and release throws as well: the defect is primary, the failure errors', async () => {
    const releaseFailed = new Error('release-failed');
    const block = usingBlock(
      resource(returning(handleOf('db')), () => throwNow(releaseFailed)),
      (_value, ctx) => ctx.fail('usage failure'),
    );
    const outcome = await run(block);
    expect(outcome).toStrictEqual({
      kind: 'defect',
      defect: releaseFailed,
      errors: ['usage failure'],
    });
    expect(defectOf(outcome)).toBe(releaseFailed);
  });

  it('[B-Scope-coreconc03-04] a failing body with a throwing cleanup has the same shape', async () => {
    const block = usingBlock(
      resource(returning(handleOf('db')), () => throwNow('release')),
      (_value, ctx) => ctx.fail('error'),
    );
    expect(await run(block)).toStrictEqual({
      kind: 'defect',
      defect: 'release',
      errors: ['error'],
    });
  });

  it(
    '[B-Effect-coreconc01-78] abort plus a throwing release is a defect with the abort reason errors',
    async () => {
      const controller = abortController();
      const releaseFailed = new Error('release-failed');
      const block = usingBlock(
        resource(returning(handleOf('db')), () => throwNow(releaseFailed)),
        async (_value, ctx) => await untilAborted(ctx.signal),
      );
      const { pending } = await started(block, { signal: controller.signal });
      controller.abort('halt');
      const outcome = await pending;
      expect(outcome).toStrictEqual({
        kind: 'defect',
        defect: releaseFailed,
        errors: ['halt'],
      });
      expect(defectOf(outcome)).toBe(releaseFailed);
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Scope-coreconc03-04] two throwing releases still end as one defect and neither error is lost', async () => {
    const log: string[] = [];
    const earlierError = new Error('ea');
    const laterError = new Error('eb');
    const earlier = resource(returning(handleOf('earlier')), () => {
      log.push('earlier');
      return throwNow(earlierError);
    });
    const later = resource(returning(handleOf('later')), () => {
      log.push('later');
      return throwNow(laterError);
    });
    const outcome = await run(twoResources(earlier, later, () => 'done'));
    expect(log).toStrictEqual(['later', 'earlier']);
    expect(outcome.kind).toBe('defect');
    const found = reachable(outcome);
    expect(found).toContain(earlierError);
    expect(found).toContain(laterError);
    expect(earlierError.message).toBe('ea');
    expect(laterError.message).toBe('eb');
  });

  it('[B-Scope-coreconc03-01] nothing is disposed twice when the cleanup of the later resource throws', async () => {
    const log: string[] = [];
    const laterBroke = new Error('b-broke');
    let laterRuns = 0;
    const earlier = resource(returning(handleOf('earlier')), () => {
      log.push('earlier:end');
    });
    const later = resource(returning(handleOf('later')), () => {
      laterRuns += 1;
      return throwNow(laterBroke);
    });
    const outcome = await run(twoResources(earlier, later, () => 'done'));
    expect(log).toStrictEqual(['earlier:end']);
    expect(laterRuns).toBe(1);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(laterBroke);
  });
});
