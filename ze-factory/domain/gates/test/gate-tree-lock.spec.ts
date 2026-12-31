import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { firstFound } from '../src/gate-lanes.ts';
import { treeLock } from '../src/gate-tree-lock.ts';

const TURNS = 20;

async function turns(): Promise<void> {
  for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
}

function bench() {
  const lock = treeLock();
  const open = new Set<string>();
  const seen: string[] = [];
  const work = (name: string): Op<string> =>
    op('locked-work')(async () => {
      open.add(name);
      seen.push([...open].join('+'));
      await turns();
      open.delete(name);
      return name;
    });
  return { lock, seen, work };
}

describe('the lock of the tree: unit tests generated from this BDD description: Given gate commands that write one worktree, When they ask for the tree, Then works with no party hold it one at a time in the order in which they asked (GTL-01), works of one party hold it together (GTL-02), a work of another party waits for the last of them, and a later work of the first party does not pass it (GTL-03), and a work that ends with a defect or is stopped leaves the tree (GTL-04)', () => {
  it('[GTL-01] works with no party run one after the other, in the order in which they asked (valid)', async () => {
    const { lock, seen, work } = bench();
    await Promise.all(['a', 'b', 'c'].map(async (name) => run(lock.run(work(name)))));
    expect(seen).toStrictEqual(['a', 'b', 'c']);
  });

  it('[GTL-02] works of one party hold the tree together (valid)', async () => {
    const { lock, seen, work } = bench();
    const done = await Promise.all(
      ['a', 'b'].map(async (name) => run(lock.run(work(name), 'lint'))),
    );
    expect(seen).toStrictEqual(['a', 'a+b']);
    expect(done).toMatchObject([{ value: 'a' }, { value: 'b' }]);
  });

  it('[GTL-03] a work of another party waits, and a later work of the first party does not go before it (invalid)', async () => {
    const { lock, seen, work } = bench();
    await Promise.all([
      run(lock.run(work('a'), 'lint')),
      run(lock.run(work('b'), 'lint')),
      run(lock.run(work('x'))),
      run(lock.run(work('c'), 'lint')),
    ]);
    expect(seen).toStrictEqual(['a', 'a+b', 'x', 'c']);
  });

  it('[GTL-04] a defect and a stop leave the tree for the next work, and a stopped work that waited never starts (exceptional)', async () => {
    const { lock, seen, work } = bench();
    const broken = op('broken')(async (): Promise<string> => Promise.reject(new Error('a defect')));
    const other = op('other')(async () => Promise.resolve('other'));
    const held = run(lock.run(work('held')));
    const cut = run(firstFound([lock.run(work('cut')), other]));
    const failed = run(lock.run(broken));
    const last = run(lock.run(work('last'), 'lint'));
    expect(await held).toMatchObject({ kind: 'ok', value: 'held' });
    expect(await cut).toMatchObject({ kind: 'ok', value: 'other' });
    expect((await failed).kind).toBe('defect');
    expect(await last).toMatchObject({ kind: 'ok', value: 'last' });
    expect(seen).toStrictEqual(['held', 'last']);
  });
});
