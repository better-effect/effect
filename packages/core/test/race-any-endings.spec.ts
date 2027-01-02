import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import type { Op } from '../../kernel/src/types.ts';
import { any, race } from '../src/race-any.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  abortAware,
  defectOf,
  flushAll,
  settledPlain,
  suppressedOf,
  throwNow,
} from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { start } from './support/started.ts';

const HALT = 'halt';
const BAD = 'bad';
const WON = 'won';
const ATTEMPT = 3;

type Combinator = typeof any;

const COMBINATORS: readonly (readonly [string, Combinator])[] = [
  ['race', race],
  ['any', any],
];

function failsAfterAbort(): Op<never, string> {
  return op<{ errors: string }>('fails-after-abort')(async (ctx) => {
    await ctx.use(settle(abortAware()));
    return ctx.fail(BAD);
  });
}

function crashesAfterAbort(boom: Error): Op<never> {
  return op('crashes-after-abort')<never>(async (ctx) => {
    await ctx.use(settle(abortAware()));
    return throwNow(boom);
  });
}

describe('race and any endings', () => {
  for (const [name, combine] of COMBINATORS) {
    it(`[B-Cause-coreconc01-04] [regression] ${name} keeps the caller abort as a lost error of a racer that fails after it`, async () => {
      const started = await start(combine([failsAfterAbort()]));
      started.controller.abort(HALT);
      await flushAll();
      const outcome = await started.pending;
      expect(assertFailure(outcome)).toBe(BAD);
      expect(suppressedOf(outcome)).toStrictEqual([HALT]);
    });
  }

  for (const [name, combine] of COMBINATORS) {
    it(`[B-Cause-coreconc01-05] [regression] ${name} keeps the caller abort as a lost error of a racer that throws after it`, async () => {
      const boom = new Error('boom-after-abort');
      const started = await start(combine([crashesAfterAbort(boom)]));
      started.controller.abort(HALT);
      await flushAll();
      const outcome = await started.pending;
      expect(defectOf(outcome)).toBe(boom);
      expect(suppressedOf(outcome)).toStrictEqual([HALT]);
    });
  }

  for (const [name, combine] of COMBINATORS) {
    it(`[B-Effect-coreconc01-34] [regression] ${name} gives every racer the attempt number of the caller`, async () => {
      const gate = deferred<string>();
      const seen: number[] = [];
      const reader = op('reads-attempt')(async (ctx) => {
        seen.push(ctx.attempt);
        return gate.promise;
      });
      const pending = settledPlain(combine([reader, reader]), { attempt: ATTEMPT });
      await flushAll();
      gate.resolve(WON);
      await pending;
      expect(seen).toStrictEqual([ATTEMPT, ATTEMPT]);
    });
  }

  it('[B-Effect-coreconc01-32] [regression] a caller abort after the race is decided keeps the winner', async () => {
    const gate = deferred<string>();
    const slowEnder = op('slow-ender')(async (ctx) => {
      await ctx.use(settle(abortAware()));
      return gate.promise;
    });
    const winner = op('winner')(async () => Promise.resolve(WON));
    const started = await start(race([slowEnder, winner]));
    started.controller.abort(HALT);
    await flushAll();
    gate.resolve('late');
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'ok', value: WON });
  });
});
