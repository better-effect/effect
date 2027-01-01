import { describe, it, expect } from '@rstest/core';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { silentMachinesOf } from '../src/silent-machines.ts';
import { at, ago, start, when } from './support/queue-world.ts';
const check = (...notes: ReturnType<typeof start>[]) => silentMachinesOf(notes, SAMPLE_TIME);
const end = (reason: string, id = 1) =>
  when(
    5,
    1,
    `CONTRIBUTE END ${ago(1)} start=octo/mac@${String(id)} login=octo machine=mac reason=${reason} runs=0 outcomes=none live-claims=none`,
  );
describe('silent machines', () => {
  it('[QSM-01] shows a silent runner beside a fresh one', () => {
    expect(check(start(3, 'mac', ago(2)), start(1, 'fresh', ago(0)))).toEqual([
      { machine: 'octo/mac', since: at(2) },
    ]);
  });
  it('[QSM-02] a newer start supersedes the old one in both orders', () => {
    const fresh = start(0, 'mac', ago(0), 2);
    expect(check(start(3), fresh)).toEqual([]);
    expect(check(fresh, start(3))).toEqual([]);
  });
  it('[QSM-03] a crash or an end of an old start leaves the machine visible', () => {
    for (const reason of ['drain', 'now', 'once', 'cap', 'breaker', 'error', 'no-slot'])
      expect(check(start(3), end(reason))).toEqual([]);
    expect(check(start(3), end('crash'))).toHaveLength(1);
    expect(check(start(3), end('now', 2))).toHaveLength(1);
  });
  it('[QSM-04] falls back to start if a beat is absent, invalid or earlier', () => {
    for (const beat of ['', 'bad', ago(4)])
      expect(check(start(2, 'mac', beat))[0]?.since).toBe(at(2));
  });
  it('[QSM-05] respects the 30 minute and seven day boundaries', () => {
    expect(check(start(0.5))).toEqual([]);
    expect(check(start(31 / 60))).toHaveLength(1);
    expect(check(start(167))).toHaveLength(1);
    expect(check(start(168))).toEqual([]);
  });
  it('[QSM-06] untrusted start and end comments do not count', () => {
    expect(check({ ...start(3), trusted: false })).toEqual([]);
    expect(check(start(3), { ...end('now'), trusted: false })).toHaveLength(1);
  });
  it('[QSM-07] oldest silent sign first', () => {
    expect(check(start(1), start(4, 'older')).map((m) => m.machine)).toEqual([
      'octo/older',
      'octo/mac',
    ]);
  });
});
