/* rslint-disable @typescript-eslint/no-unused-vars -- factories under test ignore their key argument on purpose */
import { op, race, run, NamedError } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_MEMO_CAPACITY, DEFAULT_SHARE_IN_FLIGHT, memo } from '../src/index.ts';
import type { MemoKey } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';
import {
  always,
  blow,
  call,
  deferred,
  failWith,
  flush,
  loader,
  succeed,
  throwNow,
  untilAborted,
} from './support/ops.ts';

const SPEC_TIMEOUT_MS = 20_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const SECRET_CACHE_MS = 5 * MINUTE;
const DISCOVERY_CACHE_MS = 10 * MINUTE;
const WAIT_FLOOR_MS = 5;

interface Failure {
  // oxlint-disable-next-line @better-effect/no-effect-data-shape -- a plain value that carries a tag is the case under test
  readonly _tag: 'Failure';
  readonly n: number;
}
function failure(n: number): Failure {
  // oxlint-disable-next-line @better-effect/no-effect-data-shape -- a plain value that carries a tag is the case under test
  return { _tag: 'Failure', n };
}
class SecretUnavailable extends NamedError('SecretUnavailable') {}
class DiscoveryFailed extends NamedError('DiscoveryFailed') {}

function id<K extends string | number>(key: K): K {
  return key;
}

