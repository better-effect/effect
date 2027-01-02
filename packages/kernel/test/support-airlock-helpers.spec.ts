import { describe, expect, it } from '@rstest/core';
import { deferred } from './support/deferred.ts';
import { thenableOf } from './support/thenable.ts';
import { rejectionOf } from './support/thrown-by.ts';

describe('kernel/support-airlock-helpers', () => {
  it('[new] awaiting thenableOf of a value gives that value', async () => {
    expect(await thenableOf(7)).toBe(7);
  });

  it('[new] awaiting thenableOf of undefined gives undefined', async () => {
    const value = await thenableOf<number | undefined>(undefined);
    expect(value).toBeUndefined();
  });

  it('[new] a thenable is no promise and has only a then key', () => {
    const thenable = thenableOf(1);
    expect(thenable).not.toBeInstanceOf(Promise);
    expect(Object.keys(thenable)).toStrictEqual(['then']);
  });

  it('[new] two awaits of the same thenable give the same value', async () => {
    const thenable = thenableOf({ id: 3 });
    const first = await thenable;
    const second = await thenable;
    expect(Object.is(first, second)).toBe(true);
  });

  it('[new] thenableOf of a rejected promise rejects with that very reason', async () => {
    const reason = { code: 9 };
    const pending = deferred<never>();
    pending.reject(reason);
    expect(await rejectionOf(thenableOf(pending.promise))).toBe(reason);
  });

  it('[new] thenableOf of an error instance hands the same instance back', async () => {
    const boom = new Error('boom');
    expect(Object.is(await thenableOf(boom), boom)).toBe(true);
  });
});
