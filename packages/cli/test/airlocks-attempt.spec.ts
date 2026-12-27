import { panic } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';

describe('airlocks/attempt: a core Result of one call', () => {
  it('[ACL-25] attempt gives a core Result: ok with the value, failure with the thrown value as error', async () => {
    const boom = new Error('boom');

    await expect(attempt(() => 7)).resolves.toStrictEqual({ kind: 'ok', value: 7 });
    await expect(attempt(async () => await Promise.resolve('text'))).resolves.toStrictEqual({
      kind: 'ok',
      value: 'text',
    });
    await expect(attempt(async () => await Promise.reject(boom))).resolves.toMatchObject({
      kind: 'failure',
      error: boom,
    });
  });

  it('[ACL-27] attempt keeps a thrown value that is not an Error as the failure error', async () => {
    await expect(attempt(() => panic('plain text'))).resolves.toMatchObject({
      kind: 'failure',
      error: 'plain text',
    });
    await expect(attempt(() => panic(undefined))).resolves.toMatchObject({
      kind: 'failure',
      error: undefined,
    });
  });

  it('[ACL-28] attempt turns a synchronous throw into a failure and never rejects', async () => {
    const pending = attempt(() => panic(new TypeError('sync')));

    await expect(pending).resolves.toMatchObject({ kind: 'failure' });
  });
});
