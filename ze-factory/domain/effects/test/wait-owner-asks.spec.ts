import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile, WorkState } from '@better-effect/zf-model';
import { tableOf } from '@better-effect/zf-process-rules';
import { checkSequence } from '../src/transitions.ts';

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

describe('the label wait:owner needs a question: unit tests generated from this BDD description: Given the result of a model, When it adds wait:owner to its own issue, Then a comment that asks the person stands before the label (WAO-01 and WAO-02), a label of another issue and a label that an earlier round added are left alone (WAO-03), a comment after the label does not count, because the label could land alone (WAO-04), a question that is open already is named in a needs-a-person comment (WAO-05), a system change goes to a person with the owner merge comment (WAO-06), and the own issue named by its number is checked too (WAO-07)', () => {
  it('[WAO-01] the label alone, as in the run of #2861, is a problem that says how to ask and how to end for a fault of the machine (invalid)', () => {
    const [first = '', ...rest] = messages([wait]);
    expect(rest).toStrictEqual([]);
    expect(first).toContain('/effects/0 add-label wait:owner needs a comment before it');
    expect(first).toContain('write the id as Q<n>');
    expect(first).toContain('a cause that starts with environment:');
    expect(messages([comment('none'), wait])).toHaveLength(1);
  });

  it('[WAO-02] [regression] a question, a needs-a-person note, a disagreement of the models and an owner merge each ask the person (valid)', () => {
    expect(messages([comment('question'), wait])).toStrictEqual([]);
    expect(messages([comment('needs-a-person'), wait])).toStrictEqual([]);
    const waiting: Outcome = { outcome: 'handed-off', releaseReason: 'waiting' };
    expect(messages([comment('models-disagree'), wait], 'decide', waiting)).toStrictEqual([]);
    expect(messages([comment('ready-for-owner-merge'), wait], 'merge', waiting)).toStrictEqual([]);
  });

  it('[WAO-03] [regression] the label on an issue that the result files, and a label that is done, are no problem (exceptional)', () => {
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

  it('[WAO-05] a blocked run whose question is open already names it with the marker needs-a-person, and the marker none is not enough (valid, invalid)', () => {
    expect(messages([comment('needs-a-person'), wait], 'red')).toStrictEqual([]);
    const [first = ''] = messages([comment('none'), wait], 'red');
    expect(first).toContain('When the question is open already');
  });

  it('[WAO-06] a system change in merge goes to a person with the owner merge comment, and the label alone is not enough (valid, invalid)', () => {
    const waiting: Outcome = { outcome: 'handed-off', releaseReason: 'waiting' };
    expect(messages([comment('ready-for-owner-merge'), wait], 'merge', waiting)).toStrictEqual([]);
    expect(messages([wait], 'merge')).toHaveLength(1);
  });

  it('[WAO-07] the own issue named by its number is checked too, and a question on an issue that the result files does not count (valid, invalid)', () => {
    const numbered: ResultEffect = { kind: 'add-label', label: 'wait:owner', issue: 3905 };
    const elsewhere: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'question',
      bodyFile: 'bodies/0.md',
      issue: { fromEffect: 'f1' },
    };
    expect(messages([numbered])).toHaveLength(1);
    expect(messages([comment('question'), numbered])).toStrictEqual([]);
    expect(messages([elsewhere, wait])).toHaveLength(1);
  });
});
