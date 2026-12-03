/*
# Feature: wire/build (packages/wire, src/wire.ts)

`wire(factories, options?)` returns a handle `{ deps, [Symbol.asyncDispose]() }`. `deps` is an op (`Op<D, never>` when every factory returns a plain value or promise) that yields the plain deps object. Phase 3 rules (DL-32, DV-18, matches Effect Layer + ManagedRuntime; supersedes the eager sequential `await wire(map)` of old T-220/T-223, ledger pre-propagation):
- Lazy by default: `wire(...)` builds nothing; the first run of `deps` builds. There is no eager API (Q-P3-24): a server that wants to fail fast runs `deps` once at start.
- Each entry is built once and shared by every dependent and every later run of `deps`.
- Independent entries are built in parallel. Dependencies are discovered at run time: a factory that reads a key that is not built yet is parked until that key is built, then restarted from its beginning; code before its first read of an unbuilt key may therefore run twice (Q-RP-05, documented limit).
- Disposal closes each built entry once in reverse build order, skipping plain values, using the native `AsyncDisposableStack` and `SuppressedError` (D-s2-13). Disposing a handle that never built does nothing.
- A failed build is not cached; the next run of `deps` builds again (B-05). The factory signature is `(deps, { signal }) => value | Promise<value> | Op`; typed build failures are in wire/typed-failures.feature.md.
- Outcomes follow DL-27: a run never rejects. A throwing factory is a defect outcome of the run of `deps`.
Time-related scenarios use a virtual fake clock with `advance`.

@DL-32 @DV-18 @B-ManagedRuntime-coreconc02-01 @upstream:ManagedRuntime.test.ts:6 @Q-RP-02
Scenario: defining a handle builds nothing, the first run builds once, later runs reuse
  Given `app = wire({ name: () => 'test', probe: countingFactory })`
  When the handle is only defined
  Then the probe counter is 0
  When two ops run in turn with `run(use(app.deps), {})` reading `deps.name`
  Then the probe counter is 1, both outcomes are ok 'test', and the deps object is the identical object both times

@B-Layer-coreconc02-04 @upstream:Layer.test.ts:86 @DL-32
Scenario: defining a map builds nothing, each handle has its own instances
  Given a map whose factories increment a counter, and two handles `a = wire(map)` and `b = wire(map)`
  When neither has run, then `a.deps` runs, then `b.deps` runs
  Then the counter is 0, then 1 per factory, then 2 per factory, and `a`'s instances are not the instances of `b`

@B-wire-misc02-01 @DL-32 @phase3
Scenario: the same factory map per suite, re-stated lazily (was `await wire(map)`)
  Given one factory map and three handles made from it, with a factory that hands out ids 1, 2, 3 from a shared counter and a factory that seeds a 'migrated' flag before dependents see it
  When each handle's `deps` runs (also when two of them run at the same time)
  Then the ids are 1, 2 and 3 (one per handle), a list created by a factory is empty in each handle, every dependent sees 'migrated' set, and disposing each handle disposes only its own entries (two builds, two disposals)

@B-Layer-coreconc02-02 @DL-32 @DV-18 @upstream:Layer.test.ts:75
Scenario: independent factories build in parallel
  Given a virtual fake clock and factories `a` and `b` that each sleep 50 ms before returning, and `c` that reads both and returns at once
  When `deps` runs and the clock advances 50 ms
  Then `a` and `b` have both started at time 0, both finish at 50, and the run is ok after 50 ms total (not 100)
  And `c` started after both were built and `c` saw both values

@B-Layer-coreconc02-01 @B-Layer-coreconc02-03 @upstream:Layer.test.ts:15 @upstream:Layer.test.ts:35
Scenario: a shared dependency is built once and every dependent sees the same instance
  Given factories config, db `({ config }) => openDb(config.url)` and repo `({ db }) => makeRepo(db)` plus a second dependent `jobs` reading db
  When `deps` runs
  Then config, db, repo are built in that dependency order, db is built exactly once, `deps.repo.db === deps.db` and `deps.jobs.db === deps.db`
  And `{ ...map, ...map }` builds the same shape as `map`

@Q-RP-05 @new
Scenario: reading an unbuilt key parks the factory until that key is built
  Given factory `a` that logs 'a start' and then reads `deps.b`, and `b` that sleeps 50 ms then returns 'B' (virtual clock)
  When `deps` runs and the clock advances 50 ms
  Then `a` ran from its beginning twice (log: 'a start', 'a start': once before and once after `b` was built), it returned using 'B', and `b` was built exactly once
  And a factory that reads no other key started exactly once

@new @Q-RP-05
Scenario: a dependency cycle is a defect
  Given factory `a` that reads `deps.b` and factory `b` that reads `deps.a`
  When `deps` runs
  Then the outcome is a defect whose message names `a` and `b`, and nothing was left built

@B-Layer-coreconc02-08 @upstream:Layer.test.ts:231
Scenario: the same factory function under two keys builds two instances
  Given one factory function used for keys 'a' and 'b' that logs acquire and release
  When `deps` runs and the handle is disposed
  Then there were two acquires and two releases, and the release order is the reverse of the order in which the entries finished building

@B-Layer-coreconc02-05 @DV-21 @upstream:Layer.test.ts:116
Scenario: disposal in reverse build order, skipping plain values
  Given s1, s2 (reads s1), s3 (reads s2), each with a disposer logging, plus a key holding a plain number
  When `deps` runs and the handle is disposed
  Then the log is acquire1, acquire2, acquire3, release3, release2, release1
  And a value that only implements `Symbol.dispose` is also disposed and the plain number is skipped

@B-ManagedRuntime-coreconc02-02 @upstream:ManagedRuntime.test.ts:50 @D-s2-13
Scenario: scoped block ownership
  Given `{ await using app = wire({ log: () => countingDisposable() }); await run(use(app.deps), {}) }`
  When code runs inside the block
  Then the dispose count is 0 inside and exactly 1 after the block ends

@new @DL-32
Scenario: disposing a handle that never built, and disposing twice
  Given a handle that has not run, and a built handle
  When each is disposed twice in sequence
  Then the first disposes nothing and no factory ran, and the second disposes each entry exactly once

@B-Layer-coreconc02-06 @DV-21 @upstream:Layer.test.ts:231
Scenario: a build that fails after an earlier success disposes that success in reverse order
  Given s1 with a logging disposer and s2 (reads s1) with a logging disposer, and s3 (reads s2) that throws Error 'failed!'
  When `deps` runs
  Then the log is acquire1, acquire2, release2, release1, the outcome is a defect carrying the identical Error, and no partial deps were returned

@B-Layer-coreconc02-07 @DV-21 @upstream:Layer.test.ts:129
Scenario: cleanup errors are kept SuppressedError-style
  Given s1 whose disposer throws 'cleanup bad' and a later factory throwing 'build bad'
  When `deps` runs
  Then the outcome is a defect whose value is a SuppressedError with `error` 'cleanup bad' and `suppressed` 'build bad'
  And when three built entries have disposers throwing 'd3', 'd2', 'd1', disposing the handle runs all three, in that order, and rejects with a SuppressedError chain containing all three

@B-Layer-coreconc02-09 @DV-21 @upstream:Layer.test.ts:389
Scenario: launch pattern
  Given `async function main(signal) { await using app = wire({ s1 }); await run(use(app.deps), {}, { signal }); await untilAborted(signal) }`
  When main is started
  Then the log is acquire1 while it waits and after the signal aborts the log is acquire1, release1

@B-ManagedRuntime-coreconc02-05 @DV-21 @D-s2-13 @upstream:ManagedRuntime.test.ts:233
Scenario: concurrent disposals wait for the first
  Given a disposer that awaits a deferred and logs 'resource released'
  When dispose is called twice at the same time and the deferred then resolves
  Then both promises resolve only after the disposer finished, the disposer ran once, and the log is 'resource released', 'second dispose done'

@B-ManagedRuntime-coreconc02-06 @DV-21 @upstream:ManagedRuntime.test.ts:330
Scenario: disposal cannot be cancelled by the caller
  Given disposers logging 'flush logs' (slow) and 'close database'
  When the caller stops waiting because its own signal aborted
  Then disposal still completes in reverse order: 'flush logs' is the later-built one and runs first, then 'close database'
  And a later dispose call runs nothing

@B-05 @new @DL-32 @B-LayerRef-coreconc02-01 @upstream:Layer.test.ts:489
Scenario: a failed build is not cached; the next run builds again
  Given `a` with a logging disposer and `b` that throws 'transient' the first time and returns a live resource the second time
  When `deps` runs twice in sequence
  Then the first outcome is a defect carrying 'transient', the log shows acquire a, release a, and nothing is cached
  And the second run builds both again (acquire a, acquire b) and is ok
  And after disposal b's resource is no longer live

@B-wire-misc02-03 @new
Scenario: a late or failed build never leaks acquired entries
  Given a build that is aborted by the run signal while factory `slow` is still pending, `fast` is already built, and `slow` later resolves a disposable value
  When the run is aborted and the gate of `slow` then opens
  Then `fast` is disposed once, the late value of `slow` is disposed once, and disposal of the handle finishes before the next handle starts
  And a factory build that fails after acquiring some entries disposes them all before the outcome is returned (also when the suite hook has already timed out)

@B-wire-misc02-02 @new
Scenario: test resource released before the deps entries
  Given a handle with entries x then y, and a test resource acquired from `deps` after build
  When the test releases its resource and the handle is disposed
  Then the order is acquire x, acquire y, acquire test, release test, release y, release x, all before the next test starts

@new @DL-32 @B-RcRef-coreconc03-03 @upstream:RcRef.test.ts:98
Scenario: no use after disposal
  Given a handle that built and was disposed
  When `deps` runs again
  Then the outcome is aborted (or a defect naming 'disposed') and nothing is rebuilt, the factories ran once in total

@new @DL-32 @B-RcRef-coreconc03-04 @upstream:RcRef.test.ts:116
Scenario: disposing during the first build
  Given a gated factory, one starting run and a second waiting run
  When the handle is disposed while the build is pending, then the gate opens
  Then the build's signal aborts, the late value is disposed exactly once, and both runs end aborted

@new @DL-32 @B-RcRef-coreconc03-05 @upstream:RcRef.test.ts:161
Scenario: partial build then failure
  Given `a` with a logging disposer and `b` that throws 'boom'
  When `deps` runs
  Then the outcome is a defect with 'boom', `a` was cleaned up exactly once, the failure is not cached, and disposing the handle neither throws nor repeats that cleanup

@new @DL-32 @B-RcRef-coreconc03-06 @upstream:RcRef.test.ts:185
Scenario: runs during a pending build share it
  Given a factory gated on a deferred
  When two runs of `deps` start before the gate opens
  Then both are ok with the identical deps object, the factory ran once, and disposing the handle disposes the value once without error

@new @DL-32 @B-LayerRef-coreconc02-02 @upstream:Layer.test.ts:557
Scenario: concurrent first runs share one build and a caller abort cancels only its own wait
  Given two runs sharing a pending build, run 1 with a signal
  When run 1's signal aborts mid-build
  Then run 1 ends aborted with its reason, the build continues, and run 2 and later runs get the deps, so nobody hangs, and the factories ran once

@new @DL-32
Scenario: a run with an already aborted signal starts nothing
  Given a signal aborted with reason R
  When `deps` runs with it before any build
  Then the outcome is aborted with R and no factory ran

@B-LayerRef-coreconc02-04 @upstream:Layer.test.ts:638 @DL-32
Scenario: a handle replaces the old lazy recipe for a warm container
  Given a module-level `app = wire({ r: loggedResource })` and no run yet
  Then the build has not run
  When two callers from two places run `deps`
  Then the log shows acquire1 once and 'release1' appears only after the handle is disposed

@B-Context-coreother02-04 @upstream:Context.test.ts:345
Scenario: a deferred default dependency inside deps
  Given `lazyDefault` is a function that builds an expensive object on its first call, and `wire({ clock: () => lazyDefault })`
  When the deps are built, copied by spreading, and `deps.clock()` is called in many ops
  Then the expensive object was built exactly once, at the first call; building and copying the deps did not trigger it

@B-Logger-coreother03-01 @upstream:Logger.test.ts:30
Scenario: a wired log port is local to the deps object
  Given an op calling `deps.log.info('x', { k: 1 })`
  When it runs with `app.deps` of `wire({ log: () => recorder })`
  Then the recorder received exactly one record
  And running the same op with the original deps sends to the original logger only

@B-DateTime-coreother02-03 @upstream:DateTime.test.ts:35 @D-s2-20
Scenario: a time zone dep gives the same answer wired or provided
  Given an op formatting `now()` with `Intl.DateTimeFormat` in `deps.timeZone`, at epoch 0
  When run with the deps of `wire({ timeZone: () => 'Pacific/Auckland' })` and with `provide(op, { timeZone: 'Pacific/Auckland' })`
  Then both produce 12:00 on 1 January 1970

@pr55 @Q-RP-02
Scenario: router composition root and whole-graph override for tests
  Given `app = wire(routerFactories(adapters, delivery))` with factories config, secrets, targets, delivery, and a handler op that does `use(app.deps)`
  When invocation 1 and invocation 2 run with the handler op
  Then the factories ran once in total and a memo inside the deps kept its cache across both invocations
  And `wire({ ...routerFactories, secrets: () => fakeSecrets })` runs every production factory except the replaced one and `targets` sees the fake secrets

@new @Q-P3-24
Scenario: no eager option; a server fails fast by running deps at start
  Given a handle whose `config` factory throws 'bad env'
  Then `wire` has no option that builds at definition time (type test: `{ eager: true }` does not compile)
  When the server runs `app.deps` at start
  Then the outcome is a defect with 'bad env'

@new @DL-32 @D-s2-13
Scenario: invalid input
  When `wire` is given a non-function factory (a plain value) or `null`
  Then it throws TypeError when the handle is defined
  And a factory map whose factory declares an input the map does not provide compiles at the call, but its wiring cannot be used (checked by wire-inputs); and `Factories<D>` still requires a factory for every key of D with a matching value type (type test)

Unit tests are generated from this BDD description.
*/
/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/only-throw-error -- factory parameters name the keys a factory reads; the scenarios throw plain values on purpose */
import { describe, expect, it } from '@rstest/core';
import { op, provide, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { Factories } from '../src/index.ts';
import { early, flush, flushAll, gate, untilAborted } from './support/async.ts';
import { virtualClock } from './support/clock.ts';
import { defectOf, reasonOf, valueOf } from './support/outcomes.ts';
import { acquire, chainOf, failingRelease } from './support/resources.ts';

describe('wire/build', () => {
  it('[B-ManagedRuntime-coreconc02-01] defining a handle builds nothing, the first run builds once, later runs reuse', async () => {
    let probes = 0;
    const app = wire({
      name: () => 'test',
      probe: () => {
        probes += 1;
        return probes;
      },
    });
    expect(probes).toBe(0);
    const reading = op('reading')(async (ctx) => {
      const deps = await ctx.use(app.deps);
      return { name: deps.name, deps };
    });
    const first = valueOf(await run(reading, {}));
    const second = valueOf(await run(reading, {}));
    expect(probes).toBe(1);
    expect(first.name).toBe('test');
    expect(second.name).toBe('test');
    expect(first.deps).toBe(second.deps);
  });

  it('[B-Layer-coreconc02-04] defining a map builds nothing, each handle has its own instances', async () => {
    const counts = { x: 0, y: 0 };
    const map = {
      x: () => {
        counts.x += 1;
        return { id: counts.x };
      },
      y: () => {
        counts.y += 1;
        return { id: counts.y };
      },
    };
    const a = wire(map);
    const b = wire(map);
    expect(counts).toEqual({ x: 0, y: 0 });
    const fromA = valueOf(await run(a.deps));
    expect(counts).toEqual({ x: 1, y: 1 });
    const fromB = valueOf(await run(b.deps));
    expect(counts).toEqual({ x: 2, y: 2 });
    expect(fromA.x).not.toBe(fromB.x);
    expect(fromA.y).not.toBe(fromB.y);
  });

  it('[B-wire-misc02-01] the same factory map per suite, re-stated lazily (was `await wire(map)`)', async () => {
    let ids = 0;
    let disposals = 0;
    const flags = { migrated: false };
    const map = {
      id: () => {
        ids += 1;
        return ids;
      },
      list: (): string[] => [],
      seed: async () => {
        await flush();
        flags.migrated = true;
        return 'seeded';
      },
      user: ({ seed }: { readonly seed: string }) => ({ seed, migrated: flags.migrated }),
      res: () => ({
        [Symbol.asyncDispose]: () => {
          disposals += 1;
          return Promise.resolve();
        },
      }),
    };
    const one = wire(map);
    const two = wire(map);
    const three = wire(map);
    const [r1, r2] = await Promise.all([run(one.deps), run(two.deps)]);
    const built1 = valueOf(r1);
    const built2 = valueOf(r2);
    const built3 = valueOf(await run(three.deps));
    expect([built1.id, built2.id, built3.id].sort()).toEqual([1, 2, 3]);
    for (const built of [built1, built2, built3]) {
      expect(built.list).toEqual([]);
      expect(built.user.migrated).toBe(true);
    }
    expect(built1.list).not.toBe(built2.list);
    await one[Symbol.asyncDispose]();
    await two[Symbol.asyncDispose]();
    expect(disposals).toBe(2);
    await three[Symbol.asyncDispose]();
    expect(disposals).toBe(3);
  });

  it('[B-Layer-coreconc02-02] independent factories build in parallel', async () => {
    const clock = virtualClock();
    const log: string[] = [];
    const app = wire({
      a: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        log.push(`a start ${String(clock.now())}`);
        await clock.sleep(50, { signal });
        log.push(`a done ${String(clock.now())}`);
        return 'A';
      },
      b: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        log.push(`b start ${String(clock.now())}`);
        await clock.sleep(50, { signal });
        log.push(`b done ${String(clock.now())}`);
        return 'B';
      },
      c: ({ a, b }: { readonly a: string; readonly b: string }) => {
        log.push(`c start ${String(clock.now())}`);
        return `${a}${b}`;
      },
    });
    const pending = early(run(app.deps, {}, { clock }));
    await flushAll();
    expect(log).toContain('a start 0');
    expect(log).toContain('b start 0');
    expect(log).not.toContain('c start 0');
    await clock.advance(50);
    const deps = valueOf(await pending);
    expect(clock.now()).toBe(50);
    expect(log).toContain('a done 50');
    expect(log).toContain('b done 50');
    expect(log).toContain('c start 50');
    expect(deps.c).toBe('AB');
  });

  it('[B-Layer-coreconc02-01] a shared dependency is built once and every dependent sees the same instance', async () => {
    const order: string[] = [];
    let dbBuilds = 0;
    const map = {
      config: () => {
        order.push('config');
        return { url: 'db://x' };
      },
      db: ({ config }: { readonly config: { readonly url: string } }) => {
        order.push('db');
        dbBuilds += 1;
        return { url: config.url };
      },
      repo: ({ db }: { readonly db: { readonly url: string } }) => {
        order.push('repo');
        return { db };
      },
      jobs: ({ db }: { readonly db: { readonly url: string } }) => ({ db }),
    };
    const app = wire(map);
    const deps = valueOf(await run(app.deps));
    expect(order).toEqual(['config', 'db', 'repo']);
    expect(dbBuilds).toBe(1);
    expect(deps.repo.db).toBe(deps.db);
    expect(deps.jobs.db).toBe(deps.db);
    const doubled = wire({ ...map, ...map });
    const again = valueOf(await run(doubled.deps));
    expect(Object.keys(again).sort()).toEqual(Object.keys(deps).sort());
  });

  it('[Q-RP-05] reading an unbuilt key parks the factory until that key is built', async () => {
    const clock = virtualClock();
    const log: string[] = [];
    let bBuilds = 0;
    let cStarts = 0;
    const app = wire({
      a: ({ b }: { readonly b: string }) => {
        log.push('a start');
        return `a:${b}`;
      },
      b: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        bBuilds += 1;
        await clock.sleep(50, { signal });
        return 'B';
      },
      c: () => {
        cStarts += 1;
        return 'C';
      },
    });
    const pending = early(run(app.deps, {}, { clock }));
    await flushAll();
    await clock.advance(50);
    const deps = valueOf(await pending);
    expect(log).toEqual(['a start', 'a start']);
    expect(deps.a).toBe('a:B');
    expect(bBuilds).toBe(1);
    expect(cStarts).toBe(1);
  });

  it('[Q-RP-05] a dependency cycle is a defect', async () => {
    const log: string[] = [];
    const app = wire({
      a: ({ b }: { readonly b: string }) => b,
      b: ({ a }: { readonly a: string }) => a,
      z: () => acquire(log, 'z'),
    });
    const outcome = await run(app.deps);
    const defect = defectOf(outcome);
    expect(defect).toBeInstanceOf(Error);
    const message = defect instanceof Error ? defect.message : '';
    expect(message).toContain('a');
    expect(message).toContain('b');
    expect(log.filter((line) => line.startsWith('acquire')).length).toBe(
      log.filter((line) => line.startsWith('release')).length,
    );
  });

  it('[B-Layer-coreconc02-08] the same factory function under two keys builds two instances', async () => {
    const log: string[] = [];
    let next = 0;
    const make = () => {
      next += 1;
      return acquire(log, `r${String(next)}`);
    };
    const app = wire({ a: make, b: make });
    valueOf(await run(app.deps));
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line.startsWith('acquire'))).toHaveLength(2);
    expect(log.filter((line) => line.startsWith('release'))).toHaveLength(2);
    const acquired = log.filter((line) => line.startsWith('acquire')).map((l) => l.slice(8));
    const released = log.filter((line) => line.startsWith('release')).map((l) => l.slice(8));
    expect(released).toEqual([...acquired].reverse());
  });

  it('[B-Layer-coreconc02-05] disposal in reverse build order, skipping plain values', async () => {
    const log: string[] = [];
    const app = wire({
      s1: () => acquire(log, '1'),
      s2: (_deps: { readonly s1: unknown }) => acquire(log, '2'),
      s3: (_deps: { readonly s2: unknown }) => acquire(log, '3'),
      plain: () => 7,
    });
    valueOf(await run(app.deps));
    await app[Symbol.asyncDispose]();
    expect(log).toEqual([
      'acquire 1',
      'acquire 2',
      'acquire 3',
      'release 3',
      'release 2',
      'release 1',
    ]);

    const syncLog: string[] = [];
    const second = wire({
      plain: () => 7,
      sync: () => ({
        [Symbol.dispose]: () => {
          syncLog.push('sync released');
        },
      }),
    });
    valueOf(await run(second.deps));
    await second[Symbol.asyncDispose]();
    expect(syncLog).toEqual(['sync released']);
  });

  it('[B-ManagedRuntime-coreconc02-02] scoped block ownership', async () => {
    let disposed = 0;
    {
      await using app = wire({
        log: () => ({
          [Symbol.asyncDispose]: () => {
            disposed += 1;
            return Promise.resolve();
          },
        }),
      });
      valueOf(await run(app.deps));
      expect(disposed).toBe(0);
    }
    expect(disposed).toBe(1);
  });

  it('[new] disposing a handle that never built, and disposing twice', async () => {
    let factoryRuns = 0;
    let disposals = 0;
    const map = {
      r: () => {
        factoryRuns += 1;
        return {
          [Symbol.asyncDispose]: () => {
            disposals += 1;
            return Promise.resolve();
          },
        };
      },
    };
    const idle = wire(map);
    await idle[Symbol.asyncDispose]();
    await idle[Symbol.asyncDispose]();
    expect(factoryRuns).toBe(0);
    expect(disposals).toBe(0);
    const built = wire(map);
    valueOf(await run(built.deps));
    await built[Symbol.asyncDispose]();
    await built[Symbol.asyncDispose]();
    expect(disposals).toBe(1);
  });

  it('[B-Layer-coreconc02-06] a build that fails after an earlier success disposes that success in reverse order', async () => {
    const log: string[] = [];
    const failure = new Error('failed!');
    const app = wire({
      s1: () => acquire(log, '1'),
      s2: (_deps: { readonly s1: unknown }) => acquire(log, '2'),
      s3: (_deps: { readonly s2: unknown }): string => {
        throw failure;
      },
    });
    const outcome = await run(app.deps);
    expect(defectOf(outcome)).toBe(failure);
    expect(log).toEqual(['acquire 1', 'acquire 2', 'release 2', 'release 1']);
  });

  it('[B-Layer-coreconc02-07] cleanup errors are kept SuppressedError-style', async () => {
    const log: string[] = [];
    const app = wire({
      s1: () => failingRelease(log, '1', 'cleanup bad'),
      s2: (_deps: { readonly s1: unknown }): string => {
        throw 'build bad';
      },
    });
    const defect = defectOf(await run(app.deps));
    expect(defect).toBeInstanceOf(SuppressedError);
    if (defect instanceof SuppressedError) {
      expect(defect.error).toBe('cleanup bad');
      expect(defect.suppressed).toBe('build bad');
    }

    const order: string[] = [];
    const chained = wire({
      s1: () => failingRelease(order, 'd1', 'd1'),
      s2: (_deps: { readonly s1: unknown }) => failingRelease(order, 'd2', 'd2'),
      s3: (_deps: { readonly s2: unknown }) => failingRelease(order, 'd3', 'd3'),
    });
    valueOf(await run(chained.deps));
    order.length = 0;
    const rejection: unknown = await chained[Symbol.asyncDispose]().then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
    expect(order).toEqual(['release d3', 'release d2', 'release d1']);
    expect(rejection).toBeInstanceOf(SuppressedError);
    expect(chainOf(rejection).sort()).toEqual(['d1', 'd2', 'd3']);
  });

  it('[B-Layer-coreconc02-09] launch pattern', async () => {
    const log: string[] = [];
    async function main(signal: AbortSignal): Promise<void> {
      await using app = wire({ s1: () => acquire(log, '1') });
      await run(app.deps, {}, { signal });
      await untilAborted(signal);
    }
    const controller = new AbortController();
    const running = early(main(controller.signal));
    await flushAll();
    expect(log).toEqual(['acquire 1']);
    controller.abort(new Error('shutdown'));
    await running.catch(() => undefined);
    expect(log).toEqual(['acquire 1', 'release 1']);
  });

  it('[B-ManagedRuntime-coreconc02-05] concurrent disposals wait for the first', async () => {
    const log: string[] = [];
    const release = gate();
    let runs = 0;
    const app = wire({
      r: () => ({
        [Symbol.asyncDispose]: async () => {
          runs += 1;
          await release.promise;
          log.push('resource released');
        },
      }),
    });
    valueOf(await run(app.deps));
    const first = early(app[Symbol.asyncDispose]());
    const second = early(
      app[Symbol.asyncDispose]().then(() => {
        log.push('second dispose done');
      }),
    );
    await flushAll();
    expect(log).toEqual([]);
    release.resolve();
    await Promise.all([first, second]);
    expect(runs).toBe(1);
    expect(log).toEqual(['resource released', 'second dispose done']);
  });

  it('[B-ManagedRuntime-coreconc02-06] disposal cannot be cancelled by the caller', async () => {
    const log: string[] = [];
    const slow = gate();
    const app = wire({
      db: () => ({
        [Symbol.asyncDispose]: () => {
          log.push('close database');
          return Promise.resolve();
        },
      }),
      flush: (_deps: { readonly db: unknown }) => ({
        [Symbol.asyncDispose]: async () => {
          await slow.promise;
          log.push('flush logs');
        },
      }),
    });
    valueOf(await run(app.deps));
    const controller = new AbortController();
    const disposing = early(app[Symbol.asyncDispose]());
    const caller = early(Promise.race([disposing, untilAborted(controller.signal)]));
    controller.abort(new Error('caller gave up'));
    await expect(caller).rejects.toThrow('caller gave up');
    slow.resolve();
    await disposing;
    expect(log).toEqual(['flush logs', 'close database']);
    await app[Symbol.asyncDispose]();
    expect(log).toEqual(['flush logs', 'close database']);
  });

  it('[R3-B-05] a failed build is not cached; the next run builds again', async () => {
    const log: string[] = [];
    let attempts = 0;
    let lastB: { live: boolean } | undefined;
    const app = wire({
      a: () => acquire(log, 'a'),
      b: (_deps: { readonly a: unknown }) => {
        attempts += 1;
        if (attempts === 1) throw new Error('transient');
        const made = acquire(log, 'b');
        lastB = made;
        return made;
      },
    });
    const first = await run(app.deps);
    expect(defectOf(first)).toEqual(new Error('transient'));
    expect(log).toEqual(['acquire a', 'release a']);
    log.length = 0;
    valueOf(await run(app.deps));
    expect(log).toEqual(['acquire a', 'acquire b']);
    await app[Symbol.asyncDispose]();
    expect(lastB?.live).toBe(false);
  });

  it('[B-wire-misc02-03] a late or failed build never leaks acquired entries', async () => {
    const log: string[] = [];
    const slowGate = gate();
    const controller = new AbortController();
    const app = wire({
      fast: () => acquire(log, 'fast'),
      slow: async () => {
        await slowGate.promise;
        return acquire(log, 'slow');
      },
    });
    const pending = early(run(app.deps, {}, { signal: controller.signal }));
    await flushAll();
    const reason = new Error('stop');
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    slowGate.resolve();
    await flushAll();
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line === 'release fast')).toHaveLength(1);
    expect(log.filter((line) => line === 'release slow')).toHaveLength(1);

    const failedLog: string[] = [];
    const failing = wire({
      one: () => acquire(failedLog, 'one'),
      two: (_deps: { readonly one: unknown }) => acquire(failedLog, 'two'),
      three: (_deps: { readonly two: unknown }): string => {
        throw new Error('late failure');
      },
    });
    const outcome = await run(failing.deps);
    expect(outcome.kind).toBe('defect');
    expect(failedLog).toEqual(['acquire one', 'acquire two', 'release two', 'release one']);
  });

  it('[B-wire-misc02-02] test resource released before the deps entries', async () => {
    const log: string[] = [];
    const app = wire({
      x: () => acquire(log, 'x'),
      y: (_deps: { readonly x: unknown }) => acquire(log, 'y'),
    });
    valueOf(await run(app.deps));
    const testResource = acquire(log, 'test');
    await testResource[Symbol.asyncDispose]();
    await app[Symbol.asyncDispose]();
    expect(log).toEqual([
      'acquire x',
      'acquire y',
      'acquire test',
      'release test',
      'release y',
      'release x',
    ]);
  });

  it('[B-RcRef-coreconc03-03] no use after disposal', async () => {
    let factoryRuns = 0;
    const app = wire({
      r: () => {
        factoryRuns += 1;
        return { n: 1 };
      },
    });
    valueOf(await run(app.deps));
    await app[Symbol.asyncDispose]();
    const outcome = await run(app.deps);
    if (outcome.kind === 'defect') {
      expect(
        String(outcome.defect instanceof Error ? outcome.defect.message : outcome.defect),
      ).toContain('disposed');
    } else {
      expect(outcome.kind).toBe('aborted');
    }
    expect(factoryRuns).toBe(1);
  });

  it('[B-RcRef-coreconc03-04] disposing during the first build', async () => {
    const log: string[] = [];
    const buildGate = gate();
    let sawAbort = false;
    const app = wire({
      r: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        signal.onabort = () => {
          sawAbort = true;
        };
        await buildGate.promise;
        return acquire(log, 'late');
      },
    });
    const starting = early(run(app.deps));
    const waiting = early(run(app.deps));
    await flushAll();
    const disposing = early(app[Symbol.asyncDispose]());
    await flushAll();
    expect(sawAbort).toBe(true);
    buildGate.resolve();
    await disposing;
    expect((await starting).kind).toBe('aborted');
    expect((await waiting).kind).toBe('aborted');
    expect(log.filter((line) => line === 'release late')).toHaveLength(1);
  });

  it('[B-RcRef-coreconc03-05] partial build then failure', async () => {
    const log: string[] = [];
    const app = wire({
      a: () => acquire(log, 'a'),
      b: (_deps: { readonly a: unknown }): string => {
        throw new Error('boom');
      },
    });
    const outcome = await run(app.deps);
    expect(defectOf(outcome)).toEqual(new Error('boom'));
    expect(log.filter((line) => line === 'release a')).toHaveLength(1);
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line === 'release a')).toHaveLength(1);
    const again = await run(app.deps);
    expect(again.kind).toBe('defect');
    expect(log.filter((line) => line === 'acquire a')).toHaveLength(2);
  });

  it('[B-RcRef-coreconc03-06] runs during a pending build share it', async () => {
    const log: string[] = [];
    const buildGate = gate();
    let factoryRuns = 0;
    const app = wire({
      r: async () => {
        factoryRuns += 1;
        await buildGate.promise;
        return acquire(log, 'r');
      },
    });
    const one = early(run(app.deps));
    const two = early(run(app.deps));
    await flushAll();
    buildGate.resolve();
    const first = valueOf(await one);
    const second = valueOf(await two);
    expect(first).toBe(second);
    expect(factoryRuns).toBe(1);
    await app[Symbol.asyncDispose]();
    expect(log).toEqual(['acquire r', 'release r']);
  });

  it('[B-LayerRef-coreconc02-02] concurrent first runs share one build and a caller abort cancels only its own wait', async () => {
    const buildGate = gate();
    let factoryRuns = 0;
    const app = wire({
      r: async () => {
        factoryRuns += 1;
        await buildGate.promise;
        return { n: 1 };
      },
    });
    const controller = new AbortController();
    const reason = new Error('caller 1 left');
    const one = early(run(app.deps, {}, { signal: controller.signal }));
    const two = early(run(app.deps));
    await flushAll();
    controller.abort(reason);
    expect(reasonOf(await one)).toBe(reason);
    buildGate.resolve();
    const second = valueOf(await two);
    const third = valueOf(await run(app.deps));
    expect(third).toBe(second);
    expect(factoryRuns).toBe(1);
  });

  it('[new] a run with an already aborted signal starts nothing', async () => {
    let factoryRuns = 0;
    const app = wire({
      r: () => {
        factoryRuns += 1;
        return 1;
      },
    });
    const reason = new Error('R');
    const outcome = await run(app.deps, {}, { signal: AbortSignal.abort(reason) });
    expect(reasonOf(outcome)).toBe(reason);
    expect(factoryRuns).toBe(0);
  });

  it('[B-LayerRef-coreconc02-04] a handle replaces the old lazy recipe for a warm container', async () => {
    const log: string[] = [];
    const app = wire({ r: () => acquire(log, '1') });
    expect(log).toEqual([]);
    const callerA = op('callerA')(async (ctx) => (await ctx.use(app.deps)).r.name);
    const callerB = op('callerB')(async (ctx) => (await ctx.use(app.deps)).r.name);
    expect(valueOf(await run(callerA, {}))).toBe('1');
    expect(valueOf(await run(callerB, {}))).toBe('1');
    expect(log).toEqual(['acquire 1']);
    await app[Symbol.asyncDispose]();
    expect(log).toEqual(['acquire 1', 'release 1']);
  });

  it('[B-Context-coreother02-04] a deferred default dependency inside deps', async () => {
    let expensiveBuilds = 0;
    const lazyDefault = (() => {
      let cached: { readonly value: number } | undefined;
      return () => {
        if (cached === undefined) {
          expensiveBuilds += 1;
          cached = { value: 42 };
        }
        return cached;
      };
    })();
    const app = wire({ clock: () => lazyDefault });
    const deps = valueOf(await run(app.deps));
    const copy = { ...deps };
    expect(expensiveBuilds).toBe(0);
    for (let i = 0; i < 5; i += 1) {
      expect(copy.clock().value).toBe(42);
    }
    expect(expensiveBuilds).toBe(1);
  });

  it('[B-Logger-coreother03-01] a wired log port is local to the deps object', async () => {
    interface Log {
      info(message: string, fields: Record<string, unknown>): void;
    }
    const recorded: string[] = [];
    const original: string[] = [];
    const recorder: Log = { info: (message) => void recorded.push(message) };
    const originalLog: Log = { info: (message) => void original.push(message) };
    const target = op<{ deps: { log: Log } }>('target')((ctx) => {
      ctx.deps.log.info('x', { k: 1 });
      return Promise.resolve();
    });
    const app = wire({ log: () => recorder });
    valueOf(await run(target, valueOf(await run(app.deps))));
    expect(recorded).toEqual(['x']);
    expect(original).toEqual([]);
    valueOf(await run(target, { log: originalLog }));
    expect(original).toEqual(['x']);
    expect(recorded).toEqual(['x']);
  });

  it('[B-DateTime-coreother02-03] a time zone dep gives the same answer wired or provided', async () => {
    const clock = virtualClock(0);
    const format = op<{ deps: { timeZone: string } }>('format')((ctx) =>
      Promise.resolve(
        new Intl.DateTimeFormat('en-US', {
          timeZone: ctx.deps.timeZone,
          dateStyle: 'short',
          timeStyle: 'short',
          hourCycle: 'h23',
        }).format(new Date(ctx.now())),
      ),
    );
    const app = wire({ timeZone: () => 'Pacific/Auckland' });
    const wired = valueOf(await run(format, valueOf(await run(app.deps)), { clock }));
    const provided = valueOf(
      await run(provide(format, { timeZone: 'Pacific/Auckland' }), {}, { clock }),
    );
    expect(wired).toBe(provided);
    expect(wired).toContain('12:00');
    expect(wired).toContain('1/1/70');
  });

  it('[Q-RP-02] router composition root and whole-graph override for tests', async () => {
    interface Secrets {
      get(name: string): string;
    }
    const started: string[] = [];
    function routerFactories(secretValue: string) {
      return {
        config: () => {
          started.push('config');
          return { region: 'eu' };
        },
        secrets: ({ config }: { readonly config: { readonly region: string } }): Secrets => {
          started.push('secrets');
          return { get: (name) => `${config.region}:${name}:${secretValue}` };
        },
        targets: ({ secrets }: { readonly secrets: Secrets }) => {
          started.push('targets');
          const cache = new Map<string, string>();
          return {
            cache,
            lookup(name: string): string {
              const known = cache.get(name);
              if (known !== undefined) return known;
              const fresh = secrets.get(name);
              cache.set(name, fresh);
              return fresh;
            },
          };
        },
      };
    }
    const app = wire(routerFactories('real'));
    const handler = op('handler')(async (ctx) => (await ctx.use(app.deps)).targets);
    const first = valueOf(await run(handler, {}));
    first.lookup('k');
    const second = valueOf(await run(handler, {}));
    expect(started).toEqual(['config', 'secrets', 'targets']);
    expect(second).toBe(first);
    expect(second.cache.size).toBe(1);

    started.length = 0;
    const fake: Secrets = { get: (name) => `fake:${name}` };
    const overridden = wire({ ...routerFactories('real'), secrets: () => fake });
    const deps = valueOf(await run(overridden.deps));
    expect(started).toEqual(['config', 'targets']);
    expect(deps.targets.lookup('k')).toBe('fake:k');
  });

  it('[Q-P3-24] no eager option; a server fails fast by running deps at start', async () => {
    const app = wire(
      {
        config: (): string => {
          throw new Error('bad env');
        },
      },
      // @ts-expect-error there is no eager build option
      { eager: true },
    );
    const outcome = await run(app.deps);
    expect(defectOf(outcome)).toEqual(new Error('bad env'));
  });

  it('[DL-32] invalid input', () => {
    // @ts-expect-error a plain value is not a factory
    expect(() => wire({ a: 5 })).toThrow(TypeError);
    // @ts-expect-error null is not a factory map
    expect(() => wire(null)).toThrow(TypeError);
    // @ts-expect-error a factory is missing for key b
    const missing: Factories<{ a: number; b: string }> = { a: () => 1 };
    // @ts-expect-error the factory value type does not match the key type
    const wrongType: Factories<{ a: number }> = { a: () => 'x' };
    const complete: Factories<{ a: number; b: string }> = { a: () => 1, b: () => 'x' };
    expect(() => wire(complete)).not.toThrow();
    expect([missing, wrongType]).toHaveLength(2);
  });
});
