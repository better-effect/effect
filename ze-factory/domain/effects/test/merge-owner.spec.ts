import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SHA,
  sampleSnapshot,
} from '@better-effect/zf-testkit';
import { checkMarkerBody, itemMarkersOf } from '../src/effect-checks.ts';
import type { CheckFacts } from '../src/effect-checks.ts';
import { checkSequence, tableOf } from '../src/transitions.ts';

const TABLE = tableOf();
const HEAD = 'd'.repeat(40);
const OTHER = 'e'.repeat(40);
const WAITING: Pick<ResultFile, 'outcome' | 'releaseReason'> = {
  outcome: 'handed-off',
  releaseReason: 'waiting',
};
const OWNER_COMMENT: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'ready-for-owner-merge',
  bodyFile: 'bodies/0.md',
};
const OWNER_LABEL: ResultEffect = { kind: 'add-label', label: 'wait:owner' };

function messages(
  effects: readonly ResultEffect[],
  r: Pick<ResultFile, 'outcome' | 'releaseReason'>,
): readonly string[] {
  return checkSequence(effects, TABLE, r, 'merge').map((problem) => problem.message);
}

function factsOf(): CheckFacts {
  return {
    state: 'merge',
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
    prHead: HEAD,
    prBody: '',
    prDraft: false,
    labels: [],
    markers: itemMarkersOf(sampleSnapshot({})),
    independence: 'cross-vendor',
    grantUrl: undefined,
    authorModel: 'gpt-6.3-astra',
  };
}

describe('merge-owner row: unit tests generated from this BDD description: Given a merge result that keeps the merge of an approved PR for a person, When the runner checks the sequence, Then the marker with the label wait:owner and handed-off with waiting is accepted (MRG-01), the marker with no label is refused and names the row (MRG-02), and a marker whose sha is not the head of the PR is refused (MRG-03)', () => {
  it('[MRG-01] READY FOR OWNER MERGE with add-label wait:owner and handed-off, waiting is accepted (valid)', () => {
    expect(messages([OWNER_COMMENT, OWNER_LABEL], WAITING)).toStrictEqual([]);
  });

  it('[MRG-02] the marker with no add-label wait:owner is refused and names the row, and so is a handoff release (invalid)', () => {
    expect(messages([OWNER_COMMENT], WAITING)).toStrictEqual([
      'merge-owner needs add-label wait:owner',
    ]);
    expect(
      messages([OWNER_COMMENT, OWNER_LABEL], { outcome: 'handed-off', releaseReason: 'handoff' }),
    ).toStrictEqual(['merge-owner releases with waiting']);
  });

  it('[MRG-03] a sha that is not the head of the PR is refused and the head is accepted (exceptional)', () => {
    expect(
      checkMarkerBody('ready-for-owner-merge', `READY FOR OWNER MERGE sha=${HEAD}`, factsOf()),
    ).toBeUndefined();
    expect(
      checkMarkerBody('ready-for-owner-merge', `READY FOR OWNER MERGE sha=${OTHER}`, factsOf()),
    ).toContain('sha=');
  });
});
