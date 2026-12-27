import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { TrackerError } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { readTwice } from '../src/read-twice.ts';

function failing(times: number): {
  readonly source: Op<string, TrackerError>;
  readonly count: () => number;
} {
  let calls = 0;
  return {
    count: () => calls,
    source: op<{ errors: TrackerError }>('source')(async (ctx) => {
      calls += 1;
      if (calls > times) return Promise.resolve('text');
      const at = `fail ${String(calls)}`;
      return ctx.fail(
        new TrackerError({ message: at, class: 'outage', status: 502, write: false }),
      );
    }),
  };
}

describe('a second read of a failed input: unit tests generated from this BDD description: Given a read of the tracker, When it is an input of an order, Then a good read runs once (RDT-01), a read that fails once gives the value of the second read (RDT-02), and two failures give the second error (RDT-03)', () => {
  it('[RDT-01] a good read runs once (valid)', async () => {
    const { source, count } = failing(0);
    expect(await run(readTwice(source))).toStrictEqual(ok({ ok: true, value: 'text' }));
    expect(count()).toBe(1);
  });

  it('[RDT-02] one failure gives the value of the second read (invalid)', async () => {
    const { source, count } = failing(1);
    expect(valueOf(await run(readTwice(source)))).toStrictEqual({ ok: true, value: 'text' });
    expect(count()).toBe(2);
  });

  it('[RDT-03] two failures give the second error and no third read (exceptional)', async () => {
    const { source, count } = failing(5);
    const read = valueOf(await run(readTwice(source)));
    expect(read.ok ? '' : read.error.message).toBe('fail 2');
    expect(count()).toBe(2);
  });
});
