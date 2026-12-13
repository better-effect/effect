/*
 * BDD description of the run hook spec (unit tests generated from this description).
 *
 * Feature: a run hook wraps every run of a named op.
 *   Given a context with runHook, when a named op runs, then the hook is called once per run
 *   with the name, the deps, the context and next; next runs the op with the fields it is given.
 *   Given no hook, then the op behaves as before, and its arity stays 2.
 *   Given a hook that breaks its contract (a throw, a wrong result, a cast-free misuse),
 *   then the call rejects, or the file fails to type-check at the marked line.
 *   Given fields that name the caller's own keys, then those keys are ignored and read never.
 *
 * Valid cases: RH-01, RH-02, RH-03, RH-04, RH-05, RH-08, RH-09, RH-12, RH-13, RH-14, RH-15.
 * Invalid cases: RH-06 (aborted signal, invalid attempt), RH-07 (failure versus throw), RH-10 (hook throws), RH-12 (type errors).
 * Exceptional cases: RH-11 (no added stack frame), RH-14 (getters that throw), RH-15 (a getter that reads once).
 */
import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../../kernel/src/airlock.ts';
import { all } from '../src/all.ts';
import type { HookFields, RunContext, RunHook } from '../src/index.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { op } from '../../kernel/src/op.ts';
import { any, race } from '../src/race-any.ts';
import { resource } from '../src/resource.ts';
import { err, ok } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { scope } from '../../kernel/src/scope.ts';
import { shield } from '../src/shield.ts';
import { timeout } from '../src/timeout.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { typeOnly } from '../../kernel/test/support/expect-type.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { failing, flush, settledPlain, throwing, throwNow } from '../../kernel/test/support/ops.ts';
import { watch } from './support/started.ts';

class NotFound extends NamedError('NotFound') {}

const LONG_MS = 60_000;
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

interface Traced extends RunContext {
  readonly traceId?: string;
}

interface Call {
  readonly name: string;
  readonly deps: unknown;
  readonly ctx: Traced;
}

interface Recorder {
  readonly runHook: RunHook;
  readonly calls: Call[];
  readonly events: string[];
  names: () => readonly string[];
  ctxOf: (name: string) => Traced | undefined;
}

function recorder(fieldsFor: Readonly<Record<string, Traced>> = {}): Recorder {
  const calls: Call[] = [];
  const events: string[] = [];
  const runHook: RunHook = async (name, deps, ctx, next) => {
    calls.push({ name, deps, ctx });
    events.push(`+${name}`);
    const fields: HookFields | undefined = fieldsFor[name];
    const outcome = await (fields === undefined ? next(deps) : next(deps, fields));
    events.push(`-${name}`);
    return outcome;
  };
  return {
    runHook,
    calls,
    events,
    names: () => calls.map((call) => call.name),
    ctxOf: (name) => calls.find((call) => call.name === name)?.ctx,
  };
}

function one(label: string): Op<number> {
  return op(label)(async () => Promise.resolve(1));
}

function drawing(label: string): Op<number> {
  return op(label)(async (ctx) => Promise.resolve(ctx.random()));
}

