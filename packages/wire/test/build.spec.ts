import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { early, flush, flushAll } from './support/async.ts';
import { virtualClock } from './support/clock.ts';
import { defectOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire } from './support/resources.ts';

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
      const deps = await ctx.use(app);
      return { name: deps.name, deps };
    });
    const first = assertOk(await run(reading, {}));
    const second = assertOk(await run(reading, {}));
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
    expect(counts).toStrictEqual({ x: 0, y: 0 });
    const fromA = assertOk(await run(a));
    expect(counts).toStrictEqual({ x: 1, y: 1 });
    const fromB = assertOk(await run(b));
    expect(counts).toStrictEqual({ x: 2, y: 2 });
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
        [Symbol.asyncDispose]: async () => {
          disposals += 1;
          await Promise.resolve();
        },
      }),
    };
    const one = wire(map);
    const two = wire(map);
    const three = wire(map);
    const [r1, r2] = await Promise.all([run(one), run(two)]);
    const built1 = assertOk(r1);
    const built2 = assertOk(r2);
    const built3 = assertOk(await run(three));
    expect([built1.id, built2.id, built3.id].toSorted((left, right) => left - right)).toStrictEqual(
      [1, 2, 3],
    );
    for (const built of [built1, built2, built3]) {
      expect(built.list).toStrictEqual([]);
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
    const pending = early(run(app, {}, { clock }));
    await flushAll();
    expect(log).toContain('a start 0');
    expect(log).toContain('b start 0');
    expect(log).not.toContain('c start 0');
    await clock.advance(50);
    const deps = assertOk(await pending);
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
    const deps = assertOk(await run(app));
    expect(order).toStrictEqual(['config', 'db', 'repo']);
    expect(dbBuilds).toBe(1);
    expect(deps.repo.db).toBe(deps.db);
    expect(deps.jobs.db).toBe(deps.db);
    const doubled = wire({ ...map, ...map });
    const again = assertOk(await run(doubled));
    expect(Object.keys(again).toSorted()).toStrictEqual(Object.keys(deps).toSorted());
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
    const pending = early(run(app, {}, { clock }));
    await flushAll();
    await clock.advance(50);
    const deps = assertOk(await pending);
    expect(log).toStrictEqual(['a start']);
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
    const outcome = await run(app);
    const defect = defectOf(outcome);
    expect(defect).toBeInstanceOf(Error);
    const message = defect instanceof Error ? defect.message : '';
    expect(message).toContain('a');
    expect(message).toContain('b');
    expect(log.filter((line) => line.startsWith('acquire'))).toHaveLength(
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
    assertOk(await run(app));
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line.startsWith('acquire'))).toHaveLength(2);
    expect(log.filter((line) => line.startsWith('release'))).toHaveLength(2);
    const acquired = log.filter((line) => line.startsWith('acquire')).map((l) => l.slice(8));
    const released = log.filter((line) => line.startsWith('release')).map((l) => l.slice(8));
    expect(released).toStrictEqual([...acquired].toReversed());
  });
});
