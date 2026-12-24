import { describe, expect, it } from '@rstest/core';
import { snapshotCache } from '../src/server/snapshot-cache.ts';

const KEEP_MS = 120_000;
const FAILED_MS = 15_000;

interface Rig {
  readonly read: () => Promise<string | undefined>;
  readonly loads: () => number;
  readonly clock: { now: number };
}

function rigOf(
  answer: (index: number) => Promise<string | undefined>,
  times: { readonly keepMs: number; readonly failedMs: number } = {
    keepMs: KEEP_MS,
    failedMs: FAILED_MS,
  },
): Rig {
  const clock = { now: 1_000_000 };
  let loads = 0;
  const load = async (): Promise<string | undefined> => {
    const index = loads;
    loads += 1;
    return answer(index);
  };
  return {
    read: snapshotCache(load, { now: () => clock.now, ...times }),
    loads: () => loads,
    clock,
  };
}

describe('factory board snapshot cache: unit tests generated from this BDD description: Given a loader that answers a snapshot, nothing or an error, an input clock, a keep time and a failed time, When the snapshot is read again and again, Then a good snapshot is loaded once and kept for the keep time and then loaded again (FBC-01); an answer of nothing is kept only for the failed time, so the next read after it loads again, and it never keeps longer than the keep time (FBC-02); an error is thrown to the reader and is kept only for the failed time (FBC-03); a late failed answer of an old load does not shorten the time of a newer good load (FBC-04)', () => {
  it('[FBC-01] a good snapshot is loaded once for all reads inside the keep time, and is loaded again when the keep time has passed (valid)', async () => {
    const rig = rigOf(async (index) => Promise.resolve(`snapshot ${String(index)}`));
    expect(await rig.read()).toBe('snapshot 0');
    rig.clock.now += KEEP_MS - 1;
    expect(await rig.read()).toBe('snapshot 0');
    expect(rig.loads()).toBe(1);
    rig.clock.now += 1;
    expect(await rig.read()).toBe('snapshot 1');
    expect(rig.loads()).toBe(2);
  });

  it('[FBC-02] an answer of nothing is kept for the failed time only, the next read after it loads again and a good answer is kept for the full keep time, and a failed time above the keep time changes nothing (invalid and exceptional)', async () => {
    const rig = rigOf(async (index) => Promise.resolve(index === 0 ? undefined : 'good'));
    expect(await rig.read()).toBeUndefined();
    rig.clock.now += FAILED_MS - 1;
    expect(await rig.read()).toBeUndefined();
    expect(rig.loads()).toBe(1);
    rig.clock.now += 1;
    expect(await rig.read()).toBe('good');
    expect(rig.loads()).toBe(2);
    rig.clock.now += KEEP_MS - 1;
    expect(await rig.read()).toBe('good');
    expect(rig.loads()).toBe(2);
    const long = rigOf(async () => Promise.resolve(undefined), {
      keepMs: 10_000,
      failedMs: 60_000,
    });
    expect(await long.read()).toBeUndefined();
    long.clock.now += 10_000;
    expect(await long.read()).toBeUndefined();
    expect(long.loads()).toBe(2);
  });

  it('[FBC-03] a load that throws gives the error to every reader inside the failed time and is loaded again after it, and a good answer after it is kept (invalid and exceptional)', async () => {
    const rig = rigOf(async (index) =>
      index === 0 ? Promise.reject(new Error('gh down')) : Promise.resolve('good'),
    );
    await expect(rig.read()).rejects.toThrow('gh down');
    rig.clock.now += FAILED_MS - 1;
    await expect(rig.read()).rejects.toThrow('gh down');
    expect(rig.loads()).toBe(1);
    rig.clock.now += 1;
    expect(await rig.read()).toBe('good');
    rig.clock.now += KEEP_MS - 1;
    expect(await rig.read()).toBe('good');
    expect(rig.loads()).toBe(2);
  });

  it('[FBC-04] a failed answer of an old load that ends after a newer load started does not shorten the time of the newer good load (exceptional)', async () => {
    let finish: (value: string | undefined) => void = () => undefined;
    const slow = new Promise<string | undefined>((resolve) => {
      finish = resolve;
    });
    const rig = rigOf(async (index) => (index === 0 ? slow : Promise.resolve('newer')));
    const old = rig.read();
    rig.clock.now += KEEP_MS;
    expect(await rig.read()).toBe('newer');
    finish(undefined);
    expect(await old).toBeUndefined();
    rig.clock.now += FAILED_MS + 1;
    expect(await rig.read()).toBe('newer');
    expect(rig.loads()).toBe(2);
  });
});
