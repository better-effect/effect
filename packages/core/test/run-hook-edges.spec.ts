import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { all } from '../src/all.ts';
import type { RunContext, RunHook } from '../src/index.ts';
import { op } from '../../kernel/src/op.ts';
import { ok } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifyingAirlock } from '../../kernel/test/support/classifying-airlock.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { typeOnly } from '../../kernel/test/support/expect-type.ts';
import { flush, throwNow } from '../../kernel/test/support/ops.ts';
import { watch } from './support/started.ts';
import { drawing, one, recorder } from './support/run-hook.ts';
import { callWith } from '../../kernel/test/support/call.ts';
import type { Traced } from './support/run-hook.ts';

const CHILD_TIMEOUT_MS = 60_000;
const GRACE_MS = 60_000;
const ENTRY_URL = new URL('../../kernel/src/index.ts', import.meta.url).href;
const NESTED_THROW = [
  `const { op, run } = await import(${JSON.stringify(ENTRY_URL)});`,
  "const inner = op('stackInner')(() => { throw new Error('deep'); });",
  "const outer = op('stackOuter')(({ use }) => use(inner));",
  'process.stdout.write((await run(outer)).defect.stack);',
].join('\n');
const CALLER_KEYS: readonly PropertyKey[] = [
  'runHook',
  'signal',
  'shutdown',
  'waitUntil',
  'detachGraceMs',
  Symbol.for('@better-effect/core/join'),
  Symbol.for('@better-effect/core/ending'),
];

