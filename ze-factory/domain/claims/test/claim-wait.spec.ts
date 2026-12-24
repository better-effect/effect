import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { tried } from '../src/claim-io.ts';
import { rig } from '../src/testkit/claim-rig.ts';

function outage(): TrackerError {
  return new TrackerError({ message: 'down', class: 'outage', status: undefined, write: false });
}

describe('claim wait: unit tests generated from this BDD description: Given claim ports with a wait function, When a tracker call fails and the budget retries it, Then each wait asks the function of the ports with the failure and the attempt, and the call ends with the last failure when the budget is used', () => {
  it('[ADCW-01] each retry asks waitOf with the failure and the number of the attempt that failed (valid)', async () => {
    const asked: number[] = [];
    const ports = {
      ...rig().ports,
      waitOf: (failure: TrackerError, attempt: number): number => {
        asked.push(attempt);
        return failure.class === 'outage' ? 0 : 1;
      },
    };
    const failing: Op<string, TrackerError> = async () => Promise.resolve(err(outage()));
    const result = await run(tried(ports, () => failing));
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value.ok : undefined).toBe(false);
    expect(asked).toStrictEqual([1, 2, 3]);
  });

  it('[ADCW-02] a call that works at once never asks waitOf (exceptional)', async () => {
    const asked: number[] = [];
    const ports = {
      ...rig().ports,
      waitOf: (_failure: TrackerError, attempt: number): number => {
        asked.push(attempt);
        return 0;
      },
    };
    const fine: Op<string, TrackerError> = async () => Promise.resolve(ok('done'));
    const result = await run(tried(ports, () => fine));
    expect(result.kind === 'ok' ? result.value : undefined).toStrictEqual({
      ok: true,
      value: 'done',
    });
    expect(asked).toStrictEqual([]);
  });
});
