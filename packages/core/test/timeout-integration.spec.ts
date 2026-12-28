import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError, TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { timeout } from '../src/timeout.ts';
import { map } from '../src/transform.ts';
import { returns } from './support/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import { classifiedBy } from '../../kernel/test/support/classified-by.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { recordRejection } from '../../kernel/test/support/native-concurrency.ts';
import { flushAll, returning, untilAborted } from '../../kernel/test/support/ops.ts';
import { collectUnhandled } from '../../kernel/test/support/unhandled.ts';
import {
  SPEC_TIMEOUT_MS,
  TEN_TURNS,
  expectTimeout,
  timeoutMs,
  withGate,
} from './support/timeout-fixtures.ts';
import { started } from './support/started.ts';

class NetFailed extends NamedError('NetFailed')<{ cause: unknown }> {}

function netFailure(cause: unknown): NetFailed {
  return new NetFailed({ cause });
}

describe('core/timeout-integration', () => {
  it(
    '[B-HttpClient-coreother02-03] a read that stalls mid-response is cut at the deadline through the op signal',
    async () => {
      const clock = manualClock();
      const seen: { chunk?: string; aborted?: boolean; reason?: unknown } = {};
      const fetchStub = async (signal: AbortSignal): Promise<string> => {
        seen.chunk = 'chunk-1';
        await recordRejection(untilAborted(signal), () => {
          seen.aborted = signal.aborted;
          seen.reason = signal.reason;
        });
        return 'unreachable';
      };
      const read = classifiedBy(netFailure, async (signal) => fetchStub(signal));
      const seenUnhandled = await collectUnhandled(async () => {
        const { pending } = await started(timeout(read, 50), { clock });
        await clock.advance(50);
        const outcome = await pending;
        expectTimeout(outcome, 50);
        const error = outcome.kind === 'failure' ? outcome.error : undefined;
        expect(error).not.toBeInstanceOf(NetFailed);
      });
      expect(seen.chunk).toBe('chunk-1');
      expect(seen.aborted).toBe(true);
      expect(seen.reason).toBeInstanceOf(TimeoutLimitError);
      expect(timeoutMs(seen.reason)).toBe(50);
      expect(seenUnhandled).toStrictEqual([]);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-HttpClient-http01-20] a send that never answers but honours the signal ends as TimeoutLimitError { ms: 5000 } with the fetch signal aborted',
    async () => {
      const clock = manualClock();
      let reached: AbortSignal | undefined;
      const send = classifiedBy(netFailure, async (signal) => {
        reached = signal;
        return untilAborted(signal);
      });
      const { pending } = await started(settle(timeout(send, 5_000)), {
        clock,
      });
      await clock.advance(5_000);
      const outer = await pending;
      expect(outer.kind).toBe('ok');
      if (outer.kind !== 'ok') return;
      expectTimeout(outer.value, 5_000);
      expect(reached?.aborted).toBe(true);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-HttpClient-http01-20] a send that ignores the signal: the result is TimeoutLimitError at the deadline, before the send answers',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const send = classifiedBy(netFailure, async () => {
          await gate.promise;
          return 'reply';
        });
        const { pending, probe } = await started(timeout(send, 5_000), {
          clock,
        });
        await clock.advance(5_000);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(true);
        expectTimeout(await pending, 5_000);
        gate.resolve(undefined);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-72] an op that endlessly uses itself runs until the timeout stops it, without stack overflow', async () => {
    const clock = manualClock();
    const log: string[] = [];
    let counter = 0;
    const loop: Op<void> = op('loop')(async (ctx) => {
      counter += 1;
      if (counter % 1000 === 0) {
        await flushAll(1);
      }
      try {
        await ctx.use(loop);
      } finally {
        if (log.length === 0) log.push('loop-stopped');
      }
    });
    const guarded = timeout(loop, 50, {
      orElse: () => {
        log.push('orElse');
        return returns('stopped');
      },
    });
    const { pending } = await started(guarded, { clock });
    await flushAll(30);
    expect(counter).toBeGreaterThan(10_000);
    await clock.advance(50);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'stopped' });
    expect(log).toStrictEqual(['orElse']);
  }, 10_000);

  it('[B-Effect-coreconc01-72] map nested 100 000 levels deep completes', async () => {
    let nested: Op<number> = returning(0);
    for (let level = 0; level < 100_000; level += 1) {
      nested = map(nested, (n) => n + 1);
    }
    expect(await run(timeout(nested, Infinity))).toStrictEqual({
      kind: 'ok',
      value: 100_000,
    });
  }, 10_000);
});
