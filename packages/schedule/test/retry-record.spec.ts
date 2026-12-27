import { op, run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';
import { driven, failWith, flush, scripted, sequence, succeed, throwNow } from './support/ops.ts';
import { fail, project } from './support/retry.ts';
import type { Fail, Seen } from './support/retry.ts';

describe('schedule/retry', () => {
  it('[B-Schedule-coreconc03-02] [regression] policy and onAttempt receive a full decision record', async () => {
    const F1 = fail(1);
    const F2 = fail(2);
    const F3 = fail(3);
    const clock = fakeClock();
    const randomSource = (): number => 0.42;
    const s = scripted<never, Fail>((attempt) => failWith([F1, F2, F3][attempt - 1] ?? F3));
    const records: Seen[] = [];
    const seen: Seen[] = [];
    const pending = run(
      retry(s.op, {
        times: 2,
        policy: (info) => {
          records.push(info);
          return 250;
        },
        onAttempt: (info) => {
          seen.push(info);
        },
      }),
      {},
      { clock, random: randomSource },
    );
    await flush();
    await clock.advance(250);
    await clock.advance(250);
    expect(await pending).toEqual({ kind: 'failure', error: F3 });
    expect(records.map(project)).toEqual([
      { attempt: 1, elapsed: 0, error: F1 },
      { attempt: 2, elapsed: 250, error: F2 },
    ]);
    for (const record of records) expect(record.random()).toBe(0.42);
    expect(seen.map(project)).toEqual(records.map(project));

    const valueClock = fakeClock();
    const values = scripted(sequence([succeed('first'), succeed('second')]));
    const valueRecords: Seen[] = [];
    const valuePending = run(
      retry(values.op, {
        times: 1,
        retryIf: (value) => value === 'first',
        policy: (info) => {
          valueRecords.push(info);
          return 5;
        },
      }),
      {},
      { clock: valueClock },
    );
    await flush();
    await valueClock.advance(5);
    expect(await valuePending).toEqual({ kind: 'ok', value: 'second' });
    expect(valueRecords.map(project)).toEqual([{ attempt: 1, elapsed: 0, value: 'first' }]);
    expect('error' in (valueRecords[0] ?? {})).toBe(false);
  });

  it('[schedule-policy-info:1] startedAt is the clock reading when the first run starts and does not move', async () => {
    const clock = fakeClock({ now: 5_000 });
    const { promise: gate, resolve: release } = Promise.withResolvers<boolean>();
    let started = 0;
    const gated = op<{ errors: Fail }>('gated')(async (ctx) => {
      started += 1;
      const attempt = started;
      if (attempt === 1) await gate;
      return ctx.fail(fail(attempt));
    });
    const records: Seen[] = [];
    const policy = (info: Seen): number => {
      records.push(info);
      return 250;
    };
    const pending = run(retry(gated, { times: 2, policy }), {}, { clock });
    await flush();
    await clock.advance(40);
    release(true);
    await flush();
    await clock.advance(250);
    await clock.advance(250);
    expect(await pending).toEqual({ kind: 'failure', error: fail(3) });
    expect(records.map((info) => [info.attempt, info.elapsed, info.startedAt])).toEqual([
      [1, 40, 5_000],
      [2, 290, 5_000],
    ]);
  });

  it('[schedule-policy-info:2] [regression] each record retry builds has the failure or the value, never both', async () => {
    const records: Seen[] = [];
    const policy = (info: Seen): number => {
      records.push(info);
      return 0;
    };
    const failing = scripted(sequence([failWith(fail(1)), succeed('done')]));
    expect(await run(retry(failing.op, { times: 1, policy }))).toEqual({
      kind: 'ok',
      value: 'done',
    });
    const valued = scripted(sequence([succeed('first'), succeed('second')]));
    const retryIf = (value: string): boolean => value === 'first';
    expect(await run(retry(valued.op, { times: 1, retryIf, policy }))).toEqual({
      kind: 'ok',
      value: 'second',
    });
    expect(records.map((info) => ['error' in info, 'value' in info])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('[schedule-policy-info:3] [regression] a throwing policy is a defect after one run', async () => {
    const broken = new Error('policy broke');
    const seen: Seen[] = [];
    const failing = scripted(sequence([failWith(fail(1))]));
    const outcome = await run(
      retry(failing.op, {
        times: 3,
        policy: () => throwNow(broken),
        onAttempt: (info) => {
          seen.push(info);
        },
      }),
    );
    expect(failing.runs()).toBe(1);
    expect(seen).toHaveLength(1);
    expect(outcome).toEqual({ kind: 'defect', defect: broken });
  });

  it('[B-Schedule-coreconc03-06] count limit and elapsed limit, whichever first, inclusive', async () => {
    const clock = fakeClock();
    const counted = scripted(sequence([failWith(fail(1))]));
    await driven(clock, run(retry(counted.op, { times: 2, delay: 0 }), {}, { clock }));
    expect(counted.runs()).toBe(3);

    const within = (elapsedLog: number[]) => (info: Seen) => {
      elapsedLog.push(info.elapsed);
      return info.elapsed <= 1000 ? 500 : undefined;
    };

    const inclusive = fakeClock();
    const atLimit = scripted(sequence([failWith(fail(1))]));
    const atLog: number[] = [];
    const atPending = run(
      retry(atLimit.op, { times: 10, policy: within(atLog) }),
      {},
      { clock: inclusive },
    );
    await flush();
    await inclusive.advance(500);
    await inclusive.advance(500);
    await inclusive.advance(500);
    await atPending;
    expect(atLog).toEqual([0, 500, 1000, 1500]);
    expect(atLimit.runs()).toBe(4);

    const beyond = fakeClock();
    const slowThird = scripted(
      sequence([failWith(fail(1)), failWith(fail(2)), failWith(fail(3), 1)]),
    );
    const beyondLog: number[] = [];
    const beyondPending = run(
      retry(slowThird.op, { times: 10, policy: within(beyondLog) }),
      {},
      { clock: beyond },
    );
    await flush();
    await beyond.advance(500);
    await beyond.advance(500);
    await beyond.advance(1);
    await beyondPending;
    expect(beyondLog).toEqual([0, 500, 1001]);
    expect(slowThird.runs()).toBe(3);

    const mixed = fakeClock();
    const capped = scripted(sequence([failWith(fail(1))]));
    const cappedPending = run(
      retry(capped.op, {
        times: 1,
        policy: (info) => (info.elapsed <= 3_600_000 ? 10 : undefined),
      }),
      {},
      { clock: mixed },
    );
    await driven(mixed, cappedPending, 10);
    expect(capped.runs()).toBe(2);

    const until30 = (info: Seen): number | undefined => (info.attempt < 30 ? 0 : undefined);
    const defaulted = fakeClock();
    const thirty = scripted(sequence([failWith(fail(1))]));
    await driven(defaulted, run(retry(thirty.op, { policy: until30 }), {}, { clock: defaulted }));
    expect(thirty.runs()).toBe(4);

    const raised = fakeClock();
    const forty = scripted(sequence([failWith(fail(1))]));
    await driven(
      raised,
      run(retry(forty.op, { times: 40, policy: until30 }), {}, { clock: raised }),
    );
    expect(forty.runs()).toBe(30);
  });

  it('[new] times defaults to 3 and there is no default wait', async () => {
    const s = scripted<string, Fail>((attempt) =>
      attempt < 30 ? failWith(fail(attempt)) : succeed('done'),
    );
    typeOnly(() => [retry(s.op), retry(s.op, {}), retry(s.op, { retryOnError: 'Fail' })]);
    const clock = fakeClock();
    expect(await run(retry(s.op), {}, { clock })).toEqual({ kind: 'failure', error: fail(4) });
    expect(s.runs()).toBe(4);
    expect(clock.pending).toEqual([]);
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).toContain('DEFAULT_RETRY_TIMES');
    expect(exported).not.toContain('DEFAULT_RETRY_POLICY');
  });
});
