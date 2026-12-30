import { describe, expect, it } from '@rstest/core';
import { SHARE_MS, needOf, scanShare } from '../src/scan-share.ts';
import type { ScanAnswer } from '../src/scan-share.ts';

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 11, 22, 10);

function counter(): { readonly start: () => Promise<ScanAnswer>; readonly count: () => number } {
  let count = 0;
  return {
    start: async () => {
      count += 1;
      return Promise.resolve({ kind: 'ok', stdout: String(count) });
    },
    count: () => count,
  };
}

describe('scan share: unit tests generated from this BDD description: Given the telemetry reader calls that ask for a scan of the log files, When the calls come within five seconds, Then a scan that covers the window and began after the need is shared (SSH-01), a scan that began too early, covers too little or is older than five seconds is not shared (SSH-02, SSH-03), and the need takes the latest end of the runs (SSH-04)', () => {
  it('[SSH-01] a second call that needs no more window shares the first answer (valid)', async () => {
    const found = counter();
    const share = scanShare();
    const first = await share.answer(needOf(T0, T0 - 10 * MINUTE, []), T0, found.start);
    const second = await share.answer(
      needOf(T0 + 1000, T0 + 1000 - 10 * MINUTE, []),
      T0 + 1000,
      found.start,
    );
    expect(found.count()).toBe(1);
    expect(second).toStrictEqual(first);
  });

  it('[SSH-02] a call that needs an older window, and a call that needs a scan after its end, start new scans (invalid)', async () => {
    const found = counter();
    const share = scanShare();
    await share.answer(needOf(T0, T0 - 10 * MINUTE, []), T0, found.start);
    await share.answer(needOf(T0, T0 - 60 * MINUTE, []), T0, found.start);
    expect(found.count()).toBe(2);
    await share.answer(
      needOf(T0 + 2000, T0 + 2000 - 60 * MINUTE, [T0 + 1000]),
      T0 + 2000,
      found.start,
    );
    expect(found.count()).toBe(3);
  });

  it('[SSH-03] a scan that is older than five seconds is not shared, and one at exactly five seconds is (exceptional)', async () => {
    const found = counter();
    const share = scanShare();
    await share.answer(needOf(T0, T0 - MINUTE, []), T0, found.start);
    await share.answer(
      needOf(T0 + SHARE_MS, T0 + SHARE_MS - MINUTE, []),
      T0 + SHARE_MS,
      found.start,
    );
    expect(found.count()).toBe(1);
    await share.answer(
      needOf(T0 + SHARE_MS + 1, T0 + SHARE_MS + 1 - MINUTE, []),
      T0 + SHARE_MS + 1,
      found.start,
    );
    expect(found.count()).toBe(2);
  });

  it('[SSH-04] the need is the later of five seconds ago and the latest end, and an unknown end counts for nothing (valid, exceptional)', () => {
    expect(needOf(T0, 5, [undefined, undefined]).after).toBe(T0 - SHARE_MS);
    expect(needOf(T0, 5, [T0 - 1000, undefined, T0 - 2000]).after).toBe(T0 - 1000);
    expect(needOf(T0, 5, [T0 - 60_000]).after).toBe(T0 - SHARE_MS);
  });
});
