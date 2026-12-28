import { op } from '@better-effect/core';
import type { Op, OpContext, RunContext } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { addAbortListener } from 'node:events';
import { observe } from '../../kernel/test/support/probes.ts';
import { memo } from '../src/index.ts';
import { MINUTE, id } from './support/memo-fixtures.ts';
import { always, blow, call, deferred, flush, loader, succeed, throwNow } from './support/ops.ts';
import type { Deferred, Step } from './support/ops.ts';
import { start } from './support/scoped-call.ts';
import {
  GRACE,
  USER_KEY,
  gatedStore,
  persistIn,
  stopWatching,
  watchUnhandled,
} from './support/stores.ts';
import type { User } from './support/stores.ts';

const MODES = ['share', 'separate'] as const;

interface Stubborn {
  readonly cleanup: Deferred<undefined>;
  readonly factory: (key: string) => Op<string>;
  readonly loads: string[];
  readonly release: (index: number, step: Step<string, never>) => Promise<void>;
}

function stubborn(onAbort: 'slow cleanup' | 'ignores the signal'): Stubborn {
  const gates: Deferred<Step<string, never>>[] = [];
  const cleanup = deferred<undefined>();
  const loads: string[] = [];
  const factory = (key: string): Op<string> =>
    op('stubborn')(async (ctx: OpContext<never, object>): Promise<string> => {
      loads.push(key);
      const gate = deferred<Step<string, never>>();
      gates.push(gate);
      if (onAbort === 'slow cleanup') {
        addAbortListener(ctx.signal, () => {
          gate.resolve(succeed('aborted'));
        });
      }
      const step = await gate.promise;
      if (ctx.signal.aborted) await cleanup.promise;
      return step.kind === 'ok' ? step.value : throwNow(new Error('the load broke'));
    });
  const release = async (index: number, step: Step<string, never>): Promise<void> => {
    gates[index]?.resolve(step);
    await flush();
  };
  return { cleanup, factory, loads, release };
}

function ok<A>(value: A) {
  return { kind: 'ok', value };
}

function left(reason: string) {
  return { kind: 'aborted', reason };
}

