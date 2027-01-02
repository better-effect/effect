import { AsyncLocalStorage } from 'node:async_hooks';
import { describe, expect, it } from '@rstest/core';
import { cancellation } from '../../kernel/src/internal/cancellation.ts';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { collectGarbage } from '../../kernel/test/support/garbage.ts';
import { afterTask } from '../../kernel/test/support/host-timers.ts';
import { stopAbortEvent } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { onAbort, throwNow } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { all, allSettled } from '../src/all.ts';
import { any, race } from '../src/race-any.ts';
import { EXTERNAL, spawnAll } from './support/structured-concurrency.ts';

const WAIT_MS = 10;
const CALLER = 'caller';

interface Starter {
  readonly name: string;
  readonly startId: string;
  readonly contextId: string;
  readonly start: (children: readonly Op<string>[]) => Op<unknown>;
}

const STARTERS: readonly Starter[] = [
  {
    name: 'scope',
    startId: 'SCF-01',
    contextId: 'SCF-02',
    start: (children) => spawnAll(children),
  },
  { name: 'all', startId: 'SCF-17', contextId: 'SCF-21', start: (children) => all(children) },
  {
    name: 'allSettled',
    startId: 'SCF-18',
    contextId: 'SCF-22',
    start: (children) => allSettled(children),
  },
  { name: 'race', startId: 'SCF-19', contextId: 'SCF-23', start: (children) => race(children) },
  { name: 'any', startId: 'SCF-20', contextId: 'SCF-24', start: (children) => any(children) },
];

describe('caller abort events', () => {
  for (const [name, start, stopped, forged, later] of [
    ['all', (children: readonly Op<string>[]) => all(children), 'SCF-84', 'SCF-85', 'SCF-90'],
    [
      'allSettled',
      (children: readonly Op<string>[]) => allSettled(children),
      'SCF-86',
      'SCF-87',
      'SCF-91',
    ],
    ['scope', spawnAll<string, never>, 'SCF-88', 'SCF-89', 'SCF-92'],
  ] as const) {
    for (const [id, mode] of [
      [stopped, 'stopped'],
      [forged, 'forged'],
      [later, 'forged then real'],
    ] as const) {
      it(`[${id}] ${name} follows the caller signal when the abort event is ${mode} @D-38`, async () => {
        const caller = cancellation();
        const gate = deferred<undefined>();
        const reasons: unknown[] = [];
        const child = op('child')(async (ctx) => {
          onAbort(ctx.signal, () => {
            reasons.push(ctx.signal.reason);
          });
          await gate.promise;
          return ctx.signal.aborted ? throwNow(ctx.signal.reason) : 'done';
        });
        if (mode === 'stopped') {
          stopAbortEvent(caller.signal);
        }
        const target: Op<unknown> = start([child]);
        const pending = run(target, {}, { signal: caller.signal });
        if (mode !== 'stopped') {
          caller.signal.dispatchEvent(new Event('abort'));
        }
        const before = [...reasons];
        if (mode !== 'forged') {
          caller.abort(EXTERNAL);
        }
        gate.resolve(undefined);
        const outcome = await pending;
        expect(before).toStrictEqual([]);
        expect(reasons).toStrictEqual(mode === 'forged' ? [] : [EXTERNAL]);
        expect(outcome.kind).toBe(mode === 'forged' ? 'ok' : 'aborted');
        if (outcome.kind === 'aborted') {
          expect(outcome.reason).toBe(EXTERNAL);
        }
      });
    }
  }
});

function droppedRun(target: Op<unknown>): WeakRef<AbortSignal> {
  const caller = cancellation();
  settledProbe(run(target, {}, { signal: caller.signal }));
  return new WeakRef(caller.signal);
}

describe('caller signal retention', () => {
  const hung = op('hung')(async () => deferred<string>().promise);
  for (const [id, name, start] of [
    ['SCF-93', 'scope', (child: Op<string>): Op<unknown> => spawnAll([child])],
    ['SCF-94', 'all', (child: Op<string>): Op<unknown> => all([child])],
    ['SCF-95', 'allSettled', (child: Op<string>): Op<unknown> => allSettled([child])],
  ] as const) {
    it(`[${id}] ${name} that never ends does not keep the signal of its caller in memory @D-38`, async () => {
      const caller = droppedRun(start(hung));
      await collectGarbage();
      expect(caller.deref() === undefined).toBe(true);
    });
  }
});

describe('core structured concurrency conformance', () => {
  for (const starter of STARTERS) {
    it(`[${starter.startId}] [regression] ${starter.name} runs every child up to its first await before run returns @D-38`, async () => {
      const log: string[] = [];
      const gate = deferred<undefined>();
      const child = (label: string): Op<string> =>
        op('child')(async () => {
          log.push(`${label} first`);
          await gate.promise;
          return label;
        });
      const pending = run(starter.start([child('a'), child('b')]));
      log.push('after run');
      expect(log).toStrictEqual(['a first', 'b first', 'after run']);
      gate.resolve(undefined);
      expect((await pending).kind).toBe('ok');
    });

    it(`[${starter.contextId}] [regression] a child of ${starter.name} and its sub-op read the async context of the caller, also after each wait @D-38`, async () => {
      const storage = new AsyncLocalStorage<string>();
      const clock = manualClock();
      const gate = deferred<undefined>();
      const seen: (string | undefined)[] = [];
      const note = op('note')(async () => {
        seen.push(storage.getStore());
        return Promise.resolve();
      });
      const child = op('child')(async (ctx) => {
        seen.push(storage.getStore());
        await ctx.use(note);
        await ctx.sleep(WAIT_MS);
        seen.push(storage.getStore());
        await gate.promise;
        seen.push(storage.getStore());
        return 'done';
      });
      const pending = storage.run(CALLER, async () => run(starter.start([child]), {}, { clock }));
      await storage.run('releaser', async () => {
        await clock.advance(WAIT_MS);
        gate.resolve(undefined);
      });
      expect((await pending).kind).toBe('ok');
      expect(seen).toStrictEqual([CALLER, CALLER, CALLER, CALLER]);
    });
  }

  it('[B-Effect-coreconc01-96] [regression] a waiter resumes in its own async context, or in none, and not in the one of the resolver', async () => {
    const storage = new AsyncLocalStorage<string>();
    const gate = deferred<undefined>();
    const waiter = op('waiter')(async (ctx) => {
      const seen: (string | undefined)[] = [];
      await gate.promise;
      seen.push(storage.getStore());
      await Promise.resolve();
      seen.push(storage.getStore());
      const fired = deferred<undefined>();
      afterTask(() => {
        seen.push(storage.getStore());
        fired.resolve(undefined);
      });
      await fired.promise;
      await ctx.sleep(1);
      seen.push(storage.getStore());
      return seen;
    });
    const resolver = op('resolver')(async () => {
      gate.resolve(undefined);
      await Promise.resolve();
      return storage.getStore();
    });
    const inside = storage.run(CALLER, async () => run(waiter));
    const outside = run(waiter);
    const resolved = await storage.run('resolver', async () => run(resolver));
    expect(resolved).toStrictEqual({ kind: 'ok', value: 'resolver' });
    expect(await inside).toStrictEqual({ kind: 'ok', value: [CALLER, CALLER, CALLER, CALLER] });
    expect(await outside).toStrictEqual({
      kind: 'ok',
      value: [undefined, undefined, undefined, undefined],
    });
  });
});
