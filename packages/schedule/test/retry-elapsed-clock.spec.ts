import { run } from '@better-effect/core';
import type { Clock } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it, rs } from '@rstest/core';
import { retry } from '../src/index.ts';
import { driven, failWith, flush, scripted } from './support/ops.ts';
import { fail } from './support/retry.ts';
import type { Fail, Seen } from './support/retry.ts';

const HOUR_MS = 3_600_000;

describe('schedule/retry elapsed time', () => {
  it('[REL-01] elapsed follows the monotonic reading when the wall clock is set back', async () => {
    const clock = fakeClock({ now: 1000 });
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const records: Seen[] = [];
    const pending = run(
      retry(s.op, {
        times: 2,
        policy: (info) => {
          records.push(info);
          return info.attempt === 1 ? 100 : undefined;
        },
      }),
      {},
      { clock },
    );
    await flush();
    await clock.set(940);
    await clock.advance(160);
    expect(await pending).toEqual({ kind: 'failure', error: fail(2) });
    expect(records.map((info) => info.elapsed)).toEqual([0, 160]);
    expect(records.map((info) => info.startedAt)).toEqual([1000, 1000]);
  });

  it('[REL-02] [regression] a clock with no monotonic reading gives elapsed from now', async () => {
    let wall = 100;
    const clock: Clock = {
      now: () => wall,
      sleep: async (ms) => {
        wall += ms;
        await Promise.resolve();
      },
    };
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const records: Seen[] = [];
    const policy = (info: Seen): number => {
      records.push(info);
      return 50;
    };
    expect(await run(retry(s.op, { times: 2, policy }), {}, { clock })).toEqual({
      kind: 'failure',
      error: fail(3),
    });
    expect(records.map((info) => info.elapsed)).toEqual([0, 50]);
  });

  it('[REL-03] with no clock a wall clock that jumps back does not turn elapsed negative', async () => {
    let wall = 2 * HOUR_MS;
    const spy = rs.spyOn(Date, 'now').mockImplementation(() => wall);
    try {
      const s = scripted<never, Fail>((attempt) => {
        if (attempt === 1) wall -= HOUR_MS;
        return failWith(fail(attempt));
      });
      const records: Seen[] = [];
      const policy = (info: Seen): number => {
        records.push(info);
        return 0;
      };
      expect(await run(retry(s.op, { times: 1, policy }))).toEqual({
        kind: 'failure',
        error: fail(2),
      });
      expect(records).toHaveLength(1);
      expect(records[0]?.elapsed).toBeGreaterThanOrEqual(0);
      expect(records[0]?.elapsed).toBeLessThanOrEqual(1000);
    } finally {
      spy.mockRestore();
    }
  });

  it('[REL-04] an elapsed limit still stops the run after the wall clock is set back', async () => {
    const clock = fakeClock({ now: 600_000 });
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const pending = run(
      retry(s.op, { times: 10, policy: (info) => (info.elapsed <= 1000 ? 500 : undefined) }),
      {},
      { clock },
    );
    await flush();
    await clock.set(0);
    await clock.advance(600_500);
    await driven(clock, pending, 500);
    expect(s.runs()).toBe(2);
  });
});
