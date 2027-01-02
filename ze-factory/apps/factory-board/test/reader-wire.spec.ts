import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { wireOf } from '../src/reader/wire.ts';

const ROOT = 'https://api.github.com';

describe('factory board reader wire', () => {
  it('[FBR-33] [regression] a fetch or a json that throws before it returns a promise rejects the send, and is answered neither as a network failure nor as a bad answer (exceptional)', async () => {
    const bug = new TypeError('a bug before the promise');
    const broken = (): never => panic(bug);
    const unsent = wireOf({ fetch: broken, now: () => 0, apiRoot: ROOT }, 0, undefined);
    await expect(unsent.send(`${ROOT}/x`, {})).rejects.toBe(bug);
    const response = { status: 200, headers: { get: () => null }, json: broken };
    const fetch = async () => Promise.resolve(response);
    const unread = wireOf({ fetch, now: () => 0, apiRoot: ROOT }, 0, undefined);
    await expect(unread.send(`${ROOT}/x`, {})).rejects.toBe(bug);
  });
});
