import { NamedError, op, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';
import { driven, failWith, flush, scripted, sequence, succeed } from './support/ops.ts';
import {
  LONG_RUN_TIMEOUT_MS,
  REAL_SLEEP_SLACK_MS,
  SourceDown,
  abortable,
  fail,
  listenerCount,
} from './support/retry.ts';
import type { Busy, Fail } from './support/retry.ts';

describe('schedule/retry', () => {
  describe('router delivery shapes', () => {
    interface Sent {
      readonly status: number;
      readonly retryable: boolean;
    }
    const BAD: Sent = { status: 502, retryable: true };
    const GOOD: Sent = { status: 200, retryable: false };

    it('[pr55] retry on an outcome value (PR 55 router delivery)', async () => {
      const clock = fakeClock();
      const s = scripted(sequence([succeed(BAD), succeed(GOOD)]));
      const pending = run(
        retry(s.op, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      await driven(clock, pending, 250);
      expect(s.runs()).toBe(2);
      expect(await pending).toStrictEqual({ kind: 'ok', value: GOOD });

      const both = scripted(sequence([succeed(BAD), succeed({ status: 503, retryable: true })]));
      const second = await driven(
        clock,
        run(retry(both.op, { times: 1, delay: 250, retryIf: (o) => o.retryable }), {}, { clock }),
        250,
      );
      expect(both.runs()).toBe(2);
      expect(second).toStrictEqual({
        kind: 'ok',
        value: { status: 503, retryable: true },
      });

      typeOnly(() => {
        const typed: Op<Sent> = retry(s.op, { times: 1 });
        return typed;
      });
    });

    it('[pr55] the time budget is checked inside the attempt', async () => {
      const clock = fakeClock({ now: 0 });
      const DEADLINE = 400;
      const MIN_LEFT = 250;
      let sends = 0;
      const attempt = op('attempt')(async (
        ctx,
      ): Promise<{ status: number; retryable: boolean; error?: string }> => {
        await Promise.resolve();
        if (DEADLINE - ctx.now() < MIN_LEFT)
          return { status: 0, retryable: false, error: 'budget' };
        sends += 1;
        return { status: 502, retryable: true };
      });
      const pending = run(
        retry(attempt, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      await flush();
      expect(sends).toBe(1);
      expect(clock.pending()).toStrictEqual([250]);
      await clock.advance(250);
      expect(await pending).toStrictEqual({
        kind: 'ok',
        value: { status: 0, retryable: false, error: 'budget' },
      });
      expect(sends).toBe(1);
    });

    it('[pr55] real sleep with a pinned wall clock', async () => {
      const NOW = Date.UTC(2026, 0, 1);
      const clock = fakeClock({ now: NOW, sleep: 'real' });
      const marks: { readonly at: number; readonly wall: number }[] = [];
      let sends = 0;
      const attempt = op('attempt')(async (ctx): Promise<Sent> => {
        await Promise.resolve();
        sends += 1;
        marks.push({ at: performance.now(), wall: ctx.now() });
        return sends === 1 ? BAD : GOOD;
      });
      const outcome = await run(
        retry(attempt, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      expect(outcome).toStrictEqual({ kind: 'ok', value: GOOD });
      expect(marks).toHaveLength(2);
      expect((marks[1]?.at ?? 0) - (marks[0]?.at ?? 0)).toBeGreaterThanOrEqual(
        250 - REAL_SLEEP_SLACK_MS,
      );
      expect(marks.map((m) => m.wall)).toStrictEqual([NOW, NOW]);
    });

    it('[B-Effect-coreconc01-38] router delivery retries only the retryable failure once with a 250 ms wait', async () => {
      class RetryableOutcome extends NamedError('RetryableOutcome') {}
      class PermanentOutcome extends NamedError('PermanentOutcome') {}
      type Delivery = RetryableOutcome | PermanentOutcome;
      const options = {
        times: 1,
        delay: 250,
        retryOnError: 'RetryableOutcome',
      } as const;

      const clock = fakeClock();
      const flaky = scripted<string, Delivery>((n) =>
        n === 1 ? failWith(new RetryableOutcome()) : succeed('sent'),
      );
      const first = run(retry(flaky.op, options), {}, { clock });
      await flush();
      expect(flaky.runs()).toBe(1);
      expect(clock.pending()).toStrictEqual([250]);
      await clock.advance(250);
      expect(flaky.runs()).toBe(2);
      expect(await first).toStrictEqual({ kind: 'ok', value: 'sent' });

      const permanentClock = fakeClock();
      const permanent = scripted<string, Delivery>(() => failWith(new PermanentOutcome()));
      const second = await run(retry(permanent.op, options), {}, { clock: permanentClock });
      expect(permanent.runs()).toBe(1);
      expect(permanentClock.pending()).toStrictEqual([]);
      expect(second.kind === 'failure' && second.error.name).toBe('PermanentOutcome');

      const repeatClock = fakeClock();
      const repeating = scripted<string, Delivery>(() => failWith(new RetryableOutcome()));
      const third = run(retry(repeating.op, options), {}, { clock: repeatClock });
      await flush();
      await repeatClock.advance(250);
      const last: Result<string, Delivery> = await third;
      expect(repeating.runs()).toBe(2);
      expect(last.kind === 'failure' && last.error.name).toBe('RetryableOutcome');
    });
  });

  it('[s2-only] abort while waiting between attempts', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(fail(1))]));
    const host = abortable(retry(s.op, { times: 5, delay: 1000 }), clock);
    const pending = host.start();
    await flush();
    expect(clock.pending()).toStrictEqual([1000]);
    host.abort('halt');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(clock.pending()).toStrictEqual([]);
    expect(s.runs()).toBe(1);
  });

  it(
    '[B-Channel-coreconc01-01] long retry runs stay linear in cost',
    async () => {
      const clock = fakeClock();
      const listeners = listenerCount();
      const LIMIT = 2000;
      const s = scripted((n) => (n <= LIMIT ? failWith(fail(n)) : succeed('finally')));
      const counted = op<{ errors: Fail }>('counted')(async (ctx) => {
        listeners.watch(ctx.signal);
        return await ctx.use(retry(s.op, { times: LIMIT, delay: 0 }));
      });
      const outcome = await driven(clock, abortable(counted, clock).start());
      expect(outcome).toStrictEqual({ kind: 'ok', value: 'finally' });
      expect(listeners.open()).toBe(0);
    },
    LONG_RUN_TIMEOUT_MS,
  );

  it('[s2-only] typing of retry', () => {
    const s = scripted(sequence([failWith<SourceDown | Busy>(new SourceDown())]));
    typeOnly(() => {
      const same: Op<never, SourceDown | Busy> = retry(s.op, { times: 1 });
      // @ts-expect-error -- 'Missing' is not a tag of the op's failure type
      const unknownTag = retry(s.op, { times: 1, retryOnError: 'Missing' });
      return [same, unknownTag];
    });
    expect(typeof retry(s.op, { times: 1, retryOnError: 'Busy' })).toBe('function');
  });
});
