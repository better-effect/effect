import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { DEFAULT_RELEASE_DEADLINE_MS, resource } from '../src/resource.ts';
import { run } from '../../kernel/src/run.ts';
import { shield } from '../src/shield.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, OpContext, Resource, RunContext } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import type { Deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  defectOf,
  delayed,
  early,
  failAfter,
  failing,
  flushAll,
  reasonOf,
  returning,
  spy,
  suppressedOf,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';

// ---------------------------------------------------------------- fixtures

/** Rstest limit for every test that waits on a cooperative abort or a gate: a hang fails fast. */
const SPEC_TIMEOUT_MS = 3000;
const TEN_TURNS = 10;

/** Marks a disposable local as used (an `await using` binding exists for its disposal, not for its value). */
function keep(value: unknown): boolean {
  return value !== undefined;
}

interface Handle {
  readonly id: string;
}

type Ctx = OpContext<unknown, object>;

/** Runs the body with a set of gates that are always opened afterwards, so a failing assertion never leaves cleanup hanging. */
async function withGates(
  labels: readonly string[],
  body: (gates: Readonly<Record<string, Deferred<undefined>>>) => Promise<void>,
): Promise<void> {
  const gates: Record<string, Deferred<undefined>> = {};
  for (const label of labels) {
    gates[label] = deferred<undefined>();
  }
  try {
    await body(gates);
  } finally {
    for (const gate of Object.values(gates)) {
      gate.resolve(undefined);
    }
  }
}

/** Starts a run and lets it reach its first wait. */
async function started<A, E>(target: Op<A, E>, ctx?: RunContext) {
  const pending = early(run(target, {}, ctx));
  await flushAll();
  return { pending, probe: settledProbe(pending) };
}

/** "using block": acquires through `res` with `await using`, then runs the body. */
function usingBlock<T, A>(
  res: Op<Resource<T>, unknown>,
  body: (value: T, ctx: Ctx) => Promise<A>,
): Op<A, unknown> {
  return op<{ errors: unknown }>('resource-421')(async (ctx) => {
    await using held = await ctx.use(res);
    return await body(held.value, ctx);
  });
}

/** Two resources acquired one after the other with `await using` (a first, b second). */
function twoResources(
  a: Op<Resource<Handle>, unknown>,
  b: Op<Resource<Handle>, unknown>,
  body: (ctx: Ctx) => Promise<unknown>,
): Op<unknown, unknown> {
  return op<{ errors: unknown }>('resource-433')(async (ctx) => {
    await using first = await ctx.use(a);
    keep(first);
    await using second = await ctx.use(b);
    keep(second);
    return await body(ctx);
  });
}

/** Records every release call with its full argument list. */
function recordingRelease() {
  return spy((value: Handle): undefined => {
    keep(value);
    return undefined;
  });
}

function handleOf(id: string): Handle {
  return { id };
}

