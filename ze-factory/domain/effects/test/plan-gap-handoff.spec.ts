import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import { disputeHandoff, planGapHandoff } from '../src/plan-gap-handoff.ts';
import { checkSequence, tableOf } from '../src/transitions.ts';

const TABLE = tableOf();
const HANDED: Pick<ResultFile, 'outcome' | 'releaseReason'> = {
  outcome: 'handed-off',
  releaseReason: 'handoff',
};

function swap(row: string, from: string, to: string): ResultEffect {
  return { kind: 'swap-state-label', from, to, row };
}

function comment(marker: string): ResultEffect {
  return { kind: 'comment', on: 'issue', marker, bodyFile: 'bodies/0.md' };
}

const PUSH: ResultEffect = { kind: 'push' };

describe('plan gap hand-off: unit tests generated from this BDD description. Given the effects of a result, When the runner asks whether the result hands unfinished work back to plan, Then a swap to plan by the row red-to-plan, green-plan-gap or lint-plan-gap counts, with or without the marker comment in this result, and a swap to plan with the marker comment plan-gap or lint-plan-gap counts for any row, while a swap to another stage, a marker with no swap and a swap to plan by a row that is no plan-gap row do not count. When such a result has a push, Then the intake refuses it with one message, for every plan-gap row.', () => {
  it('[PGHO-01] a swap to plan by a plan-gap row counts with no marker comment in the result (valid)', () => {
    expect(planGapHandoff([swap('red-to-plan', 'red', 'plan')])).toBe(true);
    expect(planGapHandoff([swap('green-plan-gap', 'green', 'plan')])).toBe(true);
    expect(planGapHandoff([swap('lint-plan-gap', 'green', 'plan')])).toBe(true);
  });

  it('[PGHO-02] a swap to plan with a plan-gap or lint-plan-gap comment counts for any row (valid)', () => {
    expect(
      planGapHandoff([comment('plan-gap'), swap('review-plan-gap', 'red-review', 'plan')]),
    ).toBe(true);
    expect(planGapHandoff([comment('lint-plan-gap'), swap('x', 'green', 'plan')])).toBe(true);
  });

  it('[PGHO-03] a swap to another stage, a marker with no swap and a swap by a row that is no plan-gap row do not count (invalid)', () => {
    expect(planGapHandoff([swap('green-handoff', 'green', 'code-review')])).toBe(false);
    expect(planGapHandoff([comment('plan-gap')])).toBe(false);
    expect(planGapHandoff([swap('plan-changes', 'plan-review', 'plan')])).toBe(false);
    expect(planGapHandoff([])).toBe(false);
  });

  it('[PGHO-04] a push in a plan-gap hand-off is refused for a row with no marker comment, and the message names the push (invalid)', () => {
    for (const row of ['red-to-plan', 'green-plan-gap', 'lint-plan-gap']) {
      const effects = [PUSH, swap(row, 'green', 'plan')];
      expect(checkSequence(effects, TABLE, HANDED, 'green').map((p) => p.message)).toContain(
        'a plan gap hands unfinished work back: add no push',
      );
    }
  });

  it('[PGHO-05] a plan-gap hand-off with no push passes (valid)', () => {
    expect(
      checkSequence([swap('red-to-plan', 'red', 'plan')], TABLE, HANDED, 'red').map(
        (p) => p.message,
      ),
    ).toStrictEqual([]);
  });

  it('[PGHO-06] the list of a lint plan gap with a comment, a draft and a push is refused at the push (exceptional)', () => {
    const effects: readonly ResultEffect[] = [
      comment('lint-plan-gap'),
      { kind: 'convert-pr-to-draft' },
      swap('lint-plan-gap', 'green', 'plan'),
      PUSH,
    ];
    expect(
      checkSequence(effects, TABLE, HANDED, 'green').filter((p) => p.path === '/effects/3'),
    ).toStrictEqual([
      { path: '/effects/3', message: 'a plan gap hands unfinished work back: add no push' },
    ]);
  });

  it('[PGHO-07] a swap by the row green-dispute is a dispute hand-off, and a swap by another row or no swap is not (valid)', () => {
    expect(disputeHandoff([comment('dispute'), swap('green-dispute', 'green', 'red')])).toBe(true);
    expect(disputeHandoff([swap('green-handoff', 'green', 'code-review')])).toBe(false);
    expect(disputeHandoff([comment('dispute')])).toBe(false);
  });
});
