import { describe, expect, it } from '@rstest/core';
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
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { failing, flush, settledPlain, throwing } from '../../kernel/test/support/ops.ts';
import { watch } from './support/started.ts';
import { drawing, one, recorder } from './support/run-hook.ts';
import { callWith } from '../../kernel/test/support/call.ts';

class NotFound extends NamedError('NotFound') {}

const LONG_MS = 60_000;

describe('core/run-hook', () => {
  it('[RH-01] the hook is called once with the name, the deps, the context and next', async () => {
    const got: unknown[][] = [];
    const runHook: RunHook = async (name, deps, ctx, next) => {
      got.push([name, deps, ctx, typeof next]);
      return next(deps);
    };
    const deps = {};
    const options = { deps, runHook };

    const result = await callWith(one('loadUser'), options);

    expect(result).toStrictEqual(ok(1));
    expect(got).toHaveLength(1);
    expect(got[0]?.[0]).toBe('loadUser');
    expect(got[0]?.[1]).toBe(deps);
    expect(got[0]?.[2]).toBe(options);
    expect(got[0]?.[3]).toBe('function');
  });

  it("[RH-02] a sub-op is hooked inside its parent's next and sees the parent's fields", async () => {
    const random = (): number => 0.75;
    const hook = recorder({ parent: { random } });
    const parent = op('parent')(async (ctx) => ctx.use(drawing('child')));

    const result = await callWith(parent, { runHook: hook.runHook });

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

    const result = await callWith(parent, { deps, runHook });

    expect(result).toStrictEqual(ok(['replaced', 'replaced']));
    expect(deps).toStrictEqual({ id: 'original' });
  });

  it("[RH-05] next keeps the caller's context and lays the given fields over it", async () => {
    const controller = abortController();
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
      return callWith(probe, { ...caller, runHook });
    };
    const kept = { signal: controller.signal, now: 500, random: 0.1, attempt: 3 };

    expect(await seenWith()).toStrictEqual(ok(kept));
    expect(await seenWith({ attempt: 5 })).toStrictEqual(ok({ ...kept, attempt: 5 }));
    expect(await seenWith({ clock: manualClock(900), random: () => 0.9 })).toStrictEqual(
      ok({ ...kept, now: 900, random: 0.9 }),
    );
  });

  it('[RH-06] an aborted signal still reaches the hook, and an invalid attempt does not', async () => {
    let calls = 0;
    let ran = false;
    const runHook: RunHook = async (_name, deps, _ctx, next) => {
      calls += 1;
      return next(deps);
    };
    const loadUser = op('loadUser')(async () => {
      ran = true;
      return Promise.resolve(1);
    });
    const reason = new Error('stopped');
    const aborted: RunContext = { signal: AbortSignal.abort(reason), runHook };

    await expect(callWith(loadUser, aborted)).rejects.toBe(reason);
    expect(await run(loadUser, {}, aborted)).toStrictEqual({ kind: 'aborted', reason });
    expect([calls, ran]).toStrictEqual([2, false]);

    const invalid: RunContext = { attempt: 0, runHook };
    await expect(callWith(loadUser, invalid)).rejects.toThrow(RangeError);
    expect((await run(loadUser, {}, invalid)).kind).toBe('defect');
    expect(calls).toBe(2);
  });

  it('[RH-07] next ends as the body does: a typed failure resolves, a throw rejects', async () => {
    let hooked = 0;
    const runHook: RunHook = async (_name, deps, _ctx, next) => {
      hooked += 1;
      return next(deps);
    };
    const failure = new NotFound();
    const boom = new Error('boom');

    expect(await callWith(failing(failure), { runHook })).toStrictEqual(err(failure));
    await expect(callWith(throwing(boom), { runHook })).rejects.toBe(boom);
    expect(await run(throwing(boom), {}, { runHook })).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(hooked).toBe(3);
  });

  it("[RH-08] fields leave core's bookkeeping for abort reasons and detached work in place", async () => {
    const draws: number[] = [];
    const fields: HookFields = { random: () => 0.5 };
    const runHook: RunHook = async (_name, deps, _ctx, next) => next(deps, fields);
    const failure = new NotFound();
    const gate = deferred<undefined>();
    const controller = abortController();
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
});
