import { describe, expect, it } from '@rstest/core';
import { sampleResult } from '@better-effect/zf-testkit';
import {
  changeBodyProblems,
  changeScopeProblems,
  changeShapeProblems,
} from '../src/result-change.ts';

const change = { base: 'a'.repeat(40), message: 'Update x', patch: 'diff --git a/x b/x\n' };

describe('result-change: unit tests generated from this BDD description: Given a result with a proposed change, When the scope and the shape of the change are checked, Then a red or green run with no done effect may propose a patch (RCH-01), another stage or a run with a done effect may not (RCH-02), a result with no change has no scope problem (RCH-03), a patch goes alone with needs-input, no effects and no requests (RCH-04, RCH-05), and a change with no patch is the same change with the same scope and shape rules, while an empty patch is refused (RCH-06, RCH-07)', () => {
  it('[RCH-01] a green run with no done effect may propose a patch (valid)', () => {
    const result = sampleResult({ outcome: 'needs-input', effects: [], change });
    expect(changeScopeProblems(result, { done: [], state: 'green' })).toStrictEqual([]);
    expect(changeScopeProblems(result, { done: [], state: 'red' })).toStrictEqual([]);
  });

  it('[RCH-02] a plan run or a run with a done effect may not propose a patch (invalid)', () => {
    const result = sampleResult({ outcome: 'needs-input', effects: [], change });
    expect(changeScopeProblems(result, { done: [], state: 'plan' })).toHaveLength(1);
    expect(changeScopeProblems(result, { done: [{}], state: 'green' })).toHaveLength(1);
  });

  it('[RCH-03] a result with no change has no scope problem (valid)', () => {
    expect(changeScopeProblems(sampleResult({}), { done: [{}], state: 'plan' })).toStrictEqual([]);
  });

  it('[RCH-04] a patch with needs-input, no effects and no requests has no shape problem (valid)', () => {
    const result = sampleResult({ outcome: 'needs-input', effects: [], change });
    expect(changeShapeProblems(result, 0)).toStrictEqual([]);
  });

  it('[RCH-05] a patch with another outcome, an effect or a request is refused (invalid, exceptional)', () => {
    const done = sampleResult({ outcome: 'completed', effects: [], change });
    expect(changeShapeProblems(done, 0)).toHaveLength(1);
    const asked = sampleResult({ outcome: 'needs-input', effects: [], change });
    expect(changeShapeProblems(asked, 1)).toHaveLength(1);
    const pushed = sampleResult({ outcome: 'needs-input', effects: [{ kind: 'push' }], change });
    expect(changeShapeProblems(pushed, 0)).toHaveLength(1);
  });

  it('[RCH-06] a change with no patch follows the same scope and shape rules (valid, invalid)', () => {
    const bare = { base: 'a'.repeat(40), message: 'Edit x' };
    const good = sampleResult({ outcome: 'needs-input', effects: [], change: bare });
    expect(changeScopeProblems(good, { done: [], state: 'green' })).toStrictEqual([]);
    expect(changeScopeProblems(good, { done: [], state: 'plan' })).toHaveLength(1);
    expect(changeShapeProblems(good, 0)).toStrictEqual([]);
    expect(changeBodyProblems(good)).toStrictEqual([]);
    const pushed = sampleResult({
      outcome: 'needs-input',
      effects: [{ kind: 'push' }],
      change: bare,
    });
    expect(changeShapeProblems(pushed, 0)).toHaveLength(1);
  });

  it('[RCH-07] an empty patch is refused with a hint to leave it out, a result with no change has no body problem (invalid, exceptional)', () => {
    const empty = sampleResult({
      outcome: 'needs-input',
      effects: [],
      change: { ...change, patch: '' },
    });
    expect(changeBodyProblems(empty)).toStrictEqual([
      expect.objectContaining({ path: '/change/patch' }),
    ]);
    expect(changeBodyProblems(sampleResult({}))).toStrictEqual([]);
    expect(
      changeBodyProblems(sampleResult({ outcome: 'needs-input', effects: [], change })),
    ).toStrictEqual([]);
  });
});
