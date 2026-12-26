import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import {
  checkCloseComment,
  checkMarkerBody,
  checkNewIssue,
  checkPrBody,
  checkReviewFile,
  checkVerdictStatus,
  expectedMarkerRound,
  expectedVerdictRound,
  itemMarkersOf,
  markerKeyOfLine,
  MARKER_LINES,
  NEVER_POSTED,
  uncoveredKeys,
} from '../src/effect-checks.ts';
import { resolvePlaceholders } from '../src/effect-placeholders.ts';
import { checkLabel } from '../src/effect-labels.ts';
import type { CheckFacts, MarkerKey } from '../src/effect-checks.ts';
import { markerTextsOf } from '@better-effect/zf-process-rules';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SHA,
  sampleSnapshot,
} from '@better-effect/zf-testkit';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PUSHED = 'c'.repeat(40);
const HEAD = 'd'.repeat(40);
const OTHER = 'e'.repeat(40);

function comment(id: number, body: string, at = id): TrackerComment {
  return {
    id,
    url: `https://github.com/better-effect/effect/issues/1#issuecomment-${String(id)}`,
    author: 'octo',
    createdAt: `2026-12-18T10:00:0${String(at)}Z`,
    updatedAt: `2026-12-18T10:00:0${String(at)}Z`,
    body,
    trusted: true,
  };
}

function factsOf(
  patch: Partial<CheckFacts> = {},
  issue: readonly TrackerComment[] = [],
  pr: readonly TrackerComment[] = [],
): CheckFacts {
  return {
    state: 'green',
    issue: SAMPLE_ISSUE,
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    vendor: 'claude',
    runId: SAMPLE_RUN,
    pushedHead: PUSHED,
    remoteHead: undefined,
    runCommits: [PUSHED, OTHER],
    unpushed: false,
    mainSha: SAMPLE_SHA,
    scratchBases: [],
    prHead: HEAD,
    prBody: `Closes #${String(SAMPLE_ISSUE)}\nRED-SHA: ${OTHER}`,
    prDraft: false,
    labels: [],
    markers: itemMarkersOf(sampleSnapshot({ issueComments: issue, pullComments: pr })),
    independence: 'cross-vendor',
    grantUrl: undefined,
    authorModel: 'gpt-6.3-astra',
    ...patch,
  };
}

function verdictBody(
  stage: string,
  round: number,
  sha: string,
  patch: Readonly<Record<string, string>> = {},
): string {
  const fields = {
    stage,
    round: String(round),
    reviewer: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    'author-model': 'gpt-6.3-astra',
    independence: 'cross-vendor',
    sha,
    ...patch,
  };
  const third = Object.entries(fields)
    .map(([name, value]) => `${name}=${value}`)
    .join(' ');
  return `VERDICT: APPROVED\nROUND: ${String(patch['roundLine'] ?? round)}\n${third}`;
}

const REVIEW = { state: 'code-review' } as const;

