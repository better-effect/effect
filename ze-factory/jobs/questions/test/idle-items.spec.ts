import { describe, it, expect } from '@rstest/core';
import { boardIssue } from '@better-effect/zf-job-contract/testkit';
import { idleFactsOf, idleCandidates } from '../src/idle-items.ts';
import type { IdleInput } from '../src/idle-items.ts';
import { ago, at, drops, pair, red, when } from './support/queue-world.ts';
const facts = (over: Partial<IdleInput> = {}) =>
  idleFactsOf({
    stage: 'red',
    issue: red(),
    labelled: at(6),
    freed: 0,
    comments: [],
    blockers: [],
    ...over,
  });
const byPerson = red(1, ['kind:person-built']);
const approved = when(1, 2, 'VERDICT: APPROVED');
const ready = when(2, 3, 'RED READY round=1 worker=a model=x sha=b');
const asked = when(3, 1, 'VERDICT: CHANGES_REQUESTED');
const claim = (lease: string) => when(4, 4, `CLAIM stage=red worker=a lease-until=${lease}`);
const issueAt = (stage: string) => boardIssue(1, [`stage:${stage}`]);
const review = (comments: IdleInput['comments']) => facts({ stage: 'red-review', comments })?.why;
describe('work without a taker', () => {
  it('[QIT-01] starts from the stage', () => {
    expect(facts()).toMatchObject({ since: at(6), why: 'no reason known' });
  });
  it('[QIT-02] uses the newer of release and label', () => {
    const comments = pair(1);
    expect(facts({ comments })?.since).toBe(Date.parse(comments.at(-1)?.createdAt ?? ''));
    expect(facts({ comments, labelled: at(2) })?.since).toBe(at(2));
  });
  it('[QIT-03] claim expiry is bounded by an hour after the last edit', () => {
    expect(facts({ comments: [claim(ago(1))] })?.since).toBe(at(3));
    expect(facts({ comments: [claim(ago(3.5))] })?.since).toBe(at(3.5));
    expect(facts({ comments: [claim('bad')] })?.since).toBe(at(4));
  });
  it('[QIT-04] limits person-built reasons to author stages', () => {
    for (const stage of ['red', 'green'])
      expect(facts({ stage, issue: byPerson })?.why).toContain('a person builds it');
    for (const stage of ['plan-review', 'red-review', 'code-review', 'merge'])
      expect(facts({ stage, issue: byPerson })?.why).toBe('no reason known');
  });
  it('[QIT-05] newer verdicts take precedence without a release', () => {
    expect(review([ready, approved])).toContain('review approved');
    expect(review([asked, ready, approved])).toContain('review asked for changes');
  });
  it('[QIT-06] stale, untrusted or non-review verdicts do not count', () => {
    expect(review([when(4, 4, asked.body), ready])).toBe('no reason known');
    expect(review([{ ...approved, trusted: false }])).toBe('no reason known');
    expect(facts({ comments: [asked] })?.why).toBe('no reason known');
    for (const h of [6, 7]) expect(review([when(4, h, asked.body)])).toBe('no reason known');
  });
  it('[QIT-07] reports zero, one and two votes', () => {
    const vote = (vendor: string, id: number) =>
      when(id, 1, `PICK option=a vendor=${vendor} model=m run=x confidence=high: yes`);
    const a = vote('anthropic', 1);
    const b = vote('openai', 2);
    expect(facts({ stage: 'decide' })?.why).toBe('no model voted yet');
    expect(facts({ stage: 'decide', comments: [a] })?.why).toContain('only anthropic voted');
    expect(facts({ stage: 'decide', comments: [b, a] })?.why).toContain(
      'anthropic and openai voted',
    );
  });
  it('[QIT-08] reports an expired claim and abnormal releases', () => {
    expect(facts({ comments: [claim(ago(3))] })?.why).toContain('ran out');
    for (const reason of ['stopped', 'blocked'])
      expect(facts({ comments: pair(1, reason) })?.why).toContain(reason);
    for (const reason of ['handoff', 'waiting', 'done'])
      expect(facts({ comments: pair(1, reason) })?.why).toBe('no reason known');
  });
  it('[QIT-09] includes stages after plan and decide', () => {
    const valid = [
      'plan-review',
      'red',
      'red-review',
      'green',
      'code-review',
      'merge',
      'decide',
    ].map(issueAt);
    expect(idleCandidates([...valid, issueAt('plan'), boardIssue(9, [])])).toHaveLength(7);
  });
  it('[QIT-10] excludes owner work, epics, tracking and polish issues', () => {
    const held = red(8, ['wait:ci'], { blockedBy: 1 });
    expect(
      idleCandidates([
        held,
        ...['wait:owner', 'epic', 'kind:tracking', 'kind:process-polish'].map((l) => red(2, [l])),
      ]),
    ).toEqual([held]);
  });
  it('[QIT-11] takes a later wait end', () => {
    expect(facts({ freed: at(3) })?.since).toBe(at(3));
    expect(facts({ freed: at(9) })?.since).toBe(at(6));
  });
  it('[QIT-12] takes the latest blocker close in either order', () => {
    const blockers = [5, 3].map((h) => ({ open: false, number: h, labels: [], closedAt: ago(h) }));
    for (const list of [blockers, blockers.toReversed()])
      expect(facts({ blockers: list })?.since).toBe(at(3));
  });
  it('[QIT-13] five failures replace the idle reason but four do not', () => {
    expect(facts({ comments: drops(5) })?.drops?.count).toBe(5);
    expect(facts({ comments: drops(4) })?.drops).toBeUndefined();
  });
  it('[QIT-14] release of a hold starts the count again', () => {
    expect(facts({ comments: drops(5), freed: at(2.6) })?.drops).toBeUndefined();
    expect(
      facts({
        comments: drops(5),
        blockers: [{ open: false, number: 8, labels: [], closedAt: ago(2.6) }],
      })?.drops,
    ).toBeUndefined();
  });
  it('[QIT-15] a person runs author stages only', () => {
    expect(facts({ comments: drops(5), issue: byPerson })?.drops).toBeUndefined();
    expect(facts({ stage: 'red-review', comments: drops(5), issue: byPerson })?.drops?.count).toBe(
      5,
    );
  });
  it('[QIT-16] prioritizes hotfix and P0 and defaults to P2', () => {
    const issues = [
      red(3),
      red(4, ['priority:P3'], { blocking: 1 }),
      red(2, ['priority:P0']),
      red(1, ['priority:hotfix']),
    ];
    expect(idleCandidates(issues).map((i) => i.number)).toEqual([1, 2, 3, 4]);
  });
  it('[QIT-17] held work names blockers ahead of dropped runs', () => {
    const blockers = [2, 3].map((number) => ({ number, open: true, labels: [] }));
    const held = facts({ stage: 'merge', blockers, comments: drops(5) });
    expect(held?.why).toMatch(/#2.*#3/u);
    expect(held?.held).toBe(true);
    expect(held?.drops).toBeUndefined();
  });
});