describe('core/run-hook', () => {
  it('[RH-09] only named ops are hooked, not a combinator or an airlock op', async () => {
    const hook = recorder();
    const wrapped = classifyingAirlock((thrown: unknown) => thrown)(() => 'raw');
    const root = op<{ errors: unknown }>('root')(async (ctx) => [
      await ctx.use(all([one('first'), one('second')])),
      await ctx.use(wrapped),
    ]);

    const outcome = await run(root, {}, { runHook: hook.runHook });

    expect(outcome).toStrictEqual({ kind: 'ok', value: [[1, 1], 'raw'] });
    expect(hook.names()).toStrictEqual(['root', 'first', 'second']);
  });

  it('[RH-10] a hook that throws before returning a promise makes the call reject', async () => {
    const boom = new Error('hook broke');
    const runHook: RunHook = () => throwNow(boom);

    await expect(callWith(one('loadUser'), { runHook })).rejects.toBe(boom);
    expect(await run(one('loadUser'), {}, { runHook })).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
  });

  it(
    '[RH-11] [regression] without a hook a stack names each nested op once',
    () => {
      const child = spawnSync(execPath, ['--input-type=module', '-e', NESTED_THROW], {
        encoding: 'utf8',
        timeout: CHILD_TIMEOUT_MS,
      });
      const frames = child.stdout.split('\n').map((line) => line.trim().split(' (')[0]);

      expect(child.status, child.stderr).toBe(0);
      expect(frames.filter((frame) => frame === 'at stackInner')).toHaveLength(1);
      expect(frames.filter((frame) => frame === 'at stackOuter')).toHaveLength(1);
    },
    CHILD_TIMEOUT_MS,
  );

  it('[RH-12] a hook adds deps without a cast, and its types reject another outcome', async () => {
    const enrich: RunHook = async (_name, deps, _ctx, next) => next({ ...deps, traceId: 't1' });
    const reading = op<{ deps: { a: number } }>('reading')(async ({ deps }) => {
      const traceID: unknown = Reflect.get(deps, 'traceId');
      return Promise.resolve([deps.a, traceID]);
    });

    expect(await callWith(reading, { deps: { a: 1 }, runHook: enrich })).toStrictEqual(
      ok([1, 't1']),
    );

    const otherDeps: RunHook = async (_name, _deps, _ctx, next) =>
      // @ts-expect-error -- next takes the deps type the hook got
      next(0);
    const defect: RunHook = async () =>
      // @ts-expect-error -- a hook never resolves a defect
      Promise.resolve({ kind: 'defect', defect: 1 });
    const aborted: RunHook = async () =>
      // @ts-expect-error -- a hook never resolves an aborted result
      Promise.resolve({ kind: 'aborted', reason: 1 });
    const otherValue: RunHook = async () =>
      // @ts-expect-error -- an Ok of a string is not Ok<A>
      Promise.resolve(ok('x'));
    const callerKeys: RunHook = async (_name, deps, ctx, next) => {
      typeOnly(() => [
        // @ts-expect-error -- the hook stays the caller's
        next(deps, { runHook: enrich }),
        // @ts-expect-error -- cancellation stays the caller's
        next(deps, { signal: AbortSignal.abort() }),
        // @ts-expect-error -- the shutdown signal stays the caller's
        next(deps, { shutdown: AbortSignal.abort() }),
        // @ts-expect-error -- the detached sink stays the caller's
        next(deps, { waitUntil: () => undefined }),
        // @ts-expect-error -- the grace period stays the caller's
        next(deps, { detachGraceMs: 1 }),
        // @ts-expect-error -- a forwarded literal still names a caller key
        next(deps, { ...ctx, waitUntil: () => undefined }),
      ]);
      return next(deps);
    };
    typeOnly(() => [otherDeps, defect, aborted, otherValue, callerKeys]);
  });

  it('[RH-13] a named op takes one parameter, with and without deps', () => {
    const plain = one('plain');
    const typed = op<{ deps: { a: number } }>('typed')(async ({ deps }) => Promise.resolve(deps.a));

    expect([plain.length, typed.length]).toStrictEqual([1, 1]);
  });

  it("[RH-14] fields cannot replace the keys that stay the caller's", async () => {
    const other = recorder();
    const controller = abortController();
    const shutdown = abortController();
    const dropped: unknown[] = [];
    const forwarded: Traced = {
      runHook: other.runHook,
      signal: abortController().signal,
      shutdown: abortController().signal,
      waitUntil: (work) => dropped.push(work),
      detachGraceMs: 1,
      attempt: 4,
      traceId: 'forwarded',
    };
    const release = deferred<undefined>();
    const detached = op('detached')(async () => release.promise);
    const root = op('root')(async (ctx) => {
      await ctx.use(one('child'));
      ctx.waitUntil(detached);
      return ctx.attempt;
    });
    const caller: RunContext = {
      signal: controller.signal,
      shutdown: shutdown.signal,
      detachGraceMs: GRACE_MS,
    };

    const hook = recorder({ root: forwarded });
    const joined = run(root, {}, { ...caller, runHook: hook.runHook });
    const watcher = watch(joined);
    await flush();
    expect(watcher.isDone()).toBe(false);
    release.resolve(undefined);
    expect(await joined).toStrictEqual({ kind: 'ok', value: 4 });
    expect(hook.names()).toStrictEqual(['root', 'child', 'detached']);
    const child = hook.ctxOf('child');
    expect(child?.signal).toBe(controller.signal);
    expect(child?.shutdown).toBe(shutdown.signal);
    expect(child?.waitUntil).toBe(hook.ctxOf('root')?.waitUntil);
    expect(child?.detachGraceMs).toBe(GRACE_MS);
    expect(child?.traceId).toBe('forwarded');

    const hosted: unknown[] = [];
    const sink = (work: unknown): void => {
      hosted.push(work);
    };
    const withSink = recorder({ root: forwarded });
    const direct = callWith(root, { ...caller, waitUntil: sink, runHook: withSink.runHook });
    expect(await Promise.allSettled([direct])).toStrictEqual([
      { status: 'fulfilled', value: { kind: 'ok', value: 4 } },
    ]);
    expect(withSink.ctxOf('child')?.waitUntil).toBe(sink);
    expect([hosted.length, dropped.length]).toStrictEqual([1, 0]);
    expect(other.calls).toStrictEqual([]);

    const stopping = op('stopping')(async ({ signal }) => {
      controller.abort('stop');
      const reason: unknown = signal.reason;
      return Promise.resolve(reason);
    });
    const aborting = recorder({ stopping: forwarded });
    expect(await callWith(stopping, { ...caller, runHook: aborting.runHook })).toStrictEqual(
      ok('stop'),
    );

    const guarded: Traced = { traceId: 'guarded' };
    for (const key of CALLER_KEYS) {
      Object.defineProperty(guarded, key, {
        enumerable: true,
        get: () => throwNow(new Error(`read ${String(key)}`)),
      });
    }
    const unread = recorder({ guarding: guarded });
    const guarding = op('guarding')(async (ctx) => ctx.use(one('reached')));
    expect(await run(guarding, {}, { runHook: unread.runHook })).toStrictEqual({
      kind: 'ok',
      value: 1,
    });
    expect(unread.ctxOf('reached')?.traceId).toBe('guarded');
  });

  it("[RH-15] the caller's runHook property is read once for a whole tree of ops", async () => {
    const hook = recorder({ middle: { random: () => 0.5 } });
    const middle = op('middle')(async (ctx) => ctx.use(drawing('leaf')));
    const top = op('top')(async (ctx) => ctx.use(middle));
    const once = (first: RunHook | undefined) => {
      const ctx: RunContext = {};
      let reads = 0;
      Object.defineProperty(ctx, 'runHook', {
        enumerable: true,
        get: () => {
          reads += 1;
          return reads === 1 ? first : throwNow(new Error('read twice'));
        },
      });
      return { ctx, reads: () => reads };
    };

    const hooked = once(hook.runHook);
    expect(await callWith(top, hooked.ctx)).toStrictEqual(ok(0.5));
    expect(hook.names()).toStrictEqual(['top', 'middle', 'leaf']);
    expect(hooked.reads()).toBe(1);

    const unhooked = once(undefined);
    expect((await callWith(one('alone'), unhooked.ctx)).kind).toBe('ok');
    expect(unhooked.reads()).toBe(1);
  });
});
