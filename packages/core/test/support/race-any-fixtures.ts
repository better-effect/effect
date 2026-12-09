import { op } from '../../../kernel/src/op.ts';
import { settle } from '../../../kernel/src/outcome.ts';
import type { Result } from '../../../kernel/src/result.ts';
import type { Op } from '../../../kernel/src/types.ts';
import { onAbort } from '../../../kernel/test/support/ops.ts';
import { afterSettled } from '../../../kernel/test/support/native-concurrency.ts';

export interface Recorder {
  readonly aborted: string[];
  readonly timeline: string[];
  readonly bodies: string[];
}

export function recorder(): Recorder {
  return { aborted: [], timeline: [], bodies: [] };
}

export function racer<Value>(label: string, ms: number, value: Value, log: Recorder): Op<Value> {
  return op('race-any-296')(async (ctx) => {
    log.bodies.push(label);
    onAbort(ctx.signal, () => {
      log.aborted.push(label);
    });
    try {
      await ctx.sleep(ms);
      return value;
    } finally {
      log.timeline.push(`ended ${label}`);
    }
  });
}

export function failingRacer<Failure>(
  label: string,
  ms: number,
  error: Failure,
  log: Recorder,
): Op<never, Failure> {
  return op<{ errors: Failure }>('race-any-316')(async (ctx) => {
    log.bodies.push(label);
    onAbort(ctx.signal, () => {
      log.aborted.push(label);
    });
    try {
      await ctx.sleep(ms);
      return ctx.fail(error);
    } finally {
      log.timeline.push(`ended ${label}`);
    }
  });
}

export async function markSettled<Value>(log: Recorder, pending: Promise<Value>): Promise<Value> {
  return afterSettled(pending, () => {
    log.timeline.push('settled');
  });
}

export function recording<Value, Failure>(
  inner: Op<Value, Failure>,
  outcomes: Result<Value, Failure>[],
): Op<Result<Value, Failure>> {
  return op('race-any-397')(async (ctx) => {
    const outcome = await ctx.use(settle(inner));
    outcomes.push(outcome);
    return outcome;
  });
}

export function sorted(values: readonly string[]): string[] {
  return values.toSorted();
}
