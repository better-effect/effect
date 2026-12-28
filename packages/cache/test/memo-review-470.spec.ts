import { DEFAULT_CLOCK, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { expect, it } from '@rstest/core';
import { addAbortListener } from 'node:events';
import { memo } from '../src/index.ts';
import { call, deferred, flush } from './support/ops.ts';
import { start } from './support/scoped-call.ts';
import { recordingStore, schemaOf, storeKey } from './support/stores.ts';

function gated() {
  const gate = deferred<undefined>();
  const signals: AbortSignal[] = [];
  const loads: string[] = [];
  const factory = (arg: string): Op<string> =>
    op('load')(async (ctx) => {
      signals.push(ctx.signal);
      loads.push(arg);
      if (arg === 'old') await gate.promise;
      return arg;
    });
  return { gate, signals, loads, factory };
}

for (const mode of ['call', 'refresh'] as const) {
  for (const timing of ['before launch', 'immediate', 'settled', 'survivor'] as const) {
    for (const withSignal of [false, true]) {
      it('retry ' + mode + ' ' + timing + ' signal=' + String(withSignal), async () => {
        const g = gated();
        const m = memo(g.factory, { key: () => 'k' });
        const first = start(mode === 'call' ? m('old') : m.refresh('old'));
        if (timing !== 'before launch') await flush();
        const survivor = timing === 'survivor' ? call(m('stay')) : undefined;
        first.abort('gone');
        if (timing === 'settled') await first.done;
        const next = withSignal ? start(m('new')).done : call(m('new'));
        await flush();
        g.gate.resolve(undefined);
        expect(await first.done).toEqual({ kind: 'aborted', reason: 'gone' });
        const want = { kind: 'ok', value: survivor ? 'old' : 'new' };
        expect([await next, m.peek('k')]).toEqual([want, want]);
        if (survivor) expect(await survivor).toEqual(want);
      });
    }
  }
  for (const order of ['forward', 'reverse'] as const) {
    for (const timing of ['together', 'spaced', 'retry', 'invalidateAll', 'capacity'] as const) {
      it('reason ' + mode + ' ' + order + ' ' + timing, async () => {
        const g = gated();
        const m = memo(g.factory, { capacity: 1 });
        const one = start(mode === 'call' ? m('old') : m.refresh('old'));
        const two = start(m('old'));
        await flush();
        const first = order === 'forward' ? one : two;
        const last = order === 'forward' ? two : one;
        first.abort('earlier');
        if (timing === 'spaced') await flush();
        last.abort('last');
        const next = timing === 'retry' ? call(m('old')) : undefined;
        if (timing === 'invalidateAll') m.invalidateAll();
        if (timing === 'capacity') {
          m.set('b', 'B');
          m.set('c', 'C');
        }
        await flush();
        const reason: unknown = g.signals[0]?.reason;
        g.gate.resolve(undefined);
        await next;
        expect([await first.done, await last.done, reason]).toEqual([
          { kind: 'aborted', reason: 'earlier' },
          { kind: 'aborted', reason: 'last' },
          'last',
        ]);
      });
    }
  }
}

for (const timing of ['clock', 'before', 'after', 'survivor'] as const) {
  for (const inFlight of ['share', 'separate'] as const) {
    for (const withSignal of [false, true]) {
      it('expired slot ' + timing + ' ' + inFlight + ' signal=' + String(withSignal), async () => {
        const g = gated();
        let react: (() => void) | undefined;
        let time = 0;
        const clock = {
          sleep: DEFAULT_CLOCK.sleep,
          now: () => {
            const action = react;
            react = undefined;
            action?.();
            return time;
          },
        };
        const m = memo(g.factory, { key: () => 'k', ttl: 10, clock, inFlight });
        m.set('k', 'expired');
        time = 10;
        const first = start(m.refresh('old'));
        await flush();
        if (timing === 'before') first.abort('gone');
        if (timing === 'clock' || timing === 'survivor') react = () => first.abort('gone');
        const joined = timing === 'survivor' && inFlight === 'share';
        if (joined) {
          react = undefined;
          const staying = call(m('stay'));
          first.abort('gone');
          g.gate.resolve(undefined);
          expect(await staying).toEqual({ kind: 'ok', value: 'old' });
          expect(await first.done).toEqual({ kind: 'aborted', reason: 'gone' });
          return;
        }
        const next = withSignal ? start(m('new')).done : call(m('new'));
        if (timing === 'after') first.abort('gone');
        await flush();
        const aborted = g.signals[0]?.aborted;
        g.gate.resolve(undefined);
        const returned = await next;
        await flush();
        const share = timing === 'after' && inFlight === 'share';
        const want = { kind: 'ok', value: share ? 'old' : 'new' };
        expect([await first.done, aborted, g.loads, returned, m.peek('k')]).toEqual([
          { kind: 'aborted', reason: 'gone' },
          !share,
          share ? ['old'] : ['old', 'new'],
          want,
          want,
        ]);
      });
    }
  }
}

for (const mode of ['call', 'refresh'] as const) {
  for (const how of ['set', 'invalidate', 'invalidateAll', 'invalidateIf', 'other'] as const) {
    for (const timing of ['same tick', 'settled'] as const) {
      it('persistence ' + mode + ' ' + how + ' ' + timing, async () => {
        const recorded = recordingStore();
        const value = schemaOf((v) => (typeof v === 'string' ? v : undefined));
        const persist = { store: recorded.store, value, namespace: 'users' };
        const gate = deferred<undefined>();
        let onStop: () => void = () => undefined;
        const factory = (arg: string): Op<string> =>
          op('load')(async (ctx) => {
            addAbortListener(ctx.signal, onStop);
            await gate.promise;
            return arg;
          });
        const m = memo(factory, { capacity: 1, persist });
        if (mode === 'refresh') m.set('seed', 'seed');
        await flush();
        let seen: string | undefined;
        onStop = () => {
          const hit = m.peek('k');
          if (hit?.kind === 'ok') seen = hit.value;
          if (how === 'set') m.set('k', 'fresh');
          if (how === 'invalidate') m.invalidate('k');
          if (how === 'invalidateAll') m.invalidateAll();
          if (how === 'invalidateIf') m.invalidateIf((key) => key === 'k');
          if (how === 'other') m.set('other', 'other');
        };
        const busy = start(mode === 'call' ? m('busy') : m.refresh('busy'));
        await flush();
        busy.abort('gone');
        if (timing === 'settled') await busy.done;
        m.set('k', 'outer');
        gate.resolve(undefined);
        await flush();
        expect(await busy.done).toEqual({ kind: 'aborted', reason: 'gone' });
        const expected =
          seen === undefined || how === 'other' ? 'outer' : how === 'set' ? 'fresh' : undefined;
        const disk = recorded.map.get(storeKey('users', 'k'));
        const hit = m.peek('k');
        const memory = hit?.kind === 'ok' ? hit.value : undefined;
        const wantedMemory = how === 'other' && seen !== undefined ? undefined : expected;
        expect({ seen, memory, disk: disk?.kind === 'ok' ? disk.value : undefined }).toEqual({
          seen,
          memory: wantedMemory,
          disk: expected,
        });
      });
    }
  }
}
