import { describe, expect, it } from '@rstest/core';
import { timeout } from '@better-effect/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { oneFirst } from '../src/first-scan.ts';

interface Rig {
  readonly ask: (key: number) => Op<number, TrackerError>;
  readonly reads: number[];
  readonly known: Set<number>;
  readonly open: () => void;
}

const LIMITED = new TrackerError({
  message: 'gh: rate limit',
  class: 'rate-limited',
  status: 403,
  write: false,
});

function rigOf(end: 'ok' | 'fail' | 'defect' = 'ok'): Rig {
  const gate = Promise.withResolvers<undefined>();
  const reads: number[] = [];
  const known = new Set<number>();
  const ask = oneFirst<number>({
    known: (key) => known.has(key),
    read: (key) =>
      op<{ errors: TrackerError }>('fake-read')(async (ctx) => {
        reads.push(key);
        const mine = reads.length;
        await gate.promise;
        if (mine === 1 && end === 'fail') return ctx.fail(LIMITED);
        if (mine === 1 && end === 'defect') return panic(new Error('broken'));
        known.add(key);
        return mine;
      }),
  });
  return {
    ask,
    reads,
    known,
    open: () => {
      gate.resolve(undefined);
    },
  };
}

const settled = async (): Promise<void> => {
  await run(op('pause')(async (ctx) => ctx.sleep(5)));
};

describe('one first scan: unit tests generated from this BDD description: Given a read that is expensive the first time and cheap once it is known, When many callers ask at the same time, Then one of them makes the first read, the others wait and then read with what it left, a failure of it fails the ones that waited, and a caller that is aborted or breaks leaves the first read to the next caller', () => {
  it('[ADFS-04] five callers at one time make one first read, and the other four read only after it (valid)', async () => {
    const rig = rigOf();
    const all = Promise.all(Array.from({ length: 5 }, async () => run(rig.ask(7))));
    await settled();
    expect(rig.reads).toStrictEqual([7]);
    rig.open();
    expect((await all).map((each) => each.kind)).toStrictEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(rig.reads).toHaveLength(5);
  });

  it('[ADFS-01] a failed first read fails each caller that waited with no read of its own, and a later caller reads again (invalid)', async () => {
    const rig = rigOf('fail');
    const all = Promise.all(Array.from({ length: 3 }, async () => run(rig.ask(7))));
    await settled();
    rig.open();
    expect((await all).map((each) => each.kind)).toStrictEqual(['failure', 'failure', 'failure']);
    expect(rig.reads).toHaveLength(1);
    expect(await run(rig.ask(7))).toMatchObject({ kind: 'ok', value: 2 });
  });

  it('[ADFS-02] an aborted first caller and a first caller that breaks leave the read to the next one (exceptional)', async () => {
    let reads = 0;
    const known = new Set<number>();
    const ask = oneFirst<number>({
      known: (key) => known.has(key),
      read: (key) =>
        op('slow-first')(async (ctx) => {
          reads += 1;
          if (reads === 1) await ctx.sleep(60_000);
          known.add(key);
          return reads;
        }),
    });
    const first = run(timeout(ask(7), 2000));
    await settled();
    const second = run(ask(7));
    await settled();
    expect(reads).toBe(1);
    expect((await first).kind).toBe('failure');
    expect(await second).toMatchObject({ kind: 'ok', value: 2 });
    const broken = rigOf('defect');
    const both = Promise.all([run(broken.ask(7)), run(broken.ask(7))]);
    await settled();
    broken.open();
    expect((await both).map((each) => each.kind)).toStrictEqual(['defect', 'ok']);
  });

  it('[ADFS-03] two keys do not wait for each other (valid)', async () => {
    const rig = rigOf();
    const both = Promise.all([run(rig.ask(7)), run(rig.ask(8))]);
    await settled();
    expect(rig.reads).toStrictEqual([7, 8]);
    rig.open();
    await both;
  });
});
