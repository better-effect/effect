import { createHash } from 'node:crypto';
import { describe, expect, it } from '@rstest/core';
import type { ResultFile } from '@better-effect/zf-model';
import { sampleResult } from '@better-effect/zf-testkit';
import {
  changeBodyProblems,
  changeScopeProblems,
  changeShapeProblems,
  isChangeHandoff,
} from '../src/result-change.ts';

const change = { base: 'a'.repeat(40), message: 'Update x', patch: 'diff --git a/x b/x\n' };

describe('result-change: unit tests generated from this BDD description: Given a result with a proposed change, When the scope and the shape of the change are checked, Then a red or green run with no done effect may propose a patch (RCH-01), another stage or a run with a done effect may not (RCH-02), a result with no change has no scope problem (RCH-03), a patch goes alone with needs-input, no effects and no requests (RCH-04, RCH-05), and a change with no patch is the same change with the same scope and shape rules, while an empty patch is refused (RCH-06, RCH-07), and a change may go with the whole hand-off in one result, and with no part of one (RCH-08, RCH-09), also when it is read again after its own commit was verified (RCH-10), and with a settled digest only the same change is settled (RCH-11)', () => {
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

  const swap = {
    kind: 'swap-state-label',
    from: 'green',
    to: 'code-review',
    row: 'green-handoff',
  } as const;
  const whole = sampleResult({
    outcome: 'handed-off',
    releaseReason: 'handoff',
    effects: [{ kind: 'push' }, { kind: 'mark-pr-ready' }, swap],
    change,
  });

  it('[RCH-08] a change with a push, a PR effect and the swap of a hand-off has no problem (valid)', () => {
    expect(isChangeHandoff(whole)).toBe(true);
    expect(changeShapeProblems(whole, 0)).toStrictEqual([]);
    expect(changeScopeProblems(whole, { done: [], state: 'red' })).toStrictEqual([]);
    expect(isChangeHandoff(sampleResult({ outcome: 'needs-input', effects: [], change }))).toBe(
      false,
    );
  });

  it('[RCH-09] a hand-off with a change and no push, no swap, another reason, a request or an effect of another kind is refused (invalid)', () => {
    expect(changeShapeProblems({ ...whole, effects: [swap] }, 0)).toHaveLength(1);
    expect(changeShapeProblems({ ...whole, effects: [{ kind: 'push' }] }, 0)).toHaveLength(1);
    expect(changeShapeProblems({ ...whole, releaseReason: 'waiting' }, 0)).toHaveLength(1);
    expect(changeShapeProblems(whole, 1)).toHaveLength(1);
    const odd = { kind: 'add-label', label: 'wait:owner' } as const;
    expect(changeShapeProblems({ ...whole, effects: [...whole.effects, odd] }, 0)).toStrictEqual([
      expect.objectContaining({ path: '/effects/3/kind' }),
    ]);
  });

  it('[RCH-10] after a done effect only the hand-off whose base is the settled base keeps its change (exceptional)', () => {
    const done = [{}];
    const settledBase = change.base;
    expect(changeScopeProblems(whole, { done, state: 'green', settledBase })).toStrictEqual([]);
    expect(changeScopeProblems(whole, { done, state: 'green' })).toHaveLength(1);
    const other = { ...whole, change: { ...change, base: 'c'.repeat(40) } };
    expect(changeScopeProblems(other, { done, state: 'green', settledBase })).toHaveLength(1);
    const alone = sampleResult({ outcome: 'needs-input', effects: [], change });
    expect(changeScopeProblems(alone, { done, state: 'green', settledBase })).toHaveLength(1);
  });

  it('[RCH-11] with a settled digest only the same change is the settled hand-off (valid, invalid)', () => {
    const text = JSON.stringify([change.base, change.message, change.patch, []]);
    const settledDigest = createHash('sha256').update(text).digest('hex');
    const ctx = { done: [{}], state: 'green', settledDigest } as const;
    expect(changeScopeProblems(whole, ctx)).toStrictEqual([]);
    const others: readonly NonNullable<ResultFile['change']>[] = [
      { ...change, base: 'c'.repeat(40) },
      { ...change, message: 'Update y' },
      { ...change, patch: 'diff --git a/y b/y\n' },
      { ...change, remove: ['y'] },
    ];
    for (const other of others) {
      const result = { ...whole, change: other };
      expect(changeScopeProblems(result, ctx)).toHaveLength(1);
    }
  });

  const formatter = 'Formatter-only: true';
  const first = 'Rename-only: a -> b';
  const second = 'Rename-only: c -> d';

  const bodyProblemsOf = (trailers: readonly string[], patch = change.patch) =>
    changeBodyProblems(
      sampleResult({ outcome: 'needs-input', effects: [], change: { ...change, patch, trailers } }),
    );

  it('[RCH-12] a repeated old name, an unchanged name, a repeated formatter line or mixed kinds name the first bad index (valid, invalid)', () => {
    const good = [
      [first, second],
      ['Rename-only: b -> c', first],
      [first, 'Rename-only: A -> b'],
      [formatter],
      [],
    ];
    expect(good.map((trailers) => bodyProblemsOf(trailers))).toStrictEqual([[], [], [], [], []]);
    const bad: readonly (readonly [readonly string[], number])[] = [
      [[first, first], 1],
      [[first, second, 'Rename-only: a -> e'], 2],
      [[first, 'Rename-only: c -> c'], 1],
      [[formatter, formatter], 1],
      [[first, formatter], 1],
      [[formatter, first], 1],
      [['Rename-only: a -> a', formatter], 0],
      [[first, 'Rename-only: a -> c', 'Rename-only: d -> d'], 1],
    ];
    for (const [trailers, index] of bad) {
      expect(bodyProblemsOf(trailers)).toStrictEqual([
        expect.objectContaining({ path: `/change/trailers/${String(index)}` }),
      ]);
    }
    expect(bodyProblemsOf([first, first], '')[0]?.path).toBe('/change/trailers/1');
  });

  it('[RCH-13] with trailers only the same list in the same order is the settled hand-off, also on the settled base (valid, invalid)', () => {
    const trailers = [first, second];
    const digestOf = (parts: readonly unknown[]): string =>
      createHash('sha256').update(JSON.stringify(parts)).digest('hex');
    const settledDigest = digestOf([change.base, change.message, change.patch, [], trailers]);
    const plainDigest = digestOf([change.base, change.message, change.patch, []]);
    const ctx = { done: [{}], state: 'green', settledBase: change.base, settledDigest } as const;
    const problemsOf = (
      next: NonNullable<ResultFile['change']>,
      over: Parameters<typeof changeScopeProblems>[1] = ctx,
    ) => changeScopeProblems({ ...whole, change: next }, over);
    const same = { ...change, trailers };
    expect(problemsOf(same)).toStrictEqual([]);
    expect(problemsOf(same, { done: [{}], state: 'green', settledDigest })).toStrictEqual([]);
    for (const other of [[second, first], [first], [first, 'Rename-only: c -> e']]) {
      expect(problemsOf({ ...change, trailers: other })).toHaveLength(1);
    }
    expect(problemsOf(same, { ...ctx, settledDigest: plainDigest })).toHaveLength(1);
    expect(problemsOf(same, { done: [{}], state: 'green', settledBase: change.base })).toHaveLength(
      1,
    );
    expect(problemsOf(change, { done: [{}], state: 'green', settledDigest })).toHaveLength(1);
    const plain = { done: [{}], state: 'green', settledDigest: plainDigest } as const;
    expect(problemsOf({ ...change, trailers: [] }, plain)).toStrictEqual([]);
    expect(problemsOf(change, plain)).toStrictEqual([]);
  });
});
