import { DEFAULT_CLOCK } from '@better-effect/core';
import type { Clock, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { HOUR, MINUTE, id } from './support/memo-fixtures.ts';
import { always, blow, call, flush, loader, succeed, throwNow } from './support/ops.ts';

const FIVE_MINUTES = 5 * MINUTE;
const LOAD_MS = 100;
const SHORT_TTL_MS = 20;
const REAL_WAIT_MS = 40;

const IN_FLIGHT_MODES = [
  { inFlight: 'share', loadsForTwoWaiters: 1 },
  { inFlight: 'separate', loadsForTwoWaiters: 2 },
] as const;

function breakableClock() {
  const boom = new Error('the clock is broken');
  const time = fakeClock();
  let broken = false;
  const clock: Clock = {
    now: () => (broken ? throwNow(boom) : time.now()),
    sleep: time.sleep,
  };
  return {
    boom,
    clock,
    breakReads: (): void => {
      broken = true;
    },
    repair: (): void => {
      broken = false;
    },
  };
}

function defectOf(outcome: Result<unknown, unknown>): unknown {
  return outcome.kind === 'defect' ? outcome.defect : undefined;
}

describe('cache/memo clock', () => {
  it('[MCL-01] the ttl is measured on the clock of the memo, with no run clock @DL-230', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(1)));
    const m = memo(l.factory, { key: id, ttl: FIVE_MINUTES, clock });
    await call(m('k'));
    await clock.advance(FIVE_MINUTES - 1);
    await call(m('k'));
    expect(l.loads).toHaveLength(1);
    await clock.advance(1);
    await call(m('k'));
    expect(l.loads).toHaveLength(2);
  });

  it('[MCL-02] the clock of a run does not move expiry and the clock of the memo does @DL-230', async () => {
    for (const { inFlight } of IN_FLIGHT_MODES) {
      const clock = fakeClock();
      const runClock = fakeClock();
      const l = loader<string, number, never>(always(succeed(1)));
      const m = memo(l.factory, { key: id, ttl: MINUTE, clock, inFlight });
      await call(m('k'), { clock: runClock });
      await runClock.advance(HOUR);
      await call(m('k'), { clock: runClock });
      expect(l.loads).toHaveLength(1);
      await clock.advance(MINUTE);
      await call(m('k'), { clock: runClock });
      expect(l.loads).toHaveLength(2);
    }
  });

  it('[MCL-03] a load sleeps on the clock of its run while the clock of the memo stands still @DL-230', async () => {
    const clock = fakeClock();
    const runClock = fakeClock();
    const l = loader<string, number, never>(always(succeed(5, LOAD_MS)));
    const m = memo(l.factory, { key: id, ttl: MINUTE, clock });
    const first = call(m('k'), { clock: runClock });
    await flush();
    expect(runClock.pending()).toStrictEqual([LOAD_MS]);
    expect(clock.pending()).toStrictEqual([]);
    await runClock.advance(LOAD_MS);
    expect(await first).toStrictEqual({ kind: 'ok', value: 5 });
  });

  it('[MCL-04] with no clock option a run clock expires nothing and real time expires an entry @DL-230', async () => {
    const runClock = fakeClock();
    const long = loader<string, number, never>(always(succeed(1)));
    const kept = memo(long.factory, { key: id, ttl: MINUTE });
    await call(kept('k'), { clock: runClock });
    await runClock.advance(2 * HOUR);
    await call(kept('k'), { clock: runClock });
    expect(long.loads).toHaveLength(1);

    const short = loader<string, number, never>(always(succeed(1)));
    const expiring = memo(short.factory, { key: id, ttl: SHORT_TTL_MS });
    await call(expiring('k'));
    await DEFAULT_CLOCK.sleep(REAL_WAIT_MS);
    await call(expiring('k'));
    expect(short.loads).toHaveLength(2);
  });

  it('[MCL-05] setting the clock of the memo forward moves expiry @DL-230', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(1)));
    const m = memo(l.factory, { key: id, ttl: MINUTE, clock });
    await call(m('k'));
    await clock.setTime(MINUTE - 1);
    await call(m('k'));
    expect(l.loads).toHaveLength(1);
    await clock.setTime(MINUTE);
    await call(m('k'));
    expect(l.loads).toHaveLength(2);
  });

  it('[MCL-06] expiry reads monotonic when the clock has it and now when it does not @DL-230', async () => {
    let wall = 0;
    let steady = 0;
    const both: Clock = {
      now: () => wall,
      monotonic: () => steady,
      sleep: DEFAULT_CLOCK.sleep,
    };
    const steadyLoads = loader<string, number, never>(always(succeed(1)));
    const onSteady = memo(steadyLoads.factory, { key: id, ttl: MINUTE, clock: both });
    await call(onSteady('k'));
    wall = HOUR;
    await call(onSteady('k'));
    expect(steadyLoads.loads).toHaveLength(1);
    steady = MINUTE;
    await call(onSteady('k'));
    expect(steadyLoads.loads).toHaveLength(2);

    const wallOnly: Clock = { now: () => wall, sleep: DEFAULT_CLOCK.sleep };
    const wallLoads = loader<string, number, never>(always(succeed(1)));
    const onWall = memo(wallLoads.factory, { key: id, ttl: MINUTE, clock: wallOnly });
    await call(onWall('k'));
    wall += MINUTE - 1;
    await call(onWall('k'));
    expect(wallLoads.loads).toHaveLength(1);
    wall += 1;
    await call(onWall('k'));
    expect(wallLoads.loads).toHaveLength(2);
  });

  it('[MCL-07] a clock that throws when a load ends gives every waiter that defect and stores nothing @DL-230', async () => {
    for (const { inFlight, loadsForTwoWaiters } of IN_FLIGHT_MODES) {
      const broken = breakableClock();
      const runClock = fakeClock();
      let asked = 0;
      const ttl = (): number => {
        asked += 1;
        return MINUTE;
      };
      const l = loader<string, number, never>(always(succeed(1, LOAD_MS)));
      const m = memo(l.factory, { key: id, ttl, clock: broken.clock, inFlight });
      const waiters = [
        call(m('k'), { clock: runClock }),
        call(m('k'), { clock: runClock }),
      ] as const;
      await flush();
      broken.breakReads();
      await runClock.advance(LOAD_MS);
      const [one, two] = await Promise.all(waiters);
      expect(defectOf(one)).toBe(broken.boom);
      expect(defectOf(two)).toBe(broken.boom);
      expect(asked).toBe(0);
      expect(l.loads).toHaveLength(loadsForTwoWaiters);

      broken.repair();
      const next = call(m('k'), { clock: runClock });
      await flush();
      await runClock.advance(LOAD_MS);
      expect(await next).toStrictEqual({ kind: 'ok', value: 1 });
      expect(await call(m('k'), { clock: runClock })).toStrictEqual({ kind: 'ok', value: 1 });
      expect(l.loads).toHaveLength(loadsForTwoWaiters + 1);
    }
  });

  it('[MCL-08] a clock that throws on a hit check fails that call and keeps the entry @DL-230', async () => {
    const broken = breakableClock();
    const l = loader<string, number, never>(always(succeed(1)));
    const m = memo(l.factory, { key: id, ttl: MINUTE, clock: broken.clock });
    await call(m('k'));
    broken.breakReads();
    const failed = await call(m('k'));
    expect(defectOf(failed)).toBe(broken.boom);
    expect(l.loads).toHaveLength(1);
    broken.repair();
    expect(await call(m('k'))).toStrictEqual({ kind: 'ok', value: 1 });
    expect(l.loads).toHaveLength(1);
  });

  it('[MCL-09] [regression] a load that ends as a defect keeps its own defect when the clock throws @DL-230', async () => {
    const broken = breakableClock();
    const own = new Error('the load broke');
    const l = loader<string, number, never>(always(blow(own)));
    const m = memo(l.factory, { key: id, ttl: MINUTE, clock: broken.clock });
    broken.breakReads();
    expect(defectOf(await call(m('k')))).toBe(own);
  });

  it('[MCL-10] a clock replaced in the options object after the call is ignored @DL-230', async () => {
    const first = fakeClock();
    const second = fakeClock();
    const options = { key: (key: string) => key, ttl: MINUTE, clock: first };
    const l = loader<string, number, never>(always(succeed(1)));
    const m = memo(l.factory, options);
    options.clock = second;
    await call(m('k'));
    await second.advance(HOUR);
    await call(m('k'));
    expect(l.loads).toHaveLength(1);
    await first.advance(MINUTE);
    await call(m('k'));
    expect(l.loads).toHaveLength(2);
  });
});
