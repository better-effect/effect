import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import type { Permit, Semaphore } from '../src/index.ts';
import { semaphore } from '../src/index.ts';

function release(permit: Permit): void {
  permit[Symbol.dispose]();
}

async function adopt(stack: DisposableStack, sem: Semaphore): Promise<void> {
  stack.use(await sem.acquire());
}

async function disposeLater(stack: DisposableStack): Promise<void> {
  await flush();
  stack.dispose();
}

async function countsAround(capacity: number, permits: number): Promise<readonly number[]> {
  const sem = semaphore(capacity);
  const body = async (): Promise<readonly number[]> => {
    using permit = await sem.acquire({ permits });
    return [permit.permits, sem.available];
  };
  const inside = await body();
  return [...inside, sem.available];
}

describe('sync/semaphore-holders', () => {
  it('[B-TxSemaphore-coreconc05-04] available follows each permit taken and returned', async () => {
    const three = semaphore(3);
    const one = await three.acquire();
    expect(three.available).toBe(2);
    release(one);
    expect(three.available).toBe(3);
    const five = semaphore(5);
    const triple = await five.acquire({ permits: 3 });
    expect(five.available).toBe(2);
    release(triple);
    expect(five.available).toBe(5);
    const first = await five.acquire();
    const second = await five.acquire();
    release(first);
    expect(five.available).toBe(4);
    release(second);
    expect(five.available).toBe(5);
  });

  it('[B-TxSemaphore-coreconc05-06] the block sees its permits taken and passes its value on', async () => {
    expect(await countsAround(2, 1)).toStrictEqual([1, 1, 2]);
    expect(await countsAround(5, 3)).toStrictEqual([3, 2, 5]);
    expect(await countsAround(3, 1)).toStrictEqual([1, 2, 3]);
  });

  it('[B-TxSemaphore-coreconc05-08] aborted waiters end before the holder releases', async () => {
    const sem = semaphore(2);
    const held = await sem.acquire({ permits: 2 });
    const controller = abortController();
    const { signal } = controller;
    const entered: number[] = [];
    const block = async (): Promise<void> => {
      using permit = await sem.acquire({ signal });
      entered.push(permit.permits);
    };
    const waits = Promise.allSettled([sem.acquire({ permits: 2, signal }), block()]);
    const reason = new Error('stop');
    controller.abort(reason);
    const rejected = { status: 'rejected', reason };
    expect(await waits).toStrictEqual([rejected, rejected]);
    expect([entered, sem.available]).toStrictEqual([[], 0]);
    release(held);
    expect(sem.available).toBe(2);
  });

  it('[B-TxSemaphore-coreconc05-09] three holders run together and give every permit back', async () => {
    const sem = semaphore(3);
    const seen: number[] = [];
    const hold = async (value: number): Promise<number> => {
      using permit = await sem.acquire();
      await flush();
      seen.push(sem.available);
      return value * permit.permits;
    };
    expect(await Promise.all([hold(1), hold(2), hold(3)])).toStrictEqual([1, 2, 3]);
    expect([seen[0], sem.available]).toStrictEqual([0, 3]);
  });

  it('[B-TxReentrantLock-coreconc05-12] another task can release a permit that a finished task took', async () => {
    const sem = semaphore(2);
    using outer = new DisposableStack();
    await adopt(outer, sem);
    expect(sem.available).toBe(1);
    await disposeLater(outer);
    expect(sem.available).toBe(2);
  });
});
