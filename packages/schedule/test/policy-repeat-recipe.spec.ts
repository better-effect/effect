import { op, run } from '@better-effect/core';
import type { Op, OpContext } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import type { Policy } from '../src/index.ts';
import { flush } from './support/ops.ts';

const SPACING_MS = 10;
const QUIET_MS = 50;

type Boom = 'boom';
type Context = OpContext<Boom, object>;
type Source = (ctx: Context, runNumber: number) => AsyncIterable<number>;

async function* oneElement(): AsyncGenerator<number> {
  yield await Promise.resolve(1);
}

async function* repeated(ctx: Context, open: Source, policy: Policy): AsyncGenerator<number> {
  const startedAt = ctx.now();
  for (let attempt = 1; ; attempt += 1) {
    yield* open(ctx, attempt);
    const elapsed = ctx.now() - startedAt;
    const delay = policy({ attempt, elapsed, startedAt, random: ctx.random });
    if (delay === undefined) return;
    await ctx.sleep(delay, { signal: ctx.signal });
  }
}

function collect(
  open: Source,
  policy: Policy,
  limit = Number.POSITIVE_INFINITY,
): Op<readonly number[], Boom> {
  return op<{ errors: Boom }>('collect')(async (ctx) => {
    const values: number[] = [];
    for await (const value of repeated(ctx, open, policy)) {
      values.push(value);
      if (values.length === limit) break;
    }
    return values;
  });
}

const fourMore: Policy = ({ attempt }) => (attempt <= 4 ? 0 : undefined);

describe('schedule/policy repeat recipe', () => {
  it('[B-Stream-coreconc04-58] [regression] a policy that allows four repeats runs a one-element source five times', async () => {
    const clock = fakeClock();
    expect(await run(collect(oneElement, fourMore), {}, { clock })).toStrictEqual({
      kind: 'ok',
      value: [1, 1, 1, 1, 1],
    });
  });

  it('[PRR-01] [regression] B-Stream-coreconc04-58: a consumer that stops after two values starts no third run', async () => {
    const clock = fakeClock();
    let runs = 0;
    const counted: Source = () => {
      runs += 1;
      return oneElement();
    };
    const pending = run(
      collect(counted, () => SPACING_MS, 2),
      {},
      { clock },
    );
    await flush();
    expect(runs).toBe(1);
    await clock.advance(SPACING_MS);
    expect(await pending).toStrictEqual({ kind: 'ok', value: [1, 1] });
    await clock.advance(QUIET_MS);
    expect(runs).toBe(2);
  });

  it('[PRR-02] [regression] B-Stream-coreconc04-58: a failure of the fourth run ends the op with that failure', async () => {
    const clock = fakeClock();
    const failing: Source = async function* source(ctx, runNumber) {
      if (runNumber === 4) ctx.fail('boom');
      yield* oneElement();
    };
    expect(await run(collect(failing, fourMore), {}, { clock })).toStrictEqual({
      kind: 'failure',
      error: 'boom',
    });
  });
});