describe('core/run-hook', () => {
  it('[RH-01] the hook is called once with the name, the deps, the context and next', async () => {
    const got: unknown[][] = [];
    const runHook: RunHook = async (name, deps, ctx, next) => {
      got.push([name, deps, ctx, typeof next]);
      return next(deps);
    };
    const deps = {};
    const ctx: RunContext = { runHook };

    const result = await one('loadUser')(deps, ctx);

    expect(result).toStrictEqual(ok(1));
    expect(got).toHaveLength(1);
    expect(got[0]?.[0]).toBe('loadUser');
    expect(got[0]?.[1]).toBe(deps);
    expect(got[0]?.[2]).toBe(ctx);
    expect(got[0]?.[3]).toBe('function');
  });

  it("[RH-02] a sub-op is hooked inside its parent's next and sees the parent's fields", async () => {
    const random = (): number => 0.75;
    const hook = recorder({ parent: { random } });
    const parent = op('parent')(async (ctx) => ctx.use(drawing('child')));

    const result = await parent({}, { runHook: hook.runHook });

    expect(result).toStrictEqual(ok(0.75));
    expect(hook.events).toStrictEqual(['+parent', '+child', '-child', '-parent']);
    expect(hook.ctxOf('child')?.random).toBe(random);
  });

  it('[RH-03] every op the body starts is hooked and sees the fields', async () => {
    const hook = recorder({ root: { random: () => 0.25, traceId: 'trace-1' } });
    const root = op('root')(async (ctx) => {
      const held = await ctx.use(resource(drawing('resource'), () => undefined));
      await held[Symbol.asyncDispose]();
      const values = [
        ...(await ctx.use(all([drawing('all')]))),
        await ctx.use(race([drawing('race')])),
        await ctx.use(any([drawing('any')])),
        await ctx.use(shield(drawing('shield'))),
        await ctx.use(
          timeout(drawing('timeout'), LONG_MS, { orElse: () => drawing('timeout-else') }),
        ),
        held.value,
        await ctx.use(
          scope(async (owner) => {
            const done = await owner.spawn(drawing('spawned')).done;
            return done.kind === 'ok' ? done.value : -1;
          }),
        ),
      ];
      ctx.waitUntil(drawing('detached'));
      return values;
    });

    const outcome = await run(root, {}, { runHook: hook.runHook });

    const started = ['resource', 'all', 'race', 'any', 'shield', 'timeout', 'spawned', 'detached'];
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: [0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25],
    });
    expect(hook.names()).toStrictEqual(['root', ...started]);
    expect(started.map((name) => hook.ctxOf(name)?.traceId)).toStrictEqual(
      started.map(() => 'trace-1'),
    );
    expect(started.map((name) => hook.ctxOf(name)?.random?.())).toStrictEqual(
      started.map(() => 0.25),
    );
  });

  it("[RH-04] other deps given to next reach the body and its sub-ops, not the caller's object", async () => {
    interface Spec {
      deps: { id: string };
    }
    const runHook: RunHook = async (name, deps, _ctx, next) =>
      name === 'parent' ? next({ ...deps, id: 'replaced' }) : next(deps);
    const child = op<Spec>('child')(async ({ deps }) => Promise.resolve(deps.id));
    const parent = op<Spec>('parent')(async (ctx) => [ctx.deps.id, await ctx.use(child)]);
    const deps = { id: 'original' };

    const result = await parent(deps, { runHook });

    expect(result).toStrictEqual(ok(['replaced', 'replaced']));
    expect(deps).toStrictEqual({ id: 'original' });
  });

  it("[RH-05] next keeps the caller's context and lays the given fields over it", async () => {
    const controller = new AbortController();
    const caller: RunContext = {
      signal: controller.signal,
      clock: manualClock(500),
      random: () => 0.1,
      attempt: 3,
    };
    const probe = op('probe')(async (ctx) =>
      Promise.resolve({
        signal: ctx.signal,
        now: ctx.now(),
        random: ctx.random(),
        attempt: ctx.attempt,
      }),
    );
    const seenWith = async (fields?: HookFields) => {
      const runHook: RunHook = async (_name, deps, _ctx, next) =>
        fields === undefined ? next(deps) : next(deps, fields);
      return probe({}, { ...caller, runHook });
    };
    const kept = { signal: controller.signal, now: 500, random: 0.1, attempt: 3 };

    expect(await seenWith()).toStrictEqual(ok(kept));
    expect(await seenWith({ attempt: 5 })).toStrictEqual(ok({ ...kept, attempt: 5 }));
    expect(await seenWith({ clock: manualClock(900), random: () => 0.9 })).toStrictEqual(
      ok({ ...kept, now: 900, random: 0.9 }),
    );
  });

  it('[RH-06] an aborted signal still reaches the hook, and an invalid attempt does not', async () => {
    const rejections: unknown[] = [];
    let calls = 0;
    let ran = false;
    const runHook: RunHook = async (_name, deps, _ctx, next) => {
      calls += 1;
      const pending = next(deps);
      void pending.catch((error: unknown) => rejections.push(error));
      return pending;
    };
    const loadUser = op('loadUser')(async () => {
      ran = true;
      return Promise.resolve(1);
    });
    const reason = new Error('stopped');
    const aborted: RunContext = { signal: AbortSignal.abort(reason), runHook };

    await expect(loadUser({}, aborted)).rejects.toBe(reason);
    expect(await run(loadUser, {}, aborted)).toStrictEqual({ kind: 'aborted', reason });
    expect(rejections).toStrictEqual([reason, reason]);
    expect([calls, ran]).toStrictEqual([2, false]);

    const invalid: RunContext = { attempt: 0, runHook };
    await expect(loadUser({}, invalid)).rejects.toThrow(RangeError);
    expect((await run(loadUser, {}, invalid)).kind).toBe('defect');
    expect(calls).toBe(2);
  });

  it('[RH-07] next ends as the body does: a typed failure resolves, a throw rejects', async () => {
    const seen: unknown[] = [];
    const runHook: RunHook = async (_name, deps, _ctx, next) => {
      const pending = next(deps);
      void pending.then(
        (outcome) => seen.push({ resolved: outcome }),
        (error: unknown) => seen.push({ rejected: error }),
      );
      return pending;
    };
    const failure = new NotFound();
    const boom = new Error('boom');

    expect(await failing(failure)({}, { runHook })).toStrictEqual(err(failure));
    await expect(throwing(boom)({}, { runHook })).rejects.toBe(boom);
    expect(await run(throwing(boom), {}, { runHook })).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(seen).toStrictEqual([
      { resolved: err(failure) },
      { rejected: boom },
      { rejected: boom },
    ]);
  });

  it("[RH-08] fields leave core's bookkeeping for abort reasons and detached work in place", async () => {
    const draws: number[] = [];
    const fields: HookFields = { random: () => 0.5 };
    const runHook: RunHook = async (_name, deps, _ctx, next) => next(deps, fields);
    const failure = new NotFound();
    const gate = deferred<undefined>();
    const controller = new AbortController();
    const main = op<{ errors: NotFound }>('main')(async (ctx) => {
      await gate.promise;
      draws.push(ctx.random());
      return ctx.fail(failure);
    });
    const settling = settledPlain(main, { signal: controller.signal, runHook });
    await flush();
    controller.abort('halt');
    gate.resolve(undefined);

    expect(await settling).toStrictEqual({ kind: 'failure', error: failure, errors: ['halt'] });

    const release = deferred<undefined>();
    const detached = op('detached')(async (ctx) => {
      await release.promise;
      draws.push(ctx.random());
      return 1;
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve('done');
    });
    const joined = run(parent, {}, { runHook });
    const watcher = watch(joined);
    await flush();
    expect(watcher.isDone()).toBe(false);
    release.resolve(undefined);
    expect(await joined).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(draws).toStrictEqual([0.5, 0.5]);
  });

  it('[RH-09] only named ops are hooked, not a combinator or an airlock op', async () => {
    const hook = recorder();
    const wrapped = airlock({ classify: (thrown) => thrown })(() => 'raw');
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

    await expect(one('loadUser')({}, { runHook })).rejects.toBe(boom);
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
      const traceId: unknown = Reflect.get(deps, 'traceId');
      return Promise.resolve([deps.a, traceId]);
    });

    expect(await reading({ a: 1 }, { runHook: enrich })).toStrictEqual(ok([1, 't1']));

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

  it('[RH-13] [regression] a named op takes two parameters, with and without deps', () => {
    const plain = one('plain');
    const typed = op<{ deps: { a: number } }>('typed')(async ({ deps }) => Promise.resolve(deps.a));

    expect([plain.length, typed.length]).toStrictEqual([2, 2]);
  });

  it("[RH-14] fields cannot replace the keys that stay the caller's", async () => {
    const other = recorder();
    const controller = new AbortController();
    const shutdown = new AbortController();
    const dropped: unknown[] = [];
    const forwarded: Traced = {
      runHook: other.runHook,
      signal: new AbortController().signal,
      shutdown: new AbortController().signal,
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
    await root({}, { ...caller, waitUntil: sink, runHook: withSink.runHook });
    expect(withSink.ctxOf('child')?.waitUntil).toBe(sink);
    expect([hosted.length, dropped.length]).toStrictEqual([1, 0]);
    expect(other.calls).toStrictEqual([]);

    const stopping = op('stopping')(async ({ signal }) => {
      controller.abort('stop');
      const reason: unknown = signal.reason;
      return Promise.resolve(reason);
    });
    const aborting = recorder({ stopping: forwarded });
    expect(await stopping({}, { ...caller, runHook: aborting.runHook })).toStrictEqual(ok('stop'));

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
    expect(await top({}, hooked.ctx)).toStrictEqual(ok(0.5));
    expect(hook.names()).toStrictEqual(['top', 'middle', 'leaf']);
    expect(hooked.reads()).toBe(1);

    const unhooked = once(undefined);
    expect((await one('alone')({}, unhooked.ctx)).kind).toBe('ok');
    expect(unhooked.reads()).toBe(1);
  });
});
