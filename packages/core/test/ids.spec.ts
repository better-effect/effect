import { describe, expect, it, rs } from '@rstest/core';
import { cryptoIds } from '../src/index.ts';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PLATFORM_UUID = '11111111-2222-4333-8444-555555555555';

describe('core/ids', () => {
  it('[IDS-01] cryptoIds makes a new v4 UUID on each call', () => {
    const first = cryptoIds.randomUUID();
    const second = cryptoIds.randomUUID();
    expect(first).toMatch(UUID_V4);
    expect(second).toMatch(UUID_V4);
    expect(second).not.toBe(first);
  });

  it('[IDS-02] cryptoIds returns exactly the asked number of bytes, also above the platform quota', () => {
    for (const length of [16, 0, 70_000]) {
      const bytes = cryptoIds.randomBytes(length);
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(bytes).toHaveLength(length);
    }
  });

  it('[IDS-03] cryptoIds reads the platform crypto when a method is called', () => {
    const platform = rs.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(PLATFORM_UUID);
    try {
      expect(cryptoIds.randomUUID()).toBe(PLATFORM_UUID);
      expect(platform).toHaveBeenCalledTimes(1);
    } finally {
      platform.mockRestore();
    }
  });

  it('[IDS-04] cryptoIds fills all bytes with new random values, also above the platform quota', () => {
    const first = cryptoIds.randomBytes(70_000);
    const second = cryptoIds.randomBytes(70_000);
    expect([...second.subarray(0, 16)]).not.toStrictEqual([...first.subarray(0, 16)]);
    expect([...second.subarray(-16)]).not.toStrictEqual([...first.subarray(-16)]);
  });
});
