import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile, WorkState } from '@better-effect/zf-model';
import { checkSequence, tableOf } from '../src/transitions.ts';

type Outcome = Pick<ResultFile, 'outcome' | 'releaseReason'>;

const BLOCKED: Outcome = Object.freeze({ outcome: 'blocked', releaseReason: 'blocked' });
const wait: ResultEffect = { kind: 'add-label', label: 'wait:owner' };

function comment(marker: string): ResultEffect {
  return { kind: 'comment', on: 'issue', marker, bodyFile: 'bodies/0.md' };
}

function messages(
  effects: readonly ResultEffect[],
  state: WorkState = 'code-review',
  r: Outcome = BLOCKED,
  done = 0,
): readonly string[] {
  return checkSequence(effects, tableOf(), r, state, done).map(
    (each) => `${each.path} ${each.message}`,
  );
}

describe('the label wait:owner needs a question: unit tests generated from this BDD description: Given the result of a model, When it adds wait:owner to its own issue, Then a comment that asks the person stands before the label (WAO-01 and WAO-02), a label of another issue and a label that an earlier round added are left alone (WAO-03), and a comment after the label does not count, because the label could land alone (WAO-04)', () => {
  it('[WAO-01] the label alone, as in the run of #2861, is a problem that says what to do when the number cannot be read (invalid)', () => {
    const [first = '', ...rest] = messages([wait]);
    expect(rest).toStrictEqual([]);
    expect(first).toContain('/effects/0 add-label wait:owner needs a comment before it');
    expect(first).toContain('next-question.json');
    expect(messages([comment('none'), wait])).toHaveLength(1);
  });

  it('[WAO-02] a question, a needs-a-person note, a disagreement of the models and an owner merge each ask the person (valid)', () => {
    expect(messages([comment('question'), wait])).toStrictEqual([]);
    expect(messages([comment('needs-a-person'), wait])).toStrictEqual([]);
    const waiting: Outcome = { outcome: 'handed-off', releaseReason: 'waiting' };
    expect(messages([comment('models-disagree'), wait], 'decide', waiting)).toStrictEqual([]);
    expect(messages([comment('ready-for-owner-merge'), wait], 'merge', waiting)).toStrictEqual([]);
  });

  it('[WAO-03] the label on an issue that the result files, and a label that is done, are no problem (exceptional)', () => {
    const filed: ResultEffect = {
      kind: 'add-label',
      label: 'wait:owner',
      issue: { fromEffect: 'f1' },
    };
    expect(messages([filed])).toStrictEqual([]);
    expect(messages([wait], 'code-review', BLOCKED, 1)).toStrictEqual([]);
  });

  it('[WAO-04] a question after the label does not count (invalid)', () => {
    expect(messages([wait, comment('question')])).toHaveLength(1);
  });
});
