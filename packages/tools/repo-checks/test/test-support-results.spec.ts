import { err, ok, op, run } from '@better-effect/kernel';
import { valueOf } from '@better-effect/tools-test-support/results';
import { describe, expect, it } from '@rstest/core';

describe('valueOf: unit tests generated from this BDD description: a test that expects a value says why it got none', () => {
  it('[TSR-01] an ok result gives its value (valid)', () => {
    expect(valueOf(ok(1))).toBe(1);
  });

  it('[TSR-02] a failure throws with the message of its error (invalid)', () => {
    expect(() => valueOf(err(new Error('no result within 5 ms')))).toThrow(
      'expected ok, got failure: no result within 5 ms',
    );
  });

  it('[TSR-03] a defect throws with the message of what was thrown (exceptional)', async () => {
    const broken = op('broken')(async () => Promise.reject<number>(new Error('broken op')));
    const outcome = await run(broken);
    expect(() => valueOf(outcome)).toThrow('expected ok, got defect: broken op');
  });
});
