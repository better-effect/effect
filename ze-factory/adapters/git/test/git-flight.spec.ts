import { describe, expect, it } from '@rstest/core';
import { err, ok, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import {
  freshOp,
  joinFresh,
  joinNext,
  keyedFreshOp,
  keyedOp,
  sharedOp,
} from '../src/git-flight.ts';
import type { Fresh } from '../src/git-flight.ts';

interface Gate {
  readonly wait: Promise<void>;
  readonly open: () => void;
}

function gate(): Gate {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

function failure(message: string): GitError {
  return new GitError({ message, args: ['x'], stderr: '' });
}

function gatedOp(label: string, started: string[], gates: Gate[]): Op<string, GitError> {
  return op<{ errors: GitError }>('gated')(async () => {
    started.push(label);
    const own = gate();
    gates.push(own);
    await own.wait;
    return label;
  });
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

describe('git flights: unit tests generated from this BDD description: Given a call that costs a process or a network round trip and many callers that ask for it at the same time, When the callers join one flight, Then a caller that arrives while the call runs waits for one fresh call that starts after its arrival and that every caller of that moment shares (ZGV-01), a caller that arrives with nothing running starts a call at once and the idle hook runs when the flights end (ZGV-02), a failure ends only the flight that had it, and the callers that waited share the next clean flight (ZGV-03), a call that throws leaves no stuck flight (ZGV-04), a key has its own flight (ZGV-05) a panic is not turned into a failure (ZGV-06) and a settled value or failure passes through unchanged (ZGV-07)', () => {
  it('[ZGV-01] callers that arrive while a call runs share one queued call that starts after the running one ends, so five callers cost two calls (valid)', async () => {
    const releases: (() => void)[] = [];
    let starts = 0;
    const join = joinNext(async () => {
      starts += 1;
      const own = starts;
      const turn = gate();
      releases.push(turn.open);
      await turn.wait;
      return own;
    });
    const first = join();
    const later = [join(), join(), join(), join()];
    await settle();
    expect(starts).toBe(1);
    releases[0]?.();
    await settle();
    expect(starts).toBe(2);
    releases[1]?.();
    expect(await first).toBe(1);
    expect(await Promise.all(later)).toStrictEqual([2, 2, 2, 2]);
  });

  it('[ZGV-02] a caller with nothing running starts a call at once, and the idle hook runs once each time the flights end (valid)', async () => {
    let starts = 0;
    let idles = 0;
    const join = joinNext(
      async () => {
        starts += 1;
        return Promise.resolve(starts);
      },
      () => {
        idles += 1;
      },
    );
    expect(await join()).toBe(1);
    expect(idles).toBe(1);
    expect(await join()).toBe(2);
    expect(idles).toBe(2);
    const both = await Promise.all([join(), join()]);
    expect(both).toStrictEqual([3, 4]);
    expect(idles).toBe(3);
  });

  it('[ZGV-03] a failure is the answer of the flight that had it only, and the callers that waited for the next flight get its clean answer (invalid)', async () => {
    let starts = 0;
    const flight = sharedOp('shared', () =>
      op<{ errors: GitError }>('maybe')(async (ctx) => {
        starts += 1;
        await Promise.resolve();
        return starts === 1 ? ctx.fail(failure('network down')) : 'fine';
      }),
    );
    const results = await Promise.all([run(flight()), run(flight()), run(flight())]);
    expect(
      results.map((result) => (result.kind === 'ok' ? result.value : result.kind)),
    ).toStrictEqual(['failure', 'fine', 'fine']);
    expect(starts).toBe(2);
  });

  it('[ZGV-04] a start that rejects rejects its caller, and the next call starts a new flight (exceptional)', async () => {
    let starts = 0;
    const join = joinNext(async () => {
      starts += 1;
      await Promise.resolve();
      if (starts === 1) return panic(new Error('lost'));
      return starts;
    });
    await expect(join()).rejects.toThrow('lost');
    expect(await join()).toBe(2);
  });

  it('[ZGV-05] two keys run side by side, two callers of one key share a flight, and a key that went idle starts fresh (valid)', async () => {
    const started: string[] = [];
    const gates: Gate[] = [];
    const flight = keyedOp('keyed', (key) => gatedOp(key, started, gates));
    const main = run(flight('main'));
    const other = run(flight('other'));
    const again = run(flight('main'));
    await settle();
    expect(started).toStrictEqual(['main', 'other']);
    gates[0]?.open();
    gates[1]?.open();
    await settle();
    expect(started).toStrictEqual(['main', 'other', 'main']);
    gates[2]?.open();
    const values = await Promise.all([main, other, again]);
    expect(values.map((value) => (value.kind === 'ok' ? value.value : value.kind))).toStrictEqual([
      'main',
      'other',
      'main',
    ]);
    const fresh = run(flight('main'));
    await settle();
    expect(started).toHaveLength(4);
    gates[3]?.open();
    expect((await fresh).kind).toBe('ok');
  });

  it('[ZGV-06] an op that throws ends as a panic for the caller and not as a git failure (exceptional)', async () => {
    const flight = sharedOp('shared', () =>
      op<{ errors: GitError }>('boom')(async () => {
        await Promise.resolve();
        return panic(new Error('boom'));
      }),
    );
    const result = await run(flight());
    expect(['ok', 'failure']).not.toContain(result.kind);
  });

  it('[ZGV-07] a settled failure value passes through a shared op unchanged (valid)', async () => {
    const flight = sharedOp('shared', () => async () => Promise.resolve(err(failure('same'))));
    const result = await run(flight());
    expect(result.kind === 'failure' ? result.error.message : result.kind).toBe('same');
    const good = sharedOp('shared', () => async () => Promise.resolve(ok('value')));
    const value = await run(good());
    expect(value.kind === 'ok' ? value.value : value.kind).toBe('value');
  });
});

interface Timed {
  readonly clock: { at: number };
  readonly releases: (() => void)[];
  readonly starts: () => number;
  readonly fresh: Fresh<number>;
}

function timed(at: (value: number) => number | undefined = () => undefined): Timed {
  const clock = { at: 1000 };
  const releases: (() => void)[] = [];
  const state = { starts: 0 };
  const fresh = joinFresh<number>({
    start: async () => {
      state.starts += 1;
      const own = state.starts;
      const turn = gate();
      releases.push(turn.open);
      await turn.wait;
      return own;
    },
    freshMs: 100,
    now: () => clock.at,
    at,
  });
  return { clock, releases, starts: () => state.starts, fresh };
}

describe('git fresh flights: unit tests generated from this BDD description: Given a call that many callers ask for and a fresh window, When a caller arrives, Then callers inside the window of a running call share that call (ZGV-08), a finished call with a moment answers callers inside the window with no new call and a call after the window starts again (ZGV-09), a stale mark ends the window and a caller during an older call waits for a new one (ZGV-10), a caller that arrives after the window of a running call waits for one next call (ZGV-11), a value with no moment is never kept (ZGV-12) and a key has its own fresh flight (ZGV-13)', () => {
  it('[ZGV-08] [regression] five callers inside the window of a running call share it, so five callers cost one call (valid)', async () => {
    const world = timed();
    const calls = [1, 2, 3, 4, 5].map(async () => world.fresh.join());
    await settle();
    expect(world.starts()).toBe(1);
    world.releases[0]?.();
    expect(await Promise.all(calls)).toStrictEqual([1, 1, 1, 1, 1]);
    expect(world.starts()).toBe(1);
  });

  it('[ZGV-09] a finished call answers a caller inside the window with no new call, peek shows it, and a caller at the end of the window starts a call (valid)', async () => {
    const world = timed(() => 1000);
    const first = world.fresh.join();
    world.releases[0]?.();
    expect(await first).toBe(1);
    world.clock.at = 1099;
    expect(await world.fresh.join()).toBe(1);
    expect(world.fresh.peek()).toBe(1);
    expect(world.starts()).toBe(1);
    world.clock.at = 1100;
    expect(world.fresh.peek()).toBeUndefined();
    const next = world.fresh.join();
    await settle();
    world.releases[1]?.();
    expect(await next).toBe(2);
  });

  it('[ZGV-10] a stale mark ends the window of a finished call, and a caller during a call that began before the mark gets a call that starts after it (valid)', async () => {
    const world = timed(() => 1000);
    const first = world.fresh.join();
    world.releases[0]?.();
    await first;
    world.fresh.stale();
    expect(world.fresh.peek()).toBeUndefined();
    const second = world.fresh.join();
    await settle();
    expect(world.starts()).toBe(2);
    world.fresh.stale();
    const third = world.fresh.join();
    await settle();
    expect(world.starts()).toBe(2);
    world.releases[1]?.();
    await settle();
    expect(world.starts()).toBe(3);
    world.releases[2]?.();
    expect(await Promise.all([second, third])).toStrictEqual([2, 3]);
    expect(world.fresh.peek()).toBe(3);
  });

  it('[ZGV-11] callers that arrive after the window of a running call share one next call (valid)', async () => {
    const world = timed();
    const first = world.fresh.join();
    world.clock.at = 1100;
    const later = [world.fresh.join(), world.fresh.join()];
    await settle();
    expect(world.starts()).toBe(1);
    world.releases[0]?.();
    await settle();
    expect(world.starts()).toBe(2);
    world.releases[1]?.();
    expect(await first).toBe(1);
    expect(await Promise.all(later)).toStrictEqual([2, 2]);
  });

  it('[ZGV-12] a failure of a fresh op is shared by the callers of its call, is not kept, and the next caller starts a clean call (invalid)', async () => {
    const state = { starts: 0 };
    const flight = freshOp(
      'fresh',
      () =>
        op<{ errors: GitError }>('maybe')(async (ctx) => {
          state.starts += 1;
          await Promise.resolve();
          return state.starts === 1 ? ctx.fail(failure('network down')) : 'fine';
        }),
      { freshMs: 100, now: () => 1000, at: () => 1000 },
    );
    const both = await Promise.all([run(flight.join()), run(flight.join())]);
    expect(both.map((result) => result.kind)).toStrictEqual(['failure', 'failure']);
    expect(flight.peek()).toBeUndefined();
    const next = await run(flight.join());
    expect(next.kind === 'ok' ? next.value : next.kind).toBe('fine');
    expect(flight.peek()).toBe('fine');
    await run(flight.join());
    expect(state.starts).toBe(2);
  });

  it('[ZGV-13] [regression] two callers of one key share one call, another key runs apart, a key that went idle starts again, and a stale mark sends a caller to a new call (valid)', async () => {
    const started: string[] = [];
    const gates: Gate[] = [];
    const flight = keyedFreshOp('keyed', (key) => gatedOp(key, started, gates), {
      freshMs: 100,
      now: () => 1000,
    });
    const calls = [run(flight.join('main')), run(flight.join('main')), run(flight.join('other'))];
    await settle();
    expect(started).toStrictEqual(['main', 'other']);
    gates[0]?.open();
    gates[1]?.open();
    expect((await Promise.all(calls)).map((result) => result.kind)).toStrictEqual([
      'ok',
      'ok',
      'ok',
    ]);
    const again = run(flight.join('main'));
    await settle();
    expect(started).toHaveLength(3);
    flight.stale();
    const after = run(flight.join('main'));
    await settle();
    expect(started).toHaveLength(3);
    gates[2]?.open();
    await settle();
    expect(started).toHaveLength(4);
    gates[3]?.open();
    expect((await Promise.all([again, after])).map((result) => result.kind)).toStrictEqual([
      'ok',
      'ok',
    ]);
  });
});