describe('cache/memo refresh abort', () => {
  afterEach(stopWatching);

  it('[MHD-15] calls join a refresh of a missing key and leave nothing when all abort', async () => {
    const source = stubborn('ignores the signal');
    const m = memo(source.factory, { key: id });
    const refreshed = call(m.refresh('a'));
    await flush();
    const joined = call(m('a'));
    await flush();
    expect(source.loads).toHaveLength(1);
    await source.release(0, succeed('one'));
    expect([await refreshed, await joined]).toStrictEqual([ok('one'), ok('one')]);

    const first = start(m.refresh('b'));
    await flush();
    const second = start(m('b'));
    await flush();
    first.abort('first');
    second.abort('second');
    expect([await first.done, await second.done]).toStrictEqual([left('first'), left('second')]);
    const next = call(m('b'));
    await flush();
    expect(source.loads).toStrictEqual(['a', 'b', 'b']);
    await source.release(2, succeed('two'));
    expect(await next).toStrictEqual(ok('two'));

    const leaver = start(m.refresh('c'));
    await flush();
    const stayer = call(m('c'));
    await flush();
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(left('left'));
    await source.release(3, succeed('three'));
    expect(await stayer).toStrictEqual(ok('three'));
    expect(m.peek('c')).toStrictEqual(ok('three'));
    expect(source.loads).toStrictEqual(['a', 'b', 'b', 'c']);
  });

  it('[MHD-35] a refresh that leaves while it waits for its turn keeps the order of the others', async () => {
    for (const ending of ['value', 'defect'] as const) {
      const source = stubborn('ignores the signal');
      const m = memo(source.factory, { key: id });
      m.set('a', 'old');
      const callers = [1, 2, 3].map(() => start(m.refresh('a')));
      await flush();
      const settled: number[] = [];
      const watched = callers.map(async (caller, index) => {
        await caller.done;
        settled.push(index + 1);
      });
      await source.release(1, succeed('two'));
      expect(m.peek('a')).toStrictEqual(ok('old'));
      callers[1]?.abort('left');
      await flush();
      expect(settled).toStrictEqual([2]);
      await source.release(2, succeed('three'));
      expect(settled).toStrictEqual([2]);
      await source.release(0, ending === 'value' ? succeed('one') : blow(new Error('one broke')));
      await Promise.all(watched);
      expect(settled).toStrictEqual([2, 1, 3]);
      expect(await callers[1]?.done).toStrictEqual(left('left'));
      expect((await callers[0]?.done)?.kind).toBe(ending === 'value' ? 'ok' : 'defect');
      expect(await callers[2]?.done).toStrictEqual(ok('three'));
      expect(m.peek('a')).toStrictEqual(ok('three'));
    }
  });

  it('[MHD-39] a caller that aborts its refresh settles at once and a late value is dropped', async () => {
    for (const inFlight of MODES) {
      for (const behaviour of ['slow cleanup', 'ignores the signal'] as const) {
        const watch = watchUnhandled();
        const source = stubborn(behaviour);
        const m = memo(source.factory, { key: id, inFlight });
        m.set('a', 'old');
        const caller = start(m.refresh('a'));
        await flush();
        caller.abort('gone');
        expect(await caller.done).toStrictEqual(left('gone'));
        expect(m.peek('a')).toStrictEqual(ok('old'));
        await source.release(0, succeed('late'));
        source.cleanup.resolve(undefined);
        await flush();
        expect(m.peek('a')).toStrictEqual(ok('old'));
        expect(watch.seen).toStrictEqual([]);

        const blocked = stubborn(behaviour);
        const other = memo(blocked.factory, { key: id, inFlight });
        other.set('a', 'old');
        const first = start(other.refresh('a'));
        await flush();
        const second = call(other.refresh('a'));
        await flush();
        first.abort('first');
        await blocked.release(1, succeed('second'));
        expect(await second).toStrictEqual(ok('second'));
        expect(await first.done).toStrictEqual(left('first'));
        await blocked.release(0, succeed('late'));
        blocked.cleanup.resolve(undefined);
        await flush();
        expect(other.peek('a')).toStrictEqual(ok('second'));
        expect(watch.seen).toStrictEqual([]);
      }
    }

    const source = stubborn('ignores the signal');
    const stop: { abort: () => void } = { abort: () => undefined };
    const m = memo(source.factory, {
      key: id,
      ttl: (result) => {
        if (result.kind === 'ok' && result.value === 'late') stop.abort();
        return MINUTE;
      },
    });
    m.set('a', 'old');
    const caller = start(m.refresh('a'));
    stop.abort = () => {
      caller.abort('from ttl');
    };
    await flush();
    await source.release(0, succeed('late'));
    expect(await caller.done).toStrictEqual(left('from ttl'));
    expect(m.peek('a')).toStrictEqual(ok('old'));
  });

  it('[MHD-41] a write during a shared refresh of a missing key makes the next call load', async () => {
    for (const how of ['invalidate', 'invalidateAll'] as const) {
      const source = stubborn('ignores the signal');
      const m = memo(source.factory, { key: id });
      const refreshed = call(m.refresh('a'));
      await flush();
      const joined = call(m('a'));
      await flush();
      if (how === 'invalidate') m.invalidate('a');
      else m.invalidateAll();
      const later = call(m('a'));
      await flush();
      expect(source.loads).toHaveLength(2);
      await source.release(1, succeed('later'));
      await source.release(0, succeed('refreshed'));
      expect([await refreshed, await joined, await later]).toStrictEqual([
        ok('refreshed'),
        ok('refreshed'),
        ok('later'),
      ]);
      expect(m.peek('a')).toStrictEqual(ok('later'));
    }
  });

  it('[MHD-42] an abort while the store write of a refresh is open keeps the new entry', async () => {
    const gate = deferred<undefined>();
    const recorded = gatedStore({ set: gate.promise });
    const source = loader<string, User, never>(always(succeed(GRACE)));
    const m = memo(source.factory, { key: id, persist: persistIn(recorded) });
    const caller = start(m.refresh('1'));
    await flush();
    expect(m.peek('1')).toStrictEqual(ok(GRACE));
    caller.abort('gone');
    expect(await caller.done).toStrictEqual(left('gone'));
    gate.resolve(undefined);
    await flush();
    expect(m.peek('1')).toStrictEqual(ok(GRACE));
    expect(recorded.map.get(USER_KEY)).toStrictEqual({ kind: 'ok', value: GRACE, expiresAt: null });
  });

  it('[MHD-267-1] [regression] a refresh that waits for its turn leaves after an abort event on its live signal', async () => {
    const source = stubborn('ignores the signal');
    const m = memo(source.factory, { key: id });
    m.set('a', 'old');
    const signals: AbortSignal[] = [];
    const refresh = m.refresh('a');
    const watched: Op<string> = async (...args) => {
      const ctx: RunContext | undefined = args.at(-1);
      if (ctx?.signal !== undefined) signals.push(ctx.signal);
      return await refresh(...args);
    };
    const first = start(m.refresh('a'));
    const second = start(watched);
    const third = start(m.refresh('a'));
    const seen = observe(second.done);
    await flush();
    await source.release(1, succeed('two'));
    await source.release(2, succeed('three'));
    expect(signals).toHaveLength(1);
    for (const signal of signals) signal.dispatchEvent(new Event('abort'));
    await flush();
    expect(seen()).toStrictEqual({ state: 'pending' });
    second.abort('left');
    await flush();
    expect(seen()).toStrictEqual({ state: 'resolved', value: left('left') });
    await source.release(0, succeed('one'));
    expect([await first.done, await third.done]).toStrictEqual([ok('one'), ok('three')]);
  });
});
