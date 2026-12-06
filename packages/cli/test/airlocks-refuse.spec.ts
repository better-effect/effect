import { describe, expect, it } from '@rstest/core';
import { refuse, rethrow } from '../src/airlocks/refuse.ts';

async function thrownBy(call: () => never): Promise<never> {
  return await Promise.resolve(call());
}

describe('cli/airlocks-refuse', () => {
  it('[regression] refuse throws the failure it is given as the same object', async () => {
    const failure = new Error('refused');

    await expect(thrownBy(() => refuse(failure))).rejects.toBe(failure);
  });

  it.each([
    ['an Error', new Error('caught')],
    ['a string', 'boom'],
    ['undefined', undefined],
    ['a plain object', { code: 'EACCES' }],
  ])('[new] rethrow throws %s as the same value', async (_kind, value) => {
    await expect(thrownBy(() => rethrow(value))).rejects.toBe(value);
  });
});
