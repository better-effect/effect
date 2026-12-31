import { describe, expect, it } from '@rstest/core';
import { err, ok, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import { joinNext, keyedOp, sharedOp } from '../src/git-flight.ts';

interface Gate {
  readonly wait: Promise<undefined>;
  readonly open: () => void;
}

function gate(): Gate {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  return {
    wait: promise,
    open: () => {
      resolve(undefined);
    },
  };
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

async function mostFlightsAtOnce(firstRejects: boolean): Promise<number> {
  const gates: Gate[] = [];
  let starts = 0;
  let active = 0;
  let most = 0;
  const join = joinNext(async () => {
    starts += 1;
    active += 1;
    most = Math.max(most, active);
    const own = starts;
    const turn = gate();
    gates.push(turn);
    await turn.wait;
    active -= 1;
    return firstRejects && own === 1 ? panic(new Error('lost')) : own;
  });
  const again: Promise<number>[] = [];
  const asksAgain = async (): Promise<number> => {
    try {
      return await join();
    } finally {
      again.push(join());
    }
  };
  const first = run(op('first')(asksAgain));
  const queued = join();
  for (let round = 0; round < 4; round += 1) {
    await settle();
    for (const each of gates) each.open();
  }
  await settle();
  await Promise.all([first, queued, ...again]);
  return most;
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

  it('[ZGV-08] [regression] a direct caller that gets its answer and asks again at once starts no flight beside the queued one, also when the first flight rejects (valid and exceptional)', async () => {
    expect(await mostFlightsAtOnce(false)).toBe(1);
    expect(await mostFlightsAtOnce(true)).toBe(1);
  });
});
