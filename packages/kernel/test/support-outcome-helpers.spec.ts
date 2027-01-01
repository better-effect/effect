import { describe, expect, it } from '@rstest/core';
import { run } from '../src/run.ts';
import { abortController } from './support/abort-controller.ts';
import { classifiedBy } from './support/classified-by.ts';
import { deferred } from './support/deferred.ts';
import { defectOf, throwNow } from './support/ops.ts';
import { rejectionOf, thrownBy } from './support/thrown-by.ts';

async function rejecting(reason: unknown): Promise<never> {
  const pending = deferred<never>();
  pending.reject(reason);
  return pending.promise;
}

describe('kernel/support-outcome-helpers', () => {
  it('[new] thrownBy returns the very value a thunk throws', async () => {
    const boom = new Error('boom');
    expect(await thrownBy(() => throwNow(boom))).toBe(boom);
  });

  it('[new] thrownBy returns a thrown undefined and a thrown plain object as they are', async () => {
    const plain = { code: 7 };
    expect(await thrownBy(() => throwNow(undefined))).toBeUndefined();
    expect(await thrownBy(() => throwNow(plain))).toBe(plain);
  });

  it('[new] thrownBy rejects when the thunk does not throw', async () => {
    await expect(thrownBy(() => 1)).rejects.toThrow('expected a defect outcome, got ok');
  });

  it('[new] rejectionOf returns the reason of a rejected promise', async () => {
    const reason = { why: 'no' };
    expect(await rejectionOf(rejecting(reason))).toBe(reason);
  });

  it('[new] rejectionOf returns a rejection with an undefined reason', async () => {
    expect(await rejectionOf(rejecting(undefined))).toBeUndefined();
  });

  it('[new] rejectionOf rejects when the promise resolves', async () => {
    await expect(rejectionOf(Promise.resolve(1))).rejects.toThrow(
      'expected a defect outcome, got ok',
    );
  });

  it('[new] classifiedBy runs a call that returns to the ok ending', async () => {
    expect(await run(classifiedBy(String, () => 5))).toStrictEqual({ kind: 'ok', value: 5 });
  });

  it('[new] classifiedBy turns a throw of the call into the classifier value as the failure', async () => {
    const thrown = new Error('raw');
    const outcome = await run(
      classifiedBy(
        (value) => ({ wrapped: value }),
        () => throwNow(thrown),
      ),
    );
    expect(outcome).toStrictEqual({ kind: 'failure', error: { wrapped: thrown } });
  });

  it('[new] classifiedBy turns a rejection of the call into the classifier value as the failure', async () => {
    const outcome = await run(
      classifiedBy(
        (value) => ({ wrapped: value }),
        async () => rejecting('r'),
      ),
    );
    expect(outcome).toStrictEqual({ kind: 'failure', error: { wrapped: 'r' } });
  });

  it('[new] classifiedBy ends in a defect with the thrown value when the classifier throws', async () => {
    const broken = new Error('classifier');
    const outcome = await run(
      classifiedBy(
        () => throwNow(broken),
        async () => rejecting('r'),
      ),
    );
    expect(defectOf(outcome)).toBe(broken);
  });

  it('[new] abortController gives a new controller on every call', () => {
    expect(abortController()).not.toBe(abortController());
  });

  it('[new] abortController gives a signal that is not aborted', () => {
    expect(abortController().signal.aborted).toBe(false);
  });

  it('[new] abortController aborts only the controller that was aborted, with its reason', () => {
    const first = abortController();
    const second = abortController();
    const reason = { why: 'stop' };
    first.abort(reason);
    expect(first.signal.aborted).toBe(true);
    expect(first.signal.reason).toBe(reason);
    expect(second.signal.aborted).toBe(false);
  });
});