describe('effect-checks: unit tests generated from this BDD description: Given an effect of a result and the facts of the item, When it is checked before it is written, Then a marker, label, PR body, review, status, close comment or new issue that fits the rules is accepted and each other one is refused with its reason', () => {
  it('[ECK-01] each pattern matches the text of its key in the real markers.md', () => {
    const texts = markerTextsOf(
      readFileSync(path.join(ROOT, 'ai-sdlc/common-knowledge/tracker/markers.md'), 'utf8'),
    );
    for (const { key } of MARKER_LINES) {
      const text = texts.get(key);
      expect(text, key).toBeDefined();
      const sample = /`([^`]+)`/u.exec(text ?? '')?.[1] ?? '';
      const line = sample.replaceAll('<low|medium|high>', 'low').replaceAll(/<[^>]*>/gu, 'x1');
      expect(markerKeyOfLine(line), `${key}: ${line}`).toBe(key);
    }
  });

  it('[ECK-02] RED READY with the pushed sha and the counted round is accepted', () => {
    const earlier = [
      comment(1, `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${OTHER}`),
    ];
    const body = `RED READY round=2 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${PUSHED}`;
    expect(
      checkMarkerBody('tests-ready', body, factsOf({ state: 'red' }, earlier)),
    ).toBeUndefined();
    expect(
      checkMarkerBody(
        'tests-ready',
        body.replace('round=2', 'round=1'),
        factsOf({ state: 'red' }, earlier),
      ),
    ).toContain('round=');
  });

  it('[ECK-03] the verdict sha is - for a plan, the RED READY sha for red review and the head for code review', () => {
    const ready = [comment(1, `RED READY round=1 worker=w model=m sha=${OTHER}`)];
    const plan = factsOf({ state: 'plan-review' });
    const red = factsOf({ state: 'red-review' }, ready);
    const code = factsOf(REVIEW);
    expect(
      checkMarkerBody('verdict-approved', verdictBody('plan-review', 1, '-'), plan),
    ).toBeUndefined();
    expect(
      checkMarkerBody('verdict-approved', verdictBody('red-review', 1, OTHER), red),
    ).toBeUndefined();
    expect(
      checkMarkerBody('verdict-approved', verdictBody('code-review', 1, HEAD), code),
    ).toBeUndefined();
    expect(
      checkMarkerBody('verdict-approved', verdictBody('code-review', 1, OTHER), code),
    ).toContain('sha=');
  });

  it('[ECK-04] a granted independence needs the grant link in the body', () => {
    const body = `${verdictBody('code-review', 1, HEAD, { independence: 'granted' })}\nhttps://x/grant`;
    const granted = factsOf({ ...REVIEW, independence: 'granted', grantUrl: 'https://x/grant' });
    expect(checkMarkerBody('verdict-approved', body, granted)).toBeUndefined();
    expect(
      checkMarkerBody('verdict-approved', body.replace('https://x/grant', ''), granted),
    ).toContain('grant');
  });

  it('[ECK-05] PICK carries the vendor, model and run of the slot', () => {
    const body = `PICK option=a vendor=claude model=${SAMPLE_MODEL} run=${SAMPLE_RUN} order=a,b confidence=high: because`;
    expect(checkMarkerBody('pick', body, factsOf({ state: 'decide' }))).toBeUndefined();
    expect(
      checkMarkerBody(
        'pick',
        body.replace('vendor=claude', 'vendor=codex'),
        factsOf({ state: 'decide' }),
      ),
    ).toContain('vendor=');
  });

  it('[ECK-06] VERIFIED takes the sha of main or of a scratch base', () => {
    const body = (sha: string): string =>
      `VERIFIED sha=${sha} files=2 command="pnpm test" findings=0`;
    expect(checkMarkerBody('verified', body(SAMPLE_SHA), factsOf())).toBeUndefined();
    expect(
      checkMarkerBody('verified', body(OTHER), factsOf({ scratchBases: [OTHER] })),
    ).toBeUndefined();
    expect(checkMarkerBody('verified', body(OTHER), factsOf())).toBe(
      `sha= must be the sha of main (${SAMPLE_SHA}) or of a scratch base (none)`,
    );
  });

  it('[ECK-07] the placeholders {{issue:f1}} and {{url:0}} resolve from the ledger', () => {
    const ids = { issues: new Map([['f1', 77]]), urls: new Map([[0, 'https://x/c0']]) };
    expect(resolvePlaceholders('see {{issue:f1}} and {{url:0}}', ids)).toStrictEqual({
      text: 'see #77 and https://x/c0',
    });
  });

  it('[ECK-08] QUEUED names the approved head', () => {
    const facts = factsOf({ state: 'merge' });
    expect(checkMarkerBody('queued', `QUEUED sha=${HEAD}`, facts)).toBeUndefined();
    expect(checkMarkerBody('queued', `QUEUED sha=${OTHER}`, facts)).toContain('sha=');
  });

  it('[ECK-09] DISPUTE ACCEPTED takes a repair commit of the run that is not the head, or the head of the branch that an earlier run pushed', () => {
    const dispute = [comment(1, 'DISPUTE round=1 worker=w model=m head=abc')];
    const body = (sha: string): string =>
      `DISPUTE ACCEPTED round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${sha}`;
    const facts = factsOf({ state: 'red', remoteHead: PUSHED }, dispute);
    expect(checkMarkerBody('dispute-accepted', body(OTHER), facts)).toBeUndefined();
    expect(checkMarkerBody('dispute-accepted', body(PUSHED), facts)).toBeUndefined();
    expect(checkMarkerBody('dispute-accepted', body('f'.repeat(40)), facts)).toContain(
      'commit of this run',
    );
  });

  it('[ECK-10] a used round number gives the highest plus one', () => {
    const markers = itemMarkersOf(
      sampleSnapshot({
        issueComments: [
          comment(1, 'PLAN READY round=1 planner=a model=m'),
          comment(2, 'PLAN READY round=3 planner=a model=m'),
          comment(3, 'PLAN READY round=2 planner=a model=m'),
        ],
        pullComments: [
          comment(4, verdictBody('code-review', 1, HEAD)),
          comment(5, verdictBody('code-review', 2, HEAD)),
        ],
      }),
    );
    expect(expectedMarkerRound(markers, 'PLAN READY')).toBe(4);
    expect(expectedVerdictRound(markers, 'code-review')).toBe(3);
    expect(expectedVerdictRound(markers, 'plan-review')).toBe(1);
  });

  it('[ECK-11] claim, released, trace, answer and review-grant are never posted', () => {
    for (const line of [
      'CLAIM stage=x',
      'RELEASED stage=x',
      'TRACE worker=x',
      'ANSWER (owner, today): x',
      'REVIEW GRANT stage=x',
    ]) {
      expect(markerKeyOfLine(line)).toBe('never');
      expect(checkMarkerBody('plan-gap', line, factsOf())).toContain('agent-director only');
    }
    expect(NEVER_POSTED).toContain('review-grant');
  });

  it('[ECK-12] a RED READY sha that is not the pushed head is refused', () => {
    const body = `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${OTHER}`;
    expect(checkMarkerBody('tests-ready', body, factsOf({ state: 'red' }))).toContain('sha=');
  });

  it('[ECK-13] PLAN READY with sha= is refused', () => {
    const body = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${PUSHED}`;
    expect(checkMarkerBody('plan-ready', body, factsOf({ state: 'plan' }))).toContain('sha=');
    expect(
      checkMarkerBody('plan-ready', body.replace(` sha=${PUSHED}`, ''), factsOf({ state: 'plan' })),
    ).toBeUndefined();
  });

  it('[ECK-14] another reviewer, independence, author-model, stage or ROUND line is refused', () => {
    const facts = factsOf(REVIEW);
    const bad = [
      { reviewer: 'someone/else/slot' },
      { independence: 'same-vendor' },
      { 'author-model': 'other' },
      { stage: 'red-review' },
      { roundLine: '5' },
    ];
    for (const patch of bad) {
      expect(
        checkMarkerBody('verdict-approved', verdictBody('code-review', 1, HEAD, patch), facts),
      ).toBeDefined();
    }
  });

  it('[ECK-15] a none body that starts with a marker word is refused', () => {
    expect(checkMarkerBody('none', 'VERDICT: APPROVED\nROUND: 1', factsOf())).toContain(
      'marker word',
    );
    expect(checkMarkerBody('none', 'The stop is in the plan.', factsOf())).toBeUndefined();
  });

  it('[ECK-16] stage labels, foreign picked-by labels and a remove-label of wait:owner without a settled comment are refused', () => {
    const facts = factsOf({ state: 'decide' });
    expect(checkLabel('add-label', 'stage:green', facts)).toContain('swap-state-label');
    expect(checkLabel('add-label', 'picked-by:codex', facts)).toContain('not a label');
    expect(
      checkLabel('remove-label', 'wait:owner', { ...facts, labels: ['wait:owner'] }),
    ).toContain('follows a settled comment');
    expect(checkLabel('add-label', 'wait:owner', facts)).toBeUndefined();
    expect(checkLabel('add-label', 'picked-by:claude', facts)).toBeUndefined();
  });

  it('[ECK-17] a PR body without Closes, with a changed RED-SHA in green or a wrong RED-SHA in red review is refused', () => {
    const closes = `Closes #${String(SAMPLE_ISSUE)}`;
    const ready = [comment(1, `RED READY round=1 worker=w model=m sha=${OTHER}`)];
    expect(checkPrBody('no closes', factsOf(), false, false)).toContain('Closes');
    expect(checkPrBody(`${closes}\nRED-SHA: ${HEAD}`, factsOf(), false, false)).toContain(
      'RED-SHA',
    );
    expect(checkPrBody(`${closes}\nRED-SHA: ${OTHER}`, factsOf(), false, false)).toBeUndefined();
    expect(
      checkPrBody(
        `${closes}\nRED-SHA: ${HEAD}`,
        factsOf({ state: 'red-review' }, ready),
        false,
        false,
      ),
    ).toContain('RED-SHA');
    expect(
      checkPrBody(
        `${closes}\nRED-SHA: ${OTHER}`,
        factsOf({ state: 'red-review' }, ready),
        false,
        false,
      ),
    ).toBeUndefined();
    expect(
      checkPrBody(`${closes}\nRED-SHA: ${OTHER}`, factsOf({ state: 'red' }), true, true),
    ).toContain('no RED-SHA');
    expect(checkPrBody(closes, factsOf({ state: 'red' }), true, false)).toContain('draft');
  });

  it('[ECK-18] a review with APPROVE or another commit_id is refused', () => {
    const facts = factsOf(REVIEW);
    const review = {
      commit_id: HEAD,
      event: 'COMMENT',
      body: 'x',
      comments: [{ path: 'a.ts', line: 3, side: 'RIGHT', body: 'y' }],
    };
    expect(checkReviewFile(review, facts)).toBeUndefined();
    expect(checkReviewFile({ ...review, event: 'APPROVE' }, facts)).toContain('COMMENT');
    expect(checkReviewFile({ ...review, commit_id: OTHER }, facts)).toContain('commit_id');
    expect(
      checkReviewFile(
        { ...review, comments: [{ path: 'a.ts', line: 1.5, side: 'RIGHT', body: 'y' }] },
        facts,
      ),
    ).toContain('integer line');
  });

  it('[ECK-19] a wrong status description, or success after changes, is refused', () => {
    const status = (
      state: 'success' | 'pending' | 'failure',
      description: string,
    ): Extract<ResultEffect, { kind: 'verdict-status' }> => ({
      kind: 'verdict-status',
      state,
      description,
    });
    const facts = factsOf(REVIEW);
    const text = `APPROVED round 2 by ${SAMPLE_MODEL}`;
    expect(checkVerdictStatus(status('success', text), true, 2, facts)).toBeUndefined();
    expect(checkVerdictStatus(status('success', 'fine'), true, 2, facts)).toContain('description');
    expect(
      checkVerdictStatus(
        status('success', `CHANGES REQUESTED round 2 by ${SAMPLE_MODEL}`),
        false,
        2,
        facts,
      ),
    ).toContain('does not go');
    expect(checkVerdictStatus(status('success', text), true, 3, facts)).toContain('round 3');
    expect(checkVerdictStatus(status('success', text), undefined, 2, facts)).toContain(
      'verdict comment',
    );
  });

  it('[ECK-20] a close comment without Verified: {{url:k}} is refused', () => {
    const close = (
      reason: 'completed' | 'not planned',
      text: string,
    ): Extract<ResultEffect, { kind: 'close-issue' }> => ({
      kind: 'close-issue',
      reason,
      comment: text,
    });
    expect(checkCloseComment(close('completed', 'Verified: {{url:1}}'), 1)).toBeUndefined();
    expect(checkCloseComment(close('not planned', 'Not needed: {{url:1}}'), 1)).toBeUndefined();
    expect(checkCloseComment(close('completed', 'done'), 1)).toContain('Verified');
    expect(checkCloseComment(close('completed', 'Verified: {{url:1}}'), undefined)).toContain(
      'no approving',
    );
  });

  it('[ECK-21] a new issue with stage:plan or an open title is refused', () => {
    const issue = (
      title: string,
      labels: readonly string[],
    ): Extract<ResultEffect, { kind: 'file-issue' }> => ({
      kind: 'file-issue',
      id: 'f1',
      title,
      bodyFile: 'bodies/0.md',
      labels,
    });
    expect(checkNewIssue(issue('t', ['priority:P2', 'scope:tools']), [])).toBeUndefined();
    expect(checkNewIssue(issue('t', ['stage:plan']), [])).toContain('stage:plan');
    expect(checkNewIssue(issue('t', []), ['t'])).toContain('open issue');
    expect(checkNewIssue(issue('t', ['stage:decide']), [])).toContain('kind:decision');
    expect(checkNewIssue(issue('t', ['stage:decide', 'kind:decision']), [])).toBeUndefined();
  });

  it('[ECK-22] a system-change item is kept out of the queue by the labels fact', () => {
    const facts = factsOf({ state: 'merge', labels: ['system-change'] });
    expect(facts.labels).toContain('system-change');
    expect(checkMarkerBody('queued', `QUEUED sha=${HEAD}`, facts)).toBeUndefined();
  });

  it('[ECK-23] no-verify= without system-change is refused, with it accepted', () => {
    const body = `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${PUSHED} no-verify=lint`;
    expect(checkMarkerBody('tests-ready', body, factsOf({ state: 'red' }))).toContain(
      'system-change',
    );
    expect(
      checkMarkerBody('tests-ready', body, factsOf({ state: 'red', labels: ['system-change'] })),
    ).toBeUndefined();
  });

  it('[ECK-24] an unresolved placeholder is listed', () => {
    const ids = { issues: new Map<string, number>(), urls: new Map<number, string>() };
    expect(resolvePlaceholders('{{issue:f9}} and {{url:3}}', ids)).toStrictEqual({
      unresolved: ['{{issue:f9}}', '{{url:3}}'],
    });
  });

  it('[ECK-25] a two-line verdict names line 3', () => {
    const body = 'VERDICT: APPROVED\nROUND: 1';
    expect(checkMarkerBody('verdict-approved', body, factsOf(REVIEW))).toContain('line 3');
  });

  it('[ECK-26] a CRLF first line is the same marker', () => {
    expect(markerKeyOfLine('MERGE CONFLICT\r')).toBe('conflict');
    expect(checkMarkerBody('conflict', 'MERGE CONFLICT\r\nthe body', factsOf())).toBeUndefined();
  });

  it('[ECK-27] a key of markers.md with no pattern and not in NEVER_POSTED is listed', () => {
    const keys = ['plan-ready', 'brand-new-marker', 'trace'];
    expect(uncoveredKeys(keys)).toStrictEqual(['brand-new-marker']);
    const texts = markerTextsOf(
      readFileSync(path.join(ROOT, 'ai-sdlc/common-knowledge/tracker/markers.md'), 'utf8'),
    );
    const missing: readonly MarkerKey[] = [];
    expect(uncoveredKeys(texts.keys())).toStrictEqual(missing);
  });
});
