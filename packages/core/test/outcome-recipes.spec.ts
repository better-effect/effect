import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { run } from '../../kernel/src/run.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, OpContext } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import {
  abortAware,
  defectOf,
  early,
  failing,
  flush,
  returning,
  settledPlain,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { settleAborted } from './support/outcome.ts';

function passOn(outcome: Result<unknown, string>, ctx: OpContext<string, object>): unknown {
  switch (outcome.kind) {
    case 'ok':
      return outcome.value;
    case 'failure':
      return ctx.fail(outcome.error);
    case 'defect':
      return throwNow(outcome.defect);
    case 'aborted':
      return throwNow(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

function logging(sub: Op<unknown, string>, log: string[]): Op<unknown, string> {
  return op<{ errors: string }>('outcome-647')(async (ctx) => {
    const outcome = await ctx.use(settle(sub));
    log.push(outcome.kind);
    return passOn(outcome, ctx);
  });
}

function onlyFailureE1(
  sub: Op<unknown, string>,
  onMatch: (error: string, ctx: OpContext<string, object>) => unknown,
): Op<unknown, string> {
  return op<{ errors: string }>('outcome-659')(async (ctx) => {
    const outcome = await ctx.use(settle(sub));
    if (outcome.kind === 'failure' && outcome.error === 'e1') {
      return onMatch(outcome.error, ctx);
    }
    return passOn(outcome, ctx);
  });
}

describe('core/outcome', () => {
  it('[B-Effect-coreconc01-76] settle, report, pass on the failure unchanged', async () => {
    const log: string[] = [];
    const failure = 'e1';
    const result = await run(logging(failing(failure), log));
    expect(log).toStrictEqual(['failure']);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
  });

  it('[B-Effect-coreconc01-76] the same recipe passes a defect on by rethrowing it', async () => {
    const log: string[] = [];
    const thrown = new Error('E');
    const outcome = await settledPlain(logging(throwing(thrown), log));
    expect(log).toStrictEqual(['defect']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
  });

  it('[B-Effect-coreconc01-76] the same recipe sees an abort and passes it on', async () => {
    const log: string[] = [];
    const outcome = await settleAborted(logging(abortAware(), log), 'halt');
    expect(log).toStrictEqual(['aborted']);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-76] the same recipe passes an ok value on', async () => {
    const log: string[] = [];
    const result = await run(logging(returning(7), log));
    expect(log).toStrictEqual(['ok']);
    expect(result).toStrictEqual({ kind: 'ok', value: 7 });
  });

  it('[B-Effect-coreconc01-87] conditional recovery on a matching failure', async () => {
    const recipe = onlyFailureE1(failing('e1'), (error) => 'recovered: ' + error);
    expect(await run(recipe)).toStrictEqual({ kind: 'ok', value: 'recovered: e1' });
  });

  it('[B-Effect-coreconc01-87] conditional replacement with a new failure', async () => {
    const recipe = onlyFailureE1(failing('e1'), (_error, ctx) => ctx.fail('e2'));
    expect(await run(recipe)).toStrictEqual({ kind: 'failure', error: 'e2' });
  });

  it('[B-Effect-coreconc01-87] a tap-like step runs once and the failure passes on as e1', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(failing('e1'), (error, ctx) => {
      log.push('tap');
      return ctx.fail(error);
    });
    const result = await run(recipe);
    expect(log).toStrictEqual(['tap']);
    expect(result).toStrictEqual({ kind: 'failure', error: 'e1' });
  });

  it('[B-Effect-coreconc01-87] a non-matching failure triggers nothing', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(failing('other'), (error, ctx) => {
      log.push('handler');
      return ctx.fail(error);
    });
    const result = await run(recipe);
    expect(log).toStrictEqual([]);
    expect(result).toStrictEqual({ kind: 'failure', error: 'other' });
  });

  it('[B-Effect-coreconc01-87] on success no failure handler runs', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(returning(42), () => {
      log.push('handler');
      return 'unexpected';
    });
    const result = await run(recipe);
    expect(log).toStrictEqual([]);
    expect(result).toStrictEqual({ kind: 'ok', value: 42 });
  });

  const exitRows: [string, () => Op<unknown, string>, string, unknown][] = [
    ['returns 42', () => returning(42), 'success:42', { kind: 'ok', value: 42 }],
    ['fails with e1', () => failing('e1'), 'other:failure', { kind: 'failure', error: 'e1' }],
  ];
  for (const [label, build, entry, ending] of exitRows) {
    it(`[B-Effect-coreconc01-87] an exit-style handler also runs for success: ${label}`, async () => {
      const log: string[] = [];
      const recipe = op<{ errors: string }>('recipe')(async (ctx) => {
        const outcome = await ctx.use(settle(build()));
        log.push(
          outcome.kind === 'ok' ? 'success:' + String(outcome.value) : 'other:' + outcome.kind,
        );
        return passOn(outcome, ctx);
      });
      const result = await run(recipe);
      expect(log).toStrictEqual([entry]);
      expect(result).toStrictEqual(ending);
    });
  }

  it('[B-Effect-coreconc01-80] dropping the outcome swallows a defect', async () => {
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(throwing(new Error('E'))));
      expect(dropped.kind).toBe('defect');
      return 'continued';
    });
    expect(await run(body)).toStrictEqual({ kind: 'ok', value: 'continued' });
  });

  it('[B-Effect-coreconc01-80] dropping the outcome swallows an abort of the sub-op', async () => {
    const controller = abortController();
    const seen: string[] = [];
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(abortAware()));
      seen.push(dropped.kind);
      return ctx.signal.aborted;
    });
    const pending = early(run(body, {}, { signal: controller.signal }));
    await flush();
    controller.abort('stop');
    expect(await pending).toStrictEqual({ kind: 'ok', value: true });
    expect(seen).toStrictEqual(['aborted']);
  });

  it('[B-Effect-coreconc01-80] dropping the outcome of a successful sub-op changes nothing', async () => {
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(returning(1)));
      expect(dropped).toStrictEqual({ kind: 'ok', value: 1 });
      return 'done';
    });
    expect(await run(body)).toStrictEqual({ kind: 'ok', value: 'done' });
  });

  function counter() {
    const counts = new Map<string, number>();
    return {
      add(n: number, attrs: { outcome: string }): void {
        counts.set(attrs.outcome, (counts.get(attrs.outcome) ?? 0) + n);
      },
      sum(attr?: string): number {
        let total = 0;
        for (const [key, value] of counts) {
          if (attr === undefined || key === attr) total += value;
        }
        return total;
      },
    };
  }

  function counted(sub: Op<unknown, number>, c: ReturnType<typeof counter>): Op<unknown, number> {
    return op<{ errors: number }>('outcome-1065')(async (ctx) => {
      const outcome = await ctx.use(settle(sub));
      c.add(1, { outcome: outcome.kind });
      switch (outcome.kind) {
        case 'ok':
          return outcome.value;
        case 'failure':
          return ctx.fail(outcome.error);
        case 'defect':
          return throwNow(outcome.defect);
        case 'aborted':
          return throwNow(outcome.reason);
        default:
          return outcome satisfies never;
      }
    });
  }

  it('[B-Metric-coreother03-01] counting outcomes by kind with one counter and an attribute', async () => {
    const c = counter();
    const first = await run(counted(returning(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toStrictEqual([1, 0, 0]);
    const second = await run(counted(failing(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toStrictEqual([2, 1, 0]);
    const third = await run(counted(throwing(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toStrictEqual([3, 1, 1]);
    expect(first).toStrictEqual({ kind: 'ok', value: 1 });
    expect(second).toStrictEqual({ kind: 'failure', error: 1 });
    expect(third).toStrictEqual({ kind: 'defect', defect: 1 });
  });

  it('[B-Metric-coreother03-01] an aborted op is counted as aborted and not as a failure', async () => {
    const c = counter();
    const controller = abortController();
    const pending = early(
      settledPlain(counted(abortAware(), c), {
        signal: controller.signal,
      }),
    );
    await flush();
    controller.abort('halt');
    const outcome = await pending;
    expect(c.sum('aborted')).toBe(1);
    expect(c.sum('failure')).toBe(0);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });
});
