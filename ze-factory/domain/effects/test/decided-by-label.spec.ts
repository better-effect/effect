import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { checkNewIssue, itemMarkersOf } from '../src/effect-checks.ts';
import { checkLabel, DECIDED_BY_MODELS } from '../src/effect-labels.ts';
import type { CheckFacts } from '../src/effect-checks.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SHA,
  sampleSnapshot,
} from '@better-effect/zf-testkit';
import { writes } from './review-kit.ts';

const issueOf = (labels: readonly string[]): Extract<ResultEffect, { kind: 'file-issue' }> => ({
  kind: 'file-issue',
  id: 'f1',
  title: 'Decision Q1 for #42: pick the cache',
  bodyFile: 'bodies/0.md',
  labels,
});
const agreed: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'decided-by-models',
  bodyFile: 'bodies/0.md',
};
const BODIES = { 'bodies/0.md': 'DECIDED BY MODELS option=A\nTwo picks agree.' };

function factsOf(state: CheckFacts['state'], labels: readonly string[] = []): CheckFacts {
  return {
    state,
    issue: SAMPLE_ISSUE,
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    vendor: 'claude',
    runId: SAMPLE_RUN,
    pushedHead: undefined,
    remoteHead: undefined,
    runCommits: [],
    unpushed: false,
    mainSha: SAMPLE_SHA,
    scratchBases: [],
    prHead: undefined,
    prBody: undefined,
    prDraft: false,
    labels,
    markers: itemMarkersOf(sampleSnapshot({})),
    independence: null,
    grantUrl: undefined,
    authorModel: undefined,
  };
}

describe('decided-by label: unit tests generated from this BDD description: Given a decision of models, When a new decision issue carries decided-by:models, Then it is accepted (DBM-01); When another issue carries it, Then it is refused (DBM-02); When the label is a typo, Then it is refused (DBM-03); When the picker that agrees adds the label after its decided-by-models comment in decide, Then it is accepted and written (DBM-04, DBM-07); When the comment is missing or the state is not decide, Then it is refused (DBM-05); When a result removes the label, Then it is refused (DBM-06)', () => {
  it('[DBM-01] a new decision issue may carry decided-by:models (valid)', () => {
    const labels = ['kind:decision', 'stage:decide', DECIDED_BY_MODELS];
    expect(checkNewIssue(issueOf(labels), [])).toBeUndefined();
  });

  it('[DBM-02] decided-by:models without kind:decision is refused (invalid)', () => {
    expect(checkNewIssue(issueOf([DECIDED_BY_MODELS, 'priority:P2']), [])).toContain(
      'goes with kind:decision only',
    );
  });

  it('[DBM-03] a typo of the label is not a label of a new issue (exceptional)', () => {
    expect(checkNewIssue(issueOf(['decided-by:model']), [])).toContain(
      'is not a label of a new issue',
    );
  });

  it('[DBM-04] add-label decided-by:models after the decided-by-models comment of the same result in decide passes (valid)', () => {
    const facts = factsOf('decide');
    expect(checkLabel('add-label', DECIDED_BY_MODELS, facts, [agreed])).toBeUndefined();
  });

  it('[DBM-05] add-label decided-by:models with no such comment, or outside decide, is refused (invalid)', () => {
    const decide = factsOf('decide');
    const plan = factsOf('plan');
    expect(checkLabel('add-label', DECIDED_BY_MODELS, decide, [])).toContain(
      'follows a decided-by-models comment',
    );
    expect(checkLabel('add-label', DECIDED_BY_MODELS, plan, [agreed])).toContain(
      'follows a decided-by-models comment',
    );
  });

  it('[DBM-06] remove-label decided-by:models is refused even after the comment (exceptional)', () => {
    const facts = factsOf('decide', [DECIDED_BY_MODELS]);
    expect(checkLabel('remove-label', DECIDED_BY_MODELS, facts, [agreed])).toContain(
      'removes only the label wait:owner',
    );
  });

  it('[DBM-07] the comment and the label are both written in a decide result (valid)', async () => {
    const effects: readonly ResultEffect[] = [
      agreed,
      { kind: 'add-label', label: DECIDED_BY_MODELS },
    ];
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(['postComment', 'addLabel']);
  });
});
