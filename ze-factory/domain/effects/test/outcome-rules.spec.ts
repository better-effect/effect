import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import { checkSequence, tableOf } from '../src/transitions.ts';

const TABLE = tableOf();

type Outcome = Pick<ResultFile, 'outcome' | 'releaseReason'>;

function swap(row: string, from: string, to: string): ResultEffect {
  return { kind: 'swap-state-label', from, to, row };
}

function comment(marker: string): ResultEffect {
  return { kind: 'comment', on: 'issue', marker, bodyFile: 'bodies/0.md' };
}

function messages(
  effects: readonly ResultEffect[],
  r: Outcome,
  state: Parameters<typeof checkSequence>[3],
): readonly string[] {
  return checkSequence(effects, TABLE, r, state).map((problem) => problem.message);
}

const HANDED: Outcome = { outcome: 'handed-off', releaseReason: 'handoff' };

describe('outcome rules: unit tests generated from this BDD description. Given a result with effects and an outcome, When the runner checks the sequence, Then an outcome that contradicts the effects is refused, an event that moves the stage with no swap is refused, a plan-gap hand-off with a push is refused, and a decide result with no effect passes.', () => {
  it('[ORL-01] a swap with the outcome completed is refused (invalid)', () => {
    expect(
      messages(
        [comment('plan-ready'), swap('plan-handoff', 'plan', 'plan-review')],
        { outcome: 'completed', releaseReason: 'done' },
        'plan',
      ),
    ).toContain('a swap hands the item on: the outcome is handed-off');
  });

  it('[ORL-02] a close with the outcome handed-off is refused (invalid)', () => {
    const close: ResultEffect = {
      kind: 'close-issue',
      reason: 'completed',
      comment: 'bodies/0.md',
    };
    expect(messages([comment('verdict-approved'), close], HANDED, 'plan-review')).toStrictEqual([
      'a close finishes the item: the outcome is completed and the release reason is done',
    ]);
  });

  it('[ORL-03] a plan-gap hand-off with a push is refused (invalid)', () => {
    const effects: readonly ResultEffect[] = [
      { kind: 'push' },
      comment('plan-gap'),
      swap('green-plan-gap', 'green', 'plan'),
    ];
    expect(messages(effects, HANDED, 'green')).toStrictEqual([
      'a plan gap hands unfinished work back: add no push',
    ]);
  });

  it('[ORL-04] lint-plan-gap with no swap is refused and names the row (invalid)', () => {
    expect(messages([comment('lint-plan-gap')], HANDED, 'green')).toStrictEqual([
      'lint-plan-gap moves the item by the row lint-plan-gap: add the swap of that row',
    ]);
  });

  it('[ORL-05] an event marker with its swap passes (valid)', () => {
    expect(
      messages([comment('lint-plan-gap'), swap('lint-plan-gap', 'green', 'plan')], HANDED, 'green'),
    ).toStrictEqual([]);
  });

  it('[ORL-06] an always marker and an optional marker need no swap (valid)', () => {
    expect(
      messages(
        [comment('question'), comment('settled')],
        { outcome: 'blocked', releaseReason: 'blocked' },
        'green',
      ),
    ).toStrictEqual([]);
    expect(
      messages(
        [comment('verdict-approved')],
        { outcome: 'handed-off', releaseReason: 'waiting' },
        'code-review',
      ),
    ).toStrictEqual([]);
  });

  it('[ORL-07] handed-off with handoff and no swap, no close and no event is refused (invalid)', () => {
    expect(messages([], HANDED, 'green')).toStrictEqual([
      'handed-off needs the swap, the close or the event marker that hands the item on',
    ]);
    expect(messages([comment('question')], HANDED, 'green')).toStrictEqual([
      'handed-off needs the swap, the close or the event marker that hands the item on',
    ]);
  });

  it('[ORL-08] picks-differ needs add-label wait:owner (invalid)', () => {
    const waiting: Outcome = { outcome: 'handed-off', releaseReason: 'waiting' };
    expect(messages([comment('models-disagree')], waiting, 'decide')).toStrictEqual([
      'picks-differ needs add-label wait:owner',
    ]);
    expect(
      messages(
        [comment('models-disagree'), { kind: 'add-label', label: 'wait:owner' }],
        waiting,
        'decide',
      ),
    ).toStrictEqual([]);
  });

  it('[ORL-09] queued releases with waiting, not handoff (invalid)', () => {
    expect(messages([comment('queued')], HANDED, 'merge')).toStrictEqual([
      'merge-queue releases with waiting',
    ]);
    expect(
      messages([comment('queued')], { outcome: 'handed-off', releaseReason: 'waiting' }, 'merge'),
    ).toStrictEqual([]);
  });

  it('[ORL-10] a first pick keeps the stage and needs no swap (valid)', () => {
    expect(
      messages([comment('pick')], { outcome: 'handed-off', releaseReason: 'waiting' }, 'decide'),
    ).toStrictEqual([]);
  });

  it('[ORL-11] a decide result with handed-off, waiting and no effect passes (valid)', () => {
    expect(
      messages([], { outcome: 'handed-off', releaseReason: 'waiting' }, 'decide'),
    ).toStrictEqual([]);
  });

  it('[ORL-12] a review comment that disputes a finding still needs its swap (exceptional)', () => {
    expect(messages([comment('verdict-changes-requested')], HANDED, 'red-review')).toHaveLength(1);
    expect(
      messages(
        [comment('verdict-changes-requested'), swap('tests-changes', 'red-review', 'red')],
        HANDED,
        'red-review',
      ),
    ).toStrictEqual([]);
  });
});
