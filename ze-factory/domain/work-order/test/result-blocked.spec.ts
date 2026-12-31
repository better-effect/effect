import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import { blockedProblems } from '../src/result-blocked.ts';
import { SAMPLE_RUN, sampleResult } from '@better-effect/zf-testkit';

const NEEDS_RECORD =
  'blocked needs its record: add-dependency with the blocking issue, a question comment, or a needs-a-person comment and then add-label wait:owner. When the machine or its network is the cause, no record is needed: start `cause` with `environment:`. When the plan is wrong or too small, do not block: report a plan gap, with the comment `plan-gap` and the swap to `plan`';

function blocked(effects: readonly ResultEffect[], outcome: ResultFile['outcome'] = 'blocked') {
  return sampleResult({
    runId: SAMPLE_RUN,
    outcome,
    releaseReason: outcome === 'blocked' ? 'blocked' : 'handoff',
    cause: 'waits',
    effects,
  });
}

describe('blocked result: unit tests generated from this BDD description. Given a result with the outcome blocked, When it holds no add-dependency, no add-label of wait:owner and no question comment, Then the runner refuses it and names the three ways to record the blocker; each of the three records passes; a blocked result whose cause starts with environment: needs no record, and a cause that only mentions the word still does; another outcome is not checked.', () => {
  it('[BLK-01] blocked with no effect is refused (invalid)', () => {
    expect(blockedProblems(blocked([]))).toStrictEqual([
      { path: '/effects', message: NEEDS_RECORD },
    ]);
  });

  it('[BLK-02] blocked with an add-dependency passes (valid)', () => {
    expect(blockedProblems(blocked([{ kind: 'add-dependency', blocker: 12 }]))).toStrictEqual([]);
  });

  it('[BLK-03] blocked with add-label wait:owner passes, and another label does not (valid, invalid)', () => {
    expect(blockedProblems(blocked([{ kind: 'add-label', label: 'wait:owner' }]))).toStrictEqual(
      [],
    );
    expect(blockedProblems(blocked([{ kind: 'add-label', label: 'wait:model' }]))).toStrictEqual([
      { path: '/effects', message: NEEDS_RECORD },
    ]);
  });

  it('[BLK-04] blocked with a question comment passes, and another comment does not (valid, invalid)', () => {
    const question: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'question',
      bodyFile: 'bodies/0.md',
    };
    expect(blockedProblems(blocked([question]))).toStrictEqual([]);
    expect(blockedProblems(blocked([{ ...question, marker: 'none' }]))).toStrictEqual([
      { path: '/effects', message: NEEDS_RECORD },
    ]);
  });

  it('[BLK-05] a result with another outcome is not checked (exceptional)', () => {
    expect(blockedProblems(blocked([], 'handed-off'))).toStrictEqual([]);
    expect(blockedProblems(blocked([], 'failed'))).toStrictEqual([]);
  });

  it('[BLK-06] blocked with a cause that starts with environment: needs no record (valid)', () => {
    const result = sampleResult({
      runId: SAMPLE_RUN,
      outcome: 'blocked',
      releaseReason: 'blocked',
      cause: 'environment: EPERM on ::1:3000',
      effects: [],
    });
    expect(blockedProblems(result)).toStrictEqual([]);
  });

  it('[BLK-07] a cause that only mentions the environment, or a bare word with no colon, still needs its record (invalid)', () => {
    for (const cause of ['environment', 'the environment is wrong', 'see environment: x']) {
      const result = sampleResult({
        runId: SAMPLE_RUN,
        outcome: 'blocked',
        releaseReason: 'blocked',
        cause,
        effects: [],
      });
      expect(blockedProblems(result)).toStrictEqual([{ path: '/effects', message: NEEDS_RECORD }]);
    }
  });

  it('[BLK-08] an environment cause with a failed outcome is not covered by this exit (exceptional)', () => {
    const result = sampleResult({
      runId: SAMPLE_RUN,
      outcome: 'failed',
      releaseReason: 'stopped',
      cause: 'environment: x',
      effects: [],
    });
    expect(blockedProblems(result)).toStrictEqual([]);
  });
});
