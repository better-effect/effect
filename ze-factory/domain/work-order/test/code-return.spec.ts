import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import { tableOf } from '@better-effect/zf-process-rules';
import { comment, itemOf, markersFor, pullOf } from '@better-effect/zf-process-rules/testkit';
import { CODE_RETURN_ROW, codeReturnOf } from '../src/code-return.ts';

const HEAD = 'a'.repeat(40);
const verdict = (word: string, stage: string, sha: string): TrackerComment =>
  comment(4, `VERDICT: ${word}\nROUND: 1\nstage=${stage} reviewer=octo sha=${sha}`, 4);
const CHANGES = verdict('CHANGES_REQUESTED', 'code-review', HEAD);
const READY = `GREEN READY round=2 worker=a model=m sha=${HEAD}`;
const WITH_ROW = tableOf([
  {
    key: CODE_RETURN_ROW,
    from: ['code-review'],
    to: ['green'],
    events: { kind: 'none' },
    release: 'after-swap',
    reason: undefined,
    evidence: ['verdict-changes-requested'],
    labels: [],
  },
]);

function returned(comments: readonly TrackerComment[], table = WITH_ROW, hasPull = true) {
  const snapshot = itemOf({
    labels: ['stage:code-review'],
    issueComments: comments,
    ...(hasPull ? { pull: pullOf({ number: 41, headSha: HEAD }) } : {}),
  });
  return codeReturnOf({ snapshot, markers: markersFor(snapshot) }, table);
}

describe('a code review of a head that has its verdict: unit tests generated from this BDD description: Given an item in code review, When its newest marker asks for changes on the current head, Then the item goes back to green with no model (CRT-01), an approval, an old head, a verdict of another stage and a newer hand-off are normal work (CRT-02), and no marker, no PR and a table that lacks the row change nothing (CRT-03)', () => {
  it('[CRT-01] the newest verdict asks for changes on the head: one label swap and a hand-off (valid)', () => {
    const result = returned([CHANGES]);
    expect(result).toMatchObject({ outcome: 'handed-off', releaseReason: 'handoff' });
    expect(result?.effects).toStrictEqual([
      { kind: 'swap-state-label', from: 'code-review', to: 'green', row: CODE_RETURN_ROW },
    ]);
    expect(result?.summary).toContain(HEAD);
  });

  it('[CRT-02] an approval, an old head, another stage and a newer hand-off give no return (invalid)', () => {
    expect(returned([verdict('APPROVED', 'code-review', HEAD)])).toBeUndefined();
    const old = verdict('CHANGES_REQUESTED', 'code-review', 'b'.repeat(40));
    expect(returned([old])).toBeUndefined();
    expect(returned([verdict('CHANGES_REQUESTED', 'red-review', HEAD)])).toBeUndefined();
    expect(returned([CHANGES, comment(5, READY, 5)])).toBeUndefined();
  });

  it('[CRT-03] no marker, no PR and a table that lacks the row give no return (exceptional)', () => {
    expect(returned([])).toBeUndefined();
    expect(returned([CHANGES], WITH_ROW, false)).toBeUndefined();
    expect(returned([CHANGES], tableOf([]))).toBeUndefined();
  });
});
