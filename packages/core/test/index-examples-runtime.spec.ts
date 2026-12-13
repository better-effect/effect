import { describe, expect, it } from '@rstest/core';
import { NamedError, all, op, recover, resource, run, timeout } from '../src/index.ts';
import type { Clock, ErrorOf, Result } from '../src/index.ts';
import { AbandonedWork, scope } from '../../kernel/src/scope.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifyingAirlock } from '../../kernel/test/support/classifying-airlock.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flush, flushAll, untilAborted } from '../../kernel/test/support/ops.ts';
import { NotFound, entryNamespace } from './support/entry-fixtures.ts';
import type { DbError } from './support/entry-fixtures.ts';

const STUBBORN_ABANDON_MS = 100;

describe('core/index', () => {
  describe('ex4 concurrency', () => {
    function ex4(delays: Record<string, number>, firstDelay = 0) {
      const stopped: string[] = [];
      const aborted: string[] = [];
      const log = {
        inFlight: 0,
        peak: 0,
        stopped,
        aborted,
      };
      const loadUser = (id: string, ms: number | undefined = delays[id]) =>
        op<{ errors: NotFound | DbError }>('index-930')(async (ctx) => {
          log.inFlight += 1;
          log.peak = Math.max(log.peak, log.inFlight);
          using finalizers = new DisposableStack();
          finalizers.defer(() => {
            log.inFlight -= 1;
            log.stopped.push(id);
            if (ctx.signal.aborted) log.aborted.push(id);
          });
          if (id === 'b-fails') return ctx.fail(new NotFound({ id }));
          await ctx.sleep(ms ?? 0);
          return { id };
        });
      const dashboard = (ids: readonly string[]) =>
        op<{ errors: NotFound | DbError }>('dashboard')(async (ctx) => {
          const users = await ctx.use(
            all(
              ids.map((id) => loadUser(id)),
              { concurrency: 4 },
            ),
          );
          const bounded = timeout(loadUser(ids[0] ?? '', firstDelay), 2000);
          const guarded = recover(bounded, { TimeoutLimitError: () => undefined });
          const first = await ctx.use(guarded);
          return { users, first };
        });
      return { log, loadUser, dashboard };
    }

    it('[new] ex4 dashboard runs ops with bounded concurrency in input order', async () => {
      const { log, dashboard } = ex4({ a: 10, b: 5, c: 1 });
      const clock = manualClock();
      const pending = run(dashboard(['a', 'b', 'c']), {}, { clock });
      await clock.advance(10);
      await clock.advance(10);
      const outcome = await pending;
      expect(outcome.kind).toBe('ok');
      if (outcome.kind === 'ok') {
        expect(outcome.value.users).toStrictEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
      }
      expect(log.peak).toBeLessThanOrEqual(4);
    });

    it('[new] ex4 timeout is handled by tag with a fallback value', async () => {
      const { log, dashboard } = ex4({ slow: 0 }, 5000);
      const clock = manualClock();
      const pending = run(dashboard(['slow']), {}, { clock });
      await clock.advance(2000);
      const outcome = await pending;
      expect(outcome.kind).toBe('ok');
      if (outcome.kind === 'ok') expect(outcome.value.first).toBeUndefined();
      expect(log.stopped).toContain('slow');
      expect(log.inFlight).toBe(0);
    });

    it('[new] ex4 one failing id fails the whole dashboard and the others are aborted', async () => {
      const { log, dashboard } = ex4({ a: 100, c: 100 });
      const clock = manualClock();
      const outcome = await run(dashboard(['a', 'b-fails', 'c']), {}, { clock });
      expect(outcome).toStrictEqual({
        kind: 'failure',
        error: new NotFound({ id: 'b-fails' }),
      });
      expect(log.aborted.toSorted()).toStrictEqual(['a', 'c']);
    });

    it('[PS-03] ex4 the dashboard loads run as children of a scope from the entry', async () => {
      expect((await entryNamespace())['scope']).toBe(scope);
      const { loadUser } = ex4({ a: 10, b: 5, c: 1 });
      type LoadError = ErrorOf<ReturnType<typeof loadUser>>;
      const sizes: number[] = [];
      const dashboard = scope<readonly Result<{ id: string }, LoadError>[], LoadError>(
        async (group) => {
          const tasks = ['a', 'b', 'c'].map((id) => group.spawn(loadUser(id)));
          sizes.push(group.size);
          const results: Result<{ id: string }, LoadError>[] = [];
          for (const task of tasks) results.push(await task.done);
          return results;
        },
        { onExit: 'join' },
      );
      const clock = manualClock();
      const pending = run(dashboard, {}, { clock });
      await clock.advance(10);
      expect(await pending).toStrictEqual({
        kind: 'ok',
        value: [
          { kind: 'ok', value: { id: 'a' } },
          { kind: 'ok', value: { id: 'b' } },
          { kind: 'ok', value: { id: 'c' } },
        ],
      });
      expect(sizes).toStrictEqual([3]);
    });

    it('[PS-04] AbandonedWork from the entry is the defect of an abandoned scope', async () => {
      expect((await entryNamespace())['AbandonedWork']).toBe(AbandonedWork);
      const gate = deferred<undefined>();
      const stuck = op('stuck')(async () => {
        await gate.promise;
        return 'late';
      });
      const target = scope(
        async (group) => {
          group.spawn(stuck);
          return Promise.resolve(1);
        },
        { onExit: 'abort', abandonAfter: STUBBORN_ABANDON_MS },
      );
      const clock = manualClock();
      const pending = run(target, {}, { clock });
      await flushAll();
      await clock.advance(STUBBORN_ABANDON_MS);
      const outcome = await pending;
      expect(outcome.kind).toBe('defect');
      if (outcome.kind === 'defect') {
        expect(outcome.defect).toBeInstanceOf(AbandonedWork);
        expect(outcome.defect).toMatchObject({ names: ['stuck'], ms: STUBBORN_ABANDON_MS });
      }
      gate.resolve(undefined);
      await flush();
    });
  });

  describe('ex5 resources', () => {
    interface Conn {
      query: (signal: AbortSignal) => Promise<number>;
      close: () => Promise<void>;
    }
    function ex5(dial: (signal: AbortSignal) => Promise<Conn>) {
      class ConnectFailed extends NamedError('ConnectFailed')<{
        readonly cause: unknown;
      }> {}
      const connect = classifyingAirlock((cause) => new ConnectFailed({ cause }))(dial);
      const countUsers = op<{ errors: InstanceType<typeof ConnectFailed> }>('countUsers')(async (
        ctx,
      ) => {
        await using lease = await ctx.use(
          resource(connect, async (connection) => connection.close()),
        );
        return await lease.value.query(ctx.signal);
      });
      return { ConnectFailed, countUsers };
    }
    function conn(query: (signal: AbortSignal) => Promise<number>) {
      const closed = { count: 0 };
      const value: Conn = {
        query,
        close: async () => {
          closed.count += 1;
          return Promise.resolve();
        },
      };
      return { closed, value };
    }

    it('[new] ex5 connect releases the connection once after countUsers', async () => {
      const c = conn(async () => Promise.resolve(3));
      const { countUsers } = ex5(async () => Promise.resolve(c.value));
      expect(await run(countUsers)).toStrictEqual({ kind: 'ok', value: 3 });
      expect(c.closed.count).toBe(1);
    });

    it('[new] ex5 close runs when the query rejects (defect)', async () => {
      const boom = new Error('q');
      const c = conn(async () => Promise.reject(boom));
      const { countUsers } = ex5(async () => Promise.resolve(c.value));
      expect(await run(countUsers)).toStrictEqual({ kind: 'defect', defect: boom });
      expect(c.closed.count).toBe(1);
    });

    it('[new] ex5 close runs when the run is aborted', async () => {
      const c = conn(async (signal) => untilAborted(signal));
      const { countUsers } = ex5(async () => Promise.resolve(c.value));
      const controller = abortController();
      const pending = run(countUsers, {}, { signal: controller.signal });
      await flush();
      expect(c.closed.count).toBe(0);
      controller.abort('stop');
      expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'stop' });
      expect(c.closed.count).toBe(1);
    });

    it('[new] ex5 a failed dial is a typed ConnectFailed and nothing is closed', async () => {
      const c = conn(async () => Promise.resolve(1));
      const refused = new Error('refused');
      const { ConnectFailed, countUsers } = ex5(async () => Promise.reject(refused));
      const outcome = await run(countUsers);
      expect(outcome.kind).toBe('failure');
      if (outcome.kind === 'failure') {
        expect(outcome.error).toBeInstanceOf(ConnectFailed);
        expect(outcome.error).toHaveProperty('cause', refused);
      }
      expect(c.closed.count).toBe(0);
    });
  });

  it('[new] ex6 poll runs on a manual clock without real waiting', async () => {
    const time = { now: 0 };
    const clock: Clock = {
      now: () => time.now,
      sleep: async (ms) => {
        time.now += ms;
        return Promise.resolve();
      },
      monotonic: () => time.now,
    };
    const poll = op('poll')(async (ctx) => {
      const started = ctx.now();
      await ctx.sleep(5 * 60000);
      return ctx.now() - started;
    });
    const began = performance.now();
    expect(await run(poll, {}, { clock })).toStrictEqual({
      kind: 'ok',
      value: 300000,
    });
    expect(performance.now() - began).toBeLessThan(1000);
  });

  it('[new] ex6 a run without a clock uses the real one and still works', async () => {
    const measured = op('measured')(async (ctx) => {
      const started = ctx.now();
      await ctx.sleep(1);
      return ctx.now() - started;
    });
    const outcome = await run(measured);
    expect(outcome.kind).toBe('ok');
    if (outcome.kind === 'ok') expect(outcome.value).toBeGreaterThanOrEqual(0);
  });
});