describe('cache/memo', () => {
  it('[B-Cache-coreconc01-01] hit and miss per key', async () => {
    const l = loader<string | number, string, never>((k) => succeed(`v-${String(k)}`));
    const m = memo(l.factory, { key: id });
    const results: unknown[] = [];
    for (const k of ['a', 'a', 'b', 1, 1]) results.push(await call(m(k)));
    expect(l.loads).toEqual(['a', 'b', 1]);
    expect(results).toEqual([
      { kind: 'ok', value: 'v-a' },
      { kind: 'ok', value: 'v-a' },
      { kind: 'ok', value: 'v-b' },
      { kind: 'ok', value: 'v-1' },
      { kind: 'ok', value: 'v-1' },
    ]);
    await call(m('1'));
    expect(l.loads).toEqual(['a', 'b', 1, '1']);
  });

  it('[B-Cache-coreconc01-22] identity is the derived key', async () => {
    interface Args {
      readonly id: number;
      readonly name: string;
    }
    const l = loader<Args, { readonly label: string }, never>((args) =>
      succeed({ label: `${String(args.id)}:${args.name}` }),
    );
    const m = memo(l.factory, {
      key: ({ id: ident, name }: Args) => `${String(ident)}:${name}`,
    });
    const first = await call(m({ id: 1, name: 'x' }));
    const second = await call(m({ id: 1, name: 'x' }));
    expect(l.loads).toHaveLength(1);
    expect(first.kind === 'ok' && first.value).toBe(second.kind === 'ok' && second.value);
    await call(m({ id: 1, name: 'y' }));
    expect(l.loads).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-02] concurrent callers share one in-flight load', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(5, 100)));
    const m = memo(l.factory, { key: id });
    const calls = [1, 2, 3].map(() => call(m('k'), { clock }));
    await flush();
    await clock.advance(100);
    const results = await Promise.all(calls);
    expect(l.loads).toHaveLength(1);
    expect(results).toEqual([
      { kind: 'ok', value: 5 },
      { kind: 'ok', value: 5 },
      { kind: 'ok', value: 5 },
    ]);

    const F = failure(1);
    const failing = loader<string, number, Failure>(always(failWith(F, 100)));
    const mf = memo(failing.factory, { key: id });
    const failed = [1, 2, 3].map(() => call(mf('k'), { clock }));
    await flush();
    await clock.advance(100);
    for (const outcome of await Promise.all(failed)) {
      expect(outcome.kind === 'failure' && outcome.error).toBe(F);
    }
    expect(failing.loads).toHaveLength(1);
  });

  it('[pr55] ten concurrent secret lookups make one request', async () => {
    const gate = deferred<string>();
    let fetches = 0;
    const fetchSecret = (_arn: string): Op<string> =>
      op('fetchSecret')(async () => {
        fetches += 1;
        return gate.promise;
      });
    const getSecret = memo((arn: string) => fetchSecret(arn), {
      key: (arn: string) => arn,
    });
    const calls = Array.from({ length: 10 }, () => call(getSecret('arn:one')));
    await flush();
    gate.resolve('s3cret');
    const results = await Promise.all(calls);
    expect(fetches).toBe(1);
    expect(results.every((r) => r.kind === 'ok' && r.value === 's3cret')).toBe(true);
  });

  it(
    '[B-Request-coreother04-09] very many waiters do not slow down per waiter',
    async () => {
      const timed = async (
        waiters: number,
      ): Promise<{ ms: number; loads: number; ok: boolean }> => {
        const l = loader<string, number, never>(always(succeed(1)));
        const slow = (key: string): Op<number> =>
          op('slow')(async (ctx) => {
            await Promise.resolve();
            return call(l.factory(key), { signal: ctx.signal }).then((o) =>
              o.kind === 'ok' ? o.value : 0,
            );
          });
        const m = memo(slow, { key: id, capacity: 1 });
        const started = performance.now();
        const calls = Array.from({ length: waiters }, () => call(m('k')));
        const results = await Promise.all(calls);
        return {
          ms: performance.now() - started,
          loads: l.loads.length,
          ok: results.every((r) => r.kind === 'ok'),
        };
      };
      await timed(200);
      const smalls = [await timed(2000), await timed(2000), await timed(2000)];
      const larges = [await timed(20000), await timed(20000), await timed(20000)];
      const small = Math.max(...smalls.map((r) => r.ms));
      const large = Math.min(...larges.map((r) => r.ms));
      for (const r of larges) {
        expect(r.loads).toBe(1);
        expect(r.ok).toBe(true);
      }
      expect(large).toBeLessThanOrEqual(30 * Math.max(small, WAIT_FLOOR_MS));
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Cache-coreconc01-03] default ttl keeps successes and typed failures alike (supersedes success-only default)', async () => {
    const F1 = failure(1);
    const clock = fakeClock();
    const l = loader<string, number, Failure>((_k, n) => (n === 1 ? failWith(F1) : succeed(7)));
    const m = memo(l.factory, { key: id });
    const outcomes = [];
    outcomes.push(await call(m('k'), { clock }));
    outcomes.push(await call(m('k'), { clock }));
    await clock.advance(1000 * HOUR);
    outcomes.push(await call(m('k'), { clock }));
    for (const outcome of outcomes) expect(outcome.kind === 'failure' && outcome.error).toBe(F1);
    expect(l.loads).toHaveLength(1);

    const good = loader<string, number, never>(always(succeed(5)));
    const mg = memo(good.factory, { key: id });
    const values = [];
    values.push(await call(mg('k'), { clock }));
    values.push(await call(mg('k'), { clock }));
    await clock.advance(1000 * HOUR);
    values.push(await call(mg('k'), { clock }));
    expect(values.map((v) => v.kind === 'ok' && v.value)).toEqual([5, 5, 5]);
    expect(good.loads).toHaveLength(1);
  });

  it('[new] a fixed numeric ttl stores failures and successes for that long', async () => {
    const F1 = failure(1);
    const clock = fakeClock();
    const l = loader<string, number, Failure>((_k, n) => (n === 1 ? failWith(F1) : succeed(7)));
    const m = memo(l.factory, { key: id, ttl: 1000 });
    const at0 = await call(m('k'), { clock });
    await clock.advance(999);
    const at999 = await call(m('k'), { clock });
    expect(l.loads).toHaveLength(1);
    expect(at0.kind === 'failure' && at0.error).toBe(F1);
    expect(at999.kind === 'failure' && at999.error).toBe(F1);
    await clock.advance(2);
    const at1001 = await call(m('k'), { clock });
    expect(at1001).toEqual({ kind: 'ok', value: 7 });
    expect(l.loads).toHaveLength(2);
    await clock.advance(499);
    expect(await call(m('k'), { clock })).toEqual({ kind: 'ok', value: 7 });
    expect(l.loads).toHaveLength(2);
  });

  it("[new] success-only caching is the caller's choice", async () => {
    const F1 = failure(1);
    const clock = fakeClock();
    const l = loader<string, number, Failure>((_k, n) => (n === 1 ? failWith(F1) : succeed(7)));
    const m = memo(l.factory, {
      key: id,
      ttl: (r: Result<number, Failure>) => (r.kind === 'ok' ? 60000 : 0),
    });
    const first = await call(m('k'), { clock });
    const second = await call(m('k'), { clock });
    const third = await call(m('k'), { clock });
    expect(first.kind === 'failure' && first.error).toBe(F1);
    expect(second).toEqual({ kind: 'ok', value: 7 });
    expect(third).toEqual({ kind: 'ok', value: 7 });
    expect(l.loads).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-04] result dependent ttl replays failures and expires successes', async () => {
    const ttl = (r: Result<number, Failure>): number => (r.kind === 'ok' ? HOUR : SECOND);
    const clock = fakeClock();
    const bad = loader<string, number, Failure>(always(failWith(failure(1))));
    const mb = memo(bad.factory, { key: id, ttl });
    await call(mb('k'), { clock });
    await clock.advance(500);
    await call(mb('k'), { clock });
    expect(bad.loads).toHaveLength(1);
    await clock.advance(600);
    await call(mb('k'), { clock });
    expect(bad.loads).toHaveLength(2);

    const good = loader<string, number, Failure>(always(succeed(1)));
    const mg = memo(good.factory, { key: id, ttl });
    await call(mg('k'), { clock });
    await clock.advance(30 * MINUTE);
    await call(mg('k'), { clock });
    await clock.advance(29 * MINUTE);
    await call(mg('k'), { clock });
    expect(good.loads).toHaveLength(1);
    await clock.advance(2 * MINUTE);
    await call(mg('k'), { clock });
    expect(good.loads).toHaveLength(2);

    const forever = loader<string, number, never>(always(succeed(1)));
    const mi = memo(forever.factory, {
      key: id,
      ttl: Number.POSITIVE_INFINITY,
    });
    await call(mi('k'), { clock });
    await clock.advance(10000 * HOUR);
    await call(mi('k'), { clock });
    expect(forever.loads).toHaveLength(1);
  });

  it('[B-Cache-coreconc01-05] ttl is called once per completed load with the result and key', async () => {
    const calls: {
      readonly result: Result<string, Failure>;
      readonly key: string | number;
    }[] = [];
    const ttl = (result: Result<string, Failure>, key: string | number): number => {
      calls.push({ result, key });
      if (result.kind !== 'ok') return SECOND;
      return key === 'short' ? MINUTE : HOUR;
    };
    const clock = fakeClock();
    const l = loader<string, string, Failure>((k) =>
      k === 'bad' ? failWith(failure(1)) : succeed(`v-${k}`),
    );
    const m = memo(l.factory, { key: id, ttl });
    for (const k of ['short', 'long', 'bad']) await call(m(k), { clock });
    for (const k of ['short', 'long', 'bad']) await call(m(k), { clock });
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => [c.result.kind === 'ok', c.key])).toEqual([
      [true, 'short'],
      [true, 'long'],
      [false, 'bad'],
    ]);
    expect(l.loads).toHaveLength(3);

    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const hanging = loader<string, string, Failure>(always(succeed('never', HOUR)));
    const mh = memo(hanging.factory, { key: id, ttl });
    const aborted = call(mh('stuck'), { clock, signal: controller.signal });
    await flush();
    controller.abort('stop');
    expect((await aborted).kind).toBe('aborted');
    expect(calls).toHaveLength(3);

    await clock.advance(SECOND + 1);
    await call(m('short'), { clock });
    await call(m('long'), { clock });
    expect(l.loads).toEqual(['short', 'long', 'bad']);
    await call(m('bad'), { clock });
    expect(l.loads).toEqual(['short', 'long', 'bad', 'bad']);
    await clock.advance(MINUTE);
    await call(m('long'), { clock });
    expect(l.loads).toHaveLength(4);
    await call(m('short'), { clock });
    expect(l.loads).toEqual(['short', 'long', 'bad', 'bad', 'short']);
    await clock.advance(HOUR);
    await call(m('long'), { clock });
    expect(l.loads.at(-1)).toBe('long');
  });

  it('[B-Cache-coreconc01-06] a zero ttl delivers to waiters but stores nothing', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(3, 10)));
    const m = memo(l.factory, { key: id, ttl: () => 0 });
    const waiters = [call(m('k'), { clock }), call(m('k'), { clock })];
    await flush();
    await clock.advance(10);
    expect((await Promise.all(waiters)).map((o) => o.kind === 'ok' && o.value)).toEqual([3, 3]);
    const later = call(m('k'), { clock });
    await flush();
    await clock.advance(10);
    await later;
    expect(l.loads).toHaveLength(2);

    const capped = loader<string, number, never>(always(succeed(1)));
    const mc = memo(capped.factory, {
      key: id,
      capacity: 2,
      ttl: (_r: Result<number, never>, key: string | number) =>
        key === 'x' ? 0 : Number.POSITIVE_INFINITY,
    });
    for (const k of ['a', 'x', 'b']) await call(mc(k), { clock });
    for (const k of ['a', 'b']) await call(mc(k), { clock });
    expect(capped.loads).toEqual(['a', 'x', 'b']);
  });

  it('[pr55] secret cache stores only a non-empty success', async () => {
    const clock = fakeClock();
    const l = loader<string, string, SecretUnavailable>((_arn, n) => {
      if (n <= 2) return succeed('s3cret');
      if (n === 3) return succeed('');
      if (n === 4) return succeed('');
      return failWith(new SecretUnavailable());
    });
    const m = memo((arn: string) => l.factory(arn), {
      key: (arn: string) => arn,
      capacity: 1,
      ttl: (r: Result<string, SecretUnavailable>) =>
        r.kind === 'ok' && r.value !== '' ? SECRET_CACHE_MS : 0,
    });
    await call(m('arn'), { clock });
    await clock.advance(SECRET_CACHE_MS - 1);
    await call(m('arn'), { clock });
    expect(l.loads).toHaveLength(1);
    await clock.advance(2);
    await call(m('arn'), { clock });
    expect(l.loads).toHaveLength(2);
    await clock.advance(SECRET_CACHE_MS + 1);
    await call(m('arn'), { clock });
    await call(m('arn'), { clock });
    expect(l.loads).toHaveLength(4);
    const failed = await call(m('arn'), { clock });
    await call(m('arn'), { clock });
    expect(failed.kind).toBe('failure');
    expect(l.loads).toHaveLength(6);
  });

  it('[pr55] discovery cache with a zero argument factory', async () => {
    const clock = fakeClock();
    const l = loader<undefined, readonly string[], DiscoveryFailed>((_k, n) =>
      n === 2 ? failWith(new DiscoveryFailed()) : succeed(['item']),
    );
    const keys: MemoKey[] = [];
    const m = memo(() => l.factory(undefined), {
      capacity: 1,
      ttl: (result: Result<readonly string[], DiscoveryFailed>, key: MemoKey) => {
        keys.push(key);
        return result.kind === 'ok' ? DISCOVERY_CACHE_MS : 0;
      },
    });
    await call(m(), { clock });
    await call(m(), { clock });
    expect(l.loads).toHaveLength(1);
    await clock.advance(DISCOVERY_CACHE_MS + 1);
    const failed = await call(m(), { clock });
    expect(failed.kind).toBe('failure');
    const next = await call(m(), { clock });
    expect(next).toEqual({ kind: 'ok', value: ['item'] });
    expect(l.loads).toHaveLength(3);
    expect(keys.every((key) => key === undefined)).toBe(true);
  });

  it('[B-WorkloadIdentity-ai04-01] ttl derived from the value with a safety margin', async () => {
    interface Token {
      readonly expiresInMs: number;
    }
    const clock = fakeClock();
    const l = loader<string, Token, never>(() => succeed({ expiresInMs: HOUR }));
    const m = memo(l.factory, {
      key: id,
      ttl: (r: Result<Token, never>) => (r.kind === 'ok' ? r.value.expiresInMs - MINUTE : 0),
    });
    const first = await call(m('k'), { clock });
    await clock.advance(3539 * SECOND);
    const second = await call(m('k'), { clock });
    expect(first.kind === 'ok' && first.value).toBe(second.kind === 'ok' && second.value);
    await clock.advance(2 * SECOND);
    const third = await call(m('k'), { clock });
    expect(l.loads).toHaveLength(2);
    expect(third.kind === 'ok' && third.value).not.toBe(first.kind === 'ok' && first.value);
  });

  it('[B-Cache-coreconc01-12] ttl counts from completion', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>(always(succeed('slow', 2 * MINUTE)));
    const m = memo(l.factory, { key: id, ttl: MINUTE });
    const first = call(m('k'), { clock });
    await flush();
    await clock.advance(MINUTE);
    const joiner = call(m('k'), { clock });
    await flush();
    await clock.advance(MINUTE);
    expect(await first).toEqual({ kind: 'ok', value: 'slow' });
    expect(await joiner).toEqual({ kind: 'ok', value: 'slow' });
    await clock.advance(30 * SECOND);
    await call(m('k'), { clock });
    expect(l.loads).toHaveLength(1);
    await clock.advance(31 * SECOND);
    const reload = call(m('k'), { clock });
    await flush();
    expect(l.loads).toHaveLength(2);
    await clock.advance(2 * MINUTE);
    await reload;
  });

  it('[B-Cache-coreconc01-09] an aborted load is never stored', async () => {
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    let loads = 0;
    const m = memo(
      (_k: string) =>
        op('m')<string>(async (ctx) => {
          loads += 1;
          if (loads === 1) {
            controller.abort('stop');
            return untilAborted(ctx.signal);
          }
          return 'second';
        }),
      { key: id },
    );
    const first = await call(m('k'), { signal: controller.signal });
    expect(first.kind).toBe('aborted');
    const second = await call(m('k'));
    expect(second).toEqual({ kind: 'ok', value: 'second' });
    expect(loads).toBe(2);

    const clock = fakeClock();
    let raced = 0;
    const fast = op('fast')(async (ctx) => {
      // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
      await ctx.sleep(10);
      return 'fast';
    });
    const slow = op('slow')(async (ctx) => {
      // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
      await ctx.sleep(HOUR);
      return 'slow';
    });
    const mr = memo(
      (_k: string) =>
        op('mr')(async (ctx) => {
          raced += 1;
          // oxlint-disable-next-line @better-effect/race-semantics -- the test races two ops on purpose
          const winner = await call(race([fast, slow]), {
            clock,
            signal: ctx.signal,
          });
          return winner.kind === 'ok' ? winner.value : throwNow(new Error('race failed'));
        }),
      { key: id },
    );
    const pending = call(mr('k'), { clock });
    await flush();
    await clock.advance(10);
    expect(await pending).toEqual({ kind: 'ok', value: 'fast' });
    expect(await call(mr('k'), { clock })).toEqual({
      kind: 'ok',
      value: 'fast',
    });
    expect(raced).toBe(1);
  });

  it('[B-Cache-coreconc01-25] a defect reaches every waiter and is not stored', async () => {
    const clock = fakeClock();
    const kaboom = new Error('kaboom');
    const l = loader<string, number, never>(always(blow(kaboom, 10)));
    const m = memo(l.factory, { key: id });
    const waiters = [1, 2, 3].map(() => call(m('k'), { clock }));
    await flush();
    await clock.advance(10);
    for (const outcome of await Promise.all(waiters)) {
      expect(outcome.kind === 'defect' && outcome.defect).toBe(kaboom);
    }
    const again = call(m('k'), { clock });
    await flush();
    await clock.advance(10);
    await again;
    expect(l.loads).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-11] one waiter aborting versus all waiters aborting', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>(always(succeed('value', 100)));
    const m = memo(l.factory, { key: id });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controllers = [new AbortController(), new AbortController(), new AbortController()];
    const waiters = controllers.map((c) => call(m('k'), { clock, signal: c.signal }));
    await flush();
    controllers[0]?.abort('r1');
    expect(await waiters[0]).toEqual({ kind: 'aborted', reason: 'r1' });
    await clock.advance(100);
    expect(await waiters[1]).toEqual({ kind: 'ok', value: 'value' });
    expect(await waiters[2]).toEqual({ kind: 'ok', value: 'value' });
    expect(l.loads).toHaveLength(1);

    const cleanup = deferred<undefined>();
    const loadSignals: AbortSignal[] = [];
    let started = 0;
    const slowCleanup = (_k: string): Op<string> =>
      op('slowCleanup')(async (ctx) => {
        started += 1;
        loadSignals.push(ctx.signal);
        try {
          // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
          await ctx.sleep(100);
          return `load-${String(started)}`;
        } finally {
          if (ctx.signal.aborted) await cleanup.promise;
        }
      });
    const second = memo(slowCleanup, { key: id });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const all = [new AbortController(), new AbortController(), new AbortController()];
    const calls = all.map((c) => call(second('k'), { clock, signal: c.signal }));
    await flush();
    for (const c of all) c.abort('gone');
    await flush();
    expect(loadSignals[0]?.aborted).toBe(true);
    const fresh = call(second('k'), { clock });
    await flush();
    expect(started).toBe(2);
    await clock.advance(100);
    expect(await fresh).toEqual({ kind: 'ok', value: 'load-2' });
    cleanup.resolve(undefined);
    for (const outcome of await Promise.all(calls)) expect(outcome.kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-05] aborting the only caller never leaves a stuck entry', async () => {
    const clock = fakeClock();
    const l1 = loader<string, string, never>((_k, n) =>
      succeed(`v-${String(n)}`, n === 1 ? 100 : 0),
    );
    const before = memo(l1.factory, { key: id });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const early = new AbortController();
    early.abort('early');
    expect((await call(before('k'), { clock, signal: early.signal })).kind).toBe('aborted');
    const afterEarly = call(before('k'), { clock });
    await flush();
    await clock.advance(100);
    expect((await afterEarly).kind).toBe('ok');

    const l2 = loader<string, string, never>((_k, n) =>
      succeed(`v-${String(n)}`, n === 1 ? 100 : 0),
    );
    const during = memo(l2.factory, { key: id });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const mid = new AbortController();
    const interrupted = call(during('k'), { clock, signal: mid.signal });
    await flush();
    mid.abort('mid');
    expect((await interrupted).kind).toBe('aborted');
    expect((await call(during('k'), { clock })).kind).toBe('ok');

    const l3 = loader<string, string, never>(always(succeed('done', 100)));
    const after = memo(l3.factory, { key: id });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const late = new AbortController();
    const finished = call(after('k'), { clock, signal: late.signal });
    await flush();
    await clock.advance(100);
    await finished;
    late.abort('late');
    expect(await call(after('k'), { clock })).toEqual({
      kind: 'ok',
      value: 'done',
    });
  });

  it('[B-Effect-coreconc01-91] memoising a single op as a zero argument factory', async () => {
    const clock = fakeClock();
    let runs = 0;
    const sub = op('sub')(async (ctx) => {
      runs += 1;
      // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
      await ctx.sleep(10);
      return 1;
    });
    const m = memo(() => sub);
    const calls = [1, 2, 3].map(() => call(m(), { clock }));
    await flush();
    await clock.advance(10);
    const results = await Promise.all(calls);
    expect(runs).toBe(1);
    expect(results.every((r) => r.kind === 'ok' && r.value === 1)).toBe(true);

    let innerRuns = 0;
    let joined: Promise<unknown> = Promise.resolve();
    const joining = memo((): Op<number> =>
      op('joining')(() => {
        innerRuns += 1;
        // eslint-disable-next-line @better-effect/forward-signal, @better-effect/no-orphan-promise -- the started call is awaited later through the outer variable; the test op sleeps on purpose and is never cancelled mid-sleep
        joined = call(joiningCall());
        return Promise.resolve(42);
      }),
    );
    const joiningCall = (): Op<number> => joining();
    const outer = await call(joining());
    expect(outer).toEqual({ kind: 'ok', value: 42 });
    expect(await joined).toEqual({ kind: 'ok', value: 42 });
    expect(innerRuns).toBe(1);

    let failedRuns = 0;
    const failingSub = op<{ errors: Failure }>('failingSub')((ctx) => {
      failedRuns += 1;
      return ctx.fail(failure(1));
    });
    const mf = memo(() => failingSub, { ttl: 1000 });
    await call(mf(), { clock });
    await call(mf(), { clock });
    expect(failedRuns).toBe(1);
  });

  it('[B-Cache-coreconc01-21] least recently used eviction on capacity', async () => {
    const keysOf = (keys: readonly string[]) => keys;
    const evicting = loader<string, string, never>((k) => succeed(k));
    const m = memo(evicting.factory, { key: id, capacity: 3 });
    for (const k of keysOf(['a', 'b', 'c', 'd'])) await call(m(k));
    for (const k of ['b', 'c', 'd']) await call(m(k));
    expect(evicting.loads).toEqual(['a', 'b', 'c', 'd']);
    await call(m('a'));
    expect(evicting.loads).toHaveLength(5);

    const touched = loader<string, string, never>((k) => succeed(k));
    const mt = memo(touched.factory, { key: id, capacity: 3 });
    for (const k of ['a', 'b', 'c']) await call(mt(k));
    await call(mt('a'));
    await call(mt('d'));
    for (const k of ['a', 'c', 'd']) await call(mt(k));
    expect(touched.loads).toEqual(['a', 'b', 'c', 'd']);
    await call(mt('b'));
    expect(touched.loads).toHaveLength(5);

    const single = loader<string, string, never>((k) => succeed(k));
    const ms = memo(single.factory, { key: id, capacity: 1 });
    await call(ms('a'));
    await call(ms('b'));
    await call(ms('b'));
    expect(single.loads).toEqual(['a', 'b']);
    await call(ms('a'));
    expect(single.loads).toEqual(['a', 'b', 'a']);

    const wide = loader<number, number, never>((k) => succeed(k));
    const mw = memo(wide.factory, { key: id, capacity: 10000 });
    for (let k = 0; k < 100; k += 1) await call(mw(k));
    for (let k = 0; k < 100; k += 1) await call(mw(k));
    expect(wide.loads).toHaveLength(100);
    expect(DEFAULT_MEMO_CAPACITY).toBe(1000);
  });

  it('[B-Request-coreother04-13] eviction racing an abort', async () => {
    const gates = [deferred<undefined>(), deferred<undefined>()];
    const loads: number[] = [];
    let keyOneLoads = 0;
    const m = memo(
      (key: number): Op<string> =>
        op('m')(async (ctx) => {
          loads.push(key);
          if (key === 1) {
            const gate = gates[keyOneLoads];
            keyOneLoads += 1;
            // oxlint-disable-next-line @better-effect/no-promise-all-in-op -- the gate op waits on a raw race on purpose
            await Promise.race([gate?.promise, untilAborted(ctx.signal)]);
          }
          return `value-${String(key)}`;
        }),
      { key: id, capacity: 1 },
    );
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const a = call(m(1), { signal: controller.signal });
    await flush();
    await call(m(2));
    const b = call(m(1));
    await flush();
    controller.abort('a-gone');
    expect((await a).kind).toBe('aborted');
    const c = call(m(1));
    await flush();
    gates[1]?.resolve(undefined);
    expect(await b).toEqual({ kind: 'ok', value: 'value-1' });
    expect(await c).toEqual({ kind: 'ok', value: 'value-1' });
    expect(loads.filter((k) => k === 2)).toHaveLength(1);
    expect(loads.filter((k) => k === 1)).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-23] the loader sees the deps of the starting caller', async () => {
    const clock = fakeClock();
    let loads = 0;
    const m = memo(
      (_k: string) =>
        op<{ deps: { config: { value: number } } }>('m')(async (ctx) => {
          loads += 1;
          // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
          await ctx.sleep(10);
          return ctx.deps.config.value;
        }),
      { key: id },
    );
    const first = run(m('k'), { config: { value: 42 } }, { clock });
    const second = run(m('k'), { config: { value: 7 } }, { clock });
    await flush();
    await clock.advance(10);
    expect(await first).toEqual({ kind: 'ok', value: 42 });
    expect(await second).toEqual({ kind: 'ok', value: 42 });
    expect(loads).toBe(1);
  });

  it('[B-Request-coreother04-11] nested memoisation', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>(always(succeed('inner', 10)));
    const inner = memo(l.factory, { key: id });
    const outer = memo((k: string) => inner(k), { key: id });
    const both = [call(inner('a'), { clock }), call(outer('a'), { clock })];
    await flush();
    await clock.advance(10);
    await Promise.all(both);
    expect(l.loads).toHaveLength(1);
    expect(await call(outer('a'), { clock })).toEqual({
      kind: 'ok',
      value: 'inner',
    });
    expect(l.loads).toHaveLength(1);
  });

  it('[s2-only] invalid options', async () => {
    const l = loader<string, number, never>(always(succeed(1)));
    expect(() => memo(l.factory, { key: id, capacity: 0 })).toThrow(RangeError);
    expect(() => memo(l.factory, { key: id, capacity: -1 })).toThrow(RangeError);
    expect(() => memo(l.factory, { key: id, capacity: 2.5 })).toThrow(RangeError);
    typeOnly(() => {
      // @ts-expect-error -- a factory with two arguments needs `key`
      memo((prefix: string, suffix: string) => l.factory(`${prefix}${suffix}`));
      // @ts-expect-error -- a factory with an object argument needs `key`
      memo((input: { readonly id: string }) => l.factory(input.id), { ttl: 1 });
    });

    for (const bad of [Number.NaN, -5]) {
      const counting = loader<string, number, never>(always(succeed(1)));
      const m = memo(counting.factory, { key: id, ttl: () => bad });
      expect(await call(m('k'))).toEqual({ kind: 'ok', value: 1 });
      expect(await call(m('k'))).toEqual({ kind: 'ok', value: 1 });
      expect(counting.loads).toHaveLength(2);
    }

    const boom = new Error('ttl boom');
    const throwing = loader<string, number, never>(always(succeed(1)));
    const mt = memo(throwing.factory, { key: id, ttl: () => throwNow(boom) });
    const outcome = await call(mt('k'));
    expect(outcome.kind === 'defect' && outcome.defect).toBe(boom);
    await call(mt('k'));
    expect(throwing.loads).toHaveLength(2);
  });

  it('[s2-only] sharing can be turned off', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>((_k, n) => succeed(n, n === 1 ? 20 : 10));
    const m = memo(l.factory, { key: id, shareInFlight: false });
    const first = call(m('k'), { clock });
    const second = call(m('k'), { clock });
    await flush();
    expect(l.loads).toHaveLength(2);
    await clock.advance(10);
    expect(await second).toEqual({ kind: 'ok', value: 2 });
    await clock.advance(10);
    expect(await first).toEqual({ kind: 'ok', value: 1 });
    expect(await call(m('k'), { clock })).toEqual({ kind: 'ok', value: 1 });
    expect(l.loads).toHaveLength(2);
    expect(DEFAULT_SHARE_IN_FLIGHT).toBe(true);
  });

  it('[B-Effect-coreconc01-92] memo never serves a half-finished result', async () => {
    const clock = fakeClock();
    const state = { field: 'none' };
    const m = memo(
      (_k: string) =>
        op('m')(async (ctx) => {
          state.field = 'half';
          // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
          await ctx.sleep(100);
          state.field = 'done';
          return state.field;
        }),
      { key: id },
    );
    const starter = call(m('k'), { clock });
    await flush();
    let joinerSettled = false;
    const joiner = call(m('k'), { clock }).then((o) => {
      joinerSettled = true;
      return o;
    });
    await clock.advance(50);
    expect(joinerSettled).toBe(false);
    await clock.advance(50);
    expect(await joiner).toEqual({ kind: 'ok', value: 'done' });
    expect(await starter).toEqual({ kind: 'ok', value: 'done' });

    const l = loader<string, string, never>((_k, n) => succeed(`load-${String(n)}`, 100));
    const mc = memo(l.factory, { key: id });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const aborted = call(mc('k'), { clock, signal: controller.signal });
    await flush();
    await clock.advance(50);
    controller.abort('stop');
    expect((await aborted).kind).toBe('aborted');
    const next = call(mc('k'), { clock });
    await flush();
    await clock.advance(100);
    expect(await next).toEqual({ kind: 'ok', value: 'load-2' });
  });

  it('[new] memo and batch are separate features', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>((k) => succeed(k, 10));
    const m = memo(l.factory, { key: id });
    const together = [call(m('a'), { clock }), call(m('b'), { clock })];
    await flush();
    await clock.advance(10);
    await Promise.all(together);
    expect(l.loads).toEqual(['a', 'b']);
  });

  it('[new] a failure stored under the default ttl is a Result replay, not a rerun of cleanup', async () => {
    const F1 = failure(1);
    let cleanups = 0;
    let loads = 0;
    const m = memo(
      (_k: string) =>
        op<{ errors: Failure }>('m')(async (ctx) => {
          loads += 1;
          try {
            return ctx.fail(F1);
          } finally {
            await Promise.resolve();
            cleanups += 1;
          }
        }),
      { key: id },
    );
    const first = await call(m('k'));
    const second = await call(m('k'));
    expect(first.kind === 'failure' && first.error).toBe(F1);
    expect(second.kind === 'failure' && second.error).toBe(F1);
    expect(cleanups).toBe(1);
    expect(loads).toBe(1);
  });
});