/** Collects an error and everything reachable through errors lists and SuppressedError links. */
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
  // ------------------------------------------------------------------ valid

  it('[B-Effect-coreconc01-77] the using code value is the result and release runs once afterwards', async () => {
    const log: string[] = [];
    const res = resource(returning(handleOf('db')), () => {
      log.push('release');
    });
    const block = usingBlock(res, (value) => Promise.resolve(value.id === 'db' ? 42 : 0));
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
      const controller = new AbortController();
      const calls: unknown[][] = [];
      const res = resource(returning(123), (...args: unknown[]) => {
        calls.push(args);
      });
      const block = usingBlock(res, (_value, ctx) => untilAborted(ctx.signal));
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
        const controller = new AbortController();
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
        expect(outcome).toStrictEqual(row.expected(thrown));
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

  // ------------------------------------------------------------------ invalid

  it('[B-Effect-coreconc01-77] acquire fails: the op fails with that error, using code and release never run', async () => {
    const log: string[] = [];
    const res = resource(failing('no-connection'), () => {
      log.push('release');
    });
    const block = usingBlock(res, () => {
      log.push('using');
      return Promise.resolve(1);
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

  // ------------------------------------------------------------------ shielded acquisition

  it(
    '[B-Effect-coreconc01-07] abort during acquisition lets it finish, releases the value, never runs the using code',
    async () => {
      const clock = manualClock();
      const controller = new AbortController();
      const log: string[] = [];
      const release = spy((value: number): undefined => {
        log.push(`release:${String(value)}`);
        return undefined;
      });
      const block = usingBlock(resource(delayed(100, 123), release.fn), () => {
        log.push('using');
        return Promise.resolve(1);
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

  // the scope variant of B-Effect-coreconc01-26 and the "a scope with one child" row of B-Effect-coreconc01-09 need `scope` (wave B, T-643)
  it.todo(
    '[B-Effect-coreconc01-26] the same inside a scope: the acquired value is never leaked (needs scope, wave B)',
  );
  it.todo(
    '[B-Effect-coreconc01-09] shield(a scope with one child sleeping 100 ms) runs to completion (needs scope, wave B)',
  );

  const shieldedRows: ReadonlyArray<{
    readonly inner: string;
    readonly build: (log: string[], release: (value: Handle) => undefined) => Op<unknown, unknown>;
    readonly logged: readonly string[];
  }> = [
    {
      inner: 'an acquisition of a resource that takes 100 ms',
      build: (log, release) =>
        usingBlock(resource(delayed(100, handleOf('slow')), release), () => {
          log.push('used');
          return Promise.resolve('inner-value');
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
        const controller = new AbortController();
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
      const controller = new AbortController();
      const inner = new Error('inner');
      const release = recordingRelease();
      const block = usingBlock(
        resource(returning(handleOf('db')), release.fn),
        async (_value, ctx) => {
          await ctx.sleep(100);
          throw inner;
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
        const controller = new AbortController();
        const log: string[] = [];
        const block = usingBlock(
          resource(returning(handleOf('db')), async () => {
            await gates['release']?.promise;
            log.push('release end');
          }),
          () => Promise.resolve('done'),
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
        // flagged (see findings): the feature says "the using code's ending" here but "aborted" for an abort during cleanup; both are accepted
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

  // ------------------------------------------------------------------ release bound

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
          () => Promise.resolve('done'),
        );
        const { pending } = await started(block, { clock });
        await clock.advance(500);
        const outcome = await pending;
        expect(outcome.kind).toBe('defect');
        const error = defectOf(outcome);
        expect(error).toBeInstanceOf(Error);
        expect(error instanceof Error ? error.message : '').toContain('500');
        expect(Reflect.get(error as object, '_tag')).toBeUndefined();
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
        () => Promise.resolve('done'),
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
          () => Promise.resolve('done'),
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

  // ------------------------------------------------------------------ cleanup order

  it(
    '[B-Scope-coreconc03-01] several resources are released last-in first-out, one at a time',
    async () => {
      await withGates(['first', 'middle', 'last'], async (gates) => {
        const log: string[] = [];
        const make = (label: string): Op<Resource<Handle>, unknown> =>
          resource(returning(handleOf(label)), async () => {
            log.push(`${label}:start`);
            await gates[label]?.promise;
            log.push(`${label}:end`);
          });
        const block = op<{ errors: unknown }>('block')(async (ctx) => {
          await using first = await ctx.use(make('first'));
          keep(first);
          await using middle = await ctx.use(make('middle'));
          keep(middle);
          await using last = await ctx.use(make('last'));
          keep(last);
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
      const controller = new AbortController();
      const log: string[] = [];
      const a = resource(returning(handleOf('a')), () => {
        log.push('a:end');
      });
      const b = resource(returning(handleOf('b')), async () => {
        controller.abort('halt');
        await Promise.resolve();
        log.push('b:end');
      });
      const block = twoResources(a, b, () => Promise.resolve('done'));
      const outcome = await run(block, {}, { signal: controller.signal });
      expect(log).toStrictEqual(['b:end', 'a:end']);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Scope-coreconc03-02] an abort that arrives while a cleanup runs still runs every remaining cleanup',
    async () => {
      await withGates(['b'], async (gates) => {
        const controller = new AbortController();
        const log: string[] = [];
        const a = resource(returning(handleOf('a')), () => {
          log.push('a:end');
        });
        const b = resource(returning(handleOf('b')), async () => {
          await gates['b']?.promise;
          log.push('b:end');
        });
        const block = twoResources(a, b, () => Promise.resolve('done'));
        const { pending } = await started(block, { signal: controller.signal });
        controller.abort('halt');
        await flushAll(TEN_TURNS);
        gates['b']?.resolve(undefined);
        const outcome = await pending;
        expect(log).toStrictEqual(['b:end', 'a:end']);
        expect(outcome.kind).toBe('aborted');
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Scope-coreconc03-02] disposing twice runs release once', async () => {
    const release = recordingRelease();
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await using held = await ctx.use(resource(returning(handleOf('db')), release.fn));
      await held[Symbol.asyncDispose]();
      await held[Symbol.asyncDispose]();
      return 'done';
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(release.calls).toHaveLength(1);
  });

  it('[B-Scope-coreconc03-03] one release throws: earlier-acquired resources are still released and the ending is that defect', async () => {
    const log: string[] = [];
    const broke = new Error('release');
    const make = (label: string, fails: boolean): Op<Resource<Handle>, unknown> =>
      resource(returning(handleOf(label)), async () => {
        await Promise.resolve();
        log.push(label);
        if (fails) throw broke;
      });
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await using first = await ctx.use(make('first', false));
      keep(first);
      await using middle = await ctx.use(make('middle', true));
      keep(middle);
      await using last = await ctx.use(make('last', false));
      keep(last);
      return 'done';
    });
    const outcome = await run(block);
    expect(log).toStrictEqual(['last', 'middle', 'first']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(broke);
  });

  // ------------------------------------------------------------------ combined endings

  it('[B-Effect-coreconc01-78] the using code fails and release throws as well: the defect is primary, the failure errors', async () => {
    const releaseFailed = new Error('release-failed');
    const block = usingBlock(
      resource(returning(handleOf('db')), () => throwNow(releaseFailed)),
      (_value, ctx) => Promise.resolve(ctx.fail('usage failure')),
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
      (_value, ctx) => Promise.resolve(ctx.fail('error')),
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
      const controller = new AbortController();
      const releaseFailed = new Error('release-failed');
      const block = usingBlock(
        resource(returning(handleOf('db')), () => throwNow(releaseFailed)),
        (_value, ctx) => untilAborted(ctx.signal),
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
    const ea = new Error('ea');
    const eb = new Error('eb');
    const a = resource(returning(handleOf('a')), () => {
      log.push('a');
      throw ea;
    });
    const b = resource(returning(handleOf('b')), () => {
      log.push('b');
      throw eb;
    });
    const outcome = await run(twoResources(a, b, () => Promise.resolve('done')));
    expect(log).toStrictEqual(['b', 'a']);
    expect(outcome.kind).toBe('defect');
    const found = reachable(outcome);
    expect(found).toContain(ea);
    expect(found).toContain(eb);
    expect(ea.message).toBe('ea');
    expect(eb.message).toBe('eb');
  });

  // ------------------------------------------------------------------ phase 3 additions

  it('[B-Effect-coreconc01-78] the error chain of a failed block and a throwing release follows the platform SuppressedError shape', async () => {
    const bodyError = new Error('body');
    const releaseError = new Error('release');
    const block = usingBlock(
      resource(returning(handleOf('db')), () => throwNow(releaseError)),
      () => throwNow(bodyError),
    );
    const outcome = await run(block);
    expect(outcome).toStrictEqual({
      kind: 'defect',
      defect: releaseError,
      errors: [bodyError],
    });
    let native: unknown;
    try {
      await using disposable: AsyncDisposable = {
        [Symbol.asyncDispose]: () => throwNow(releaseError),
      };
      keep(disposable);
      throw bodyError;
    } catch (thrown) {
      native = thrown;
    }
    expect(native).toBeInstanceOf(SuppressedError);
    expect(native instanceof SuppressedError ? native.error : undefined).toBe(defectOf(outcome));
    expect(native instanceof SuppressedError ? native.suppressed : undefined).toBe(
      suppressedOf(outcome)?.[0],
    );
  });

  it('[B-Effect-coreconc01-77] resource adds a typed acquire failure that native await using cannot express', async () => {
    const refused = new Error('no-connection');
    const typed = usingBlock(
      resource(failing('no-connection'), () => undefined),
      () => Promise.resolve(1),
    );
    const makeDisposable = (): AsyncDisposable => throwNow(refused);
    const native = op('native')(async () => {
      await using disposable = makeDisposable();
      keep(disposable);
      return 1;
    });
    expect(await run(typed)).toStrictEqual({
      kind: 'failure',
      error: 'no-connection',
    });
    const nativeOutcome = await run(native);
    expect(nativeOutcome.kind).toBe('defect');
    expect(defectOf(nativeOutcome)).toBe(refused);
  });

  it('[B-Effect-coreconc01-77] the native AsyncDisposableStack path and resource release in the same order', async () => {
    const log: string[] = [];
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await using stack = new AsyncDisposableStack();
      keep(stack);
      stack.defer(() => {
        log.push('x:release');
      });
      await using held = await ctx.use(
        resource(returning(handleOf('y')), () => {
          log.push('y:release');
        }),
      );
      keep(held);
      return 'done';
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(log).toStrictEqual(['y:release', 'x:release']);
  });

  // temp directory recipe
  async function withParent(body: (parent: string) => Promise<void>): Promise<void> {
    const parent = await mkdtemp(join(tmpdir(), 'better-effect-resource-'));
    try {
      await body(parent);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  }

  async function exists(path: string): Promise<boolean> {
    try {
      await stat(path);
      return true;
    } catch {
      return false;
    }
  }

  const tempRows: ReadonlyArray<{
    readonly ending: string;
    readonly expected: Result<unknown, unknown>;
  }> = [
    { ending: 'by returning "v"', expected: { kind: 'ok', value: 'v' } },
    {
      ending: 'by failing with "e"',
      expected: { kind: 'failure', error: 'e' },
    },
    {
      ending: 'by throwing Error("d")',
      expected: { kind: 'defect', defect: new Error('d') },
    },
    {
      ending: 'because the run is aborted with "a"',
      expected: { kind: 'aborted', reason: 'a' },
    },
  ];
  for (const row of tempRows) {
    it(
      `[B-FileSystem-misc01-01] the temp directory recipe leaves no directory behind after any ending: ${row.ending}`,
      async () => {
        await withParent(async (parent) => {
          const controller = new AbortController();
          let path = '';
          let existedInside = false;
          // the abort row waits until the body has started, so the abort never lands during the shielded acquire
          const bodyStarted = Promise.withResolvers<undefined>();
          const tempDir = resource(
            op('resource-1188')(() => mkdtemp(join(parent, 'prefix-'))),
            (dir) => rm(dir, { recursive: true, force: true }),
          );
          const block = usingBlock(tempDir, async (dir, ctx) => {
            path = dir;
            existedInside = await exists(dir);
            bodyStarted.resolve(undefined);
            if (row.expected.kind === 'failure') return ctx.fail('e');
            if (row.expected.kind === 'defect') throw row.expected.defect;
            if (row.expected.kind === 'aborted') return untilAborted(ctx.signal);
            return 'v';
          });
          const { pending } = await started(block, {
            signal: controller.signal,
          });
          if (row.expected.kind === 'aborted') {
            await bodyStarted.promise;
            controller.abort('a');
          }
          const outcome = await pending;
          expect(existedInside).toBe(true);
          expect(path.startsWith(join(parent, 'prefix-'))).toBe(true);
          expect(await exists(path)).toBe(false);
          expect(outcome).toStrictEqual(row.expected);
        });
      },
      SPEC_TIMEOUT_MS,
    );
  }

  it('[B-FileSystem-misc01-01] a temp directory that was already removed does not turn the release into a defect', async () => {
    await withParent(async (parent) => {
      const tempDir = resource(
        op('resource-1219')(() => mkdtemp(join(parent, 'prefix-'))),
        (dir) => rm(dir, { recursive: true, force: true }),
      );
      const block = usingBlock(tempDir, async (dir) => {
        await rm(dir, { recursive: true, force: true });
        return 'done';
      });
      expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    });
  });

  it('[B-FileSystem-misc01-01] a temp file recipe lives inside its own temp directory and both are gone afterwards', async () => {
    await withParent(async (parent) => {
      interface TempFile {
        readonly dir: string;
        readonly file: string;
      }
      const tempFile = resource(
        op('resource-1237')(async (): Promise<TempFile> => {
          const dir = await mkdtemp(join(parent, 'prefix-'));
          const file = join(dir, 'file.txt');
          await writeFile(file, 'content');
          return { dir, file };
        }),
        (held) => rm(held.dir, { recursive: true, force: true }),
      );
      let seen:
        | {
            readonly content: string;
            readonly file: string;
            readonly dir: string;
          }
        | undefined;
      const block = usingBlock(tempFile, async (held) => {
        seen = {
          content: await readFile(held.file, 'utf8'),
          file: held.file,
          dir: held.dir,
        };
        return 'done';
      });
      expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
      expect(seen?.content).toBe('content');
      expect(seen?.file.endsWith('.txt')).toBe(true);
      expect(await exists(seen?.file ?? '')).toBe(false);
      expect(await exists(seen?.dir ?? '')).toBe(false);
    });
  });

  it(
    '[B-Effect-coreconc01-60] a using code that ignores the abort delays the release until it has stopped',
    async () => {
      await withGates(['body'], async (gates) => {
        const controller = new AbortController();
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

  it('[B-Scope-coreconc03-01] nothing is disposed twice when a cleanup of an earlier resource throws', async () => {
    const log: string[] = [];
    const brokeB = new Error('b-broke');
    let bRuns = 0;
    const a = resource(returning(handleOf('a')), () => {
      log.push('a:end');
    });
    const b = resource(returning(handleOf('b')), () => {
      bRuns += 1;
      throw brokeB;
    });
    const outcome = await run(twoResources(a, b, () => Promise.resolve('done')));
    expect(log).toStrictEqual(['a:end']);
    expect(bRuns).toBe(1);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(brokeB);
  });

  // ------------------------------------------------------------------ exceptional

  it('[B-Effect-coreconc01-26] an already aborted caller signal never calls acquire', async () => {
    const controller = new AbortController();
    controller.abort('gone');
    const acquire = spy(() => handleOf('db'));
    const release = recordingRelease();
    const outcome = await run(
      resource(
        op('resource-1312')(() => Promise.resolve(acquire.fn())),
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
      const controller = new AbortController();
      const release = recordingRelease();
      const block = usingBlock(resource(failAfter(100, 'no-conn'), release.fn), () =>
        Promise.resolve(1),
      );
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
});
