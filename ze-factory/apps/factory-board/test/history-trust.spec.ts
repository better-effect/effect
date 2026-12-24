import { describe, expect, it } from '@rstest/core';
import { historyItem } from '../src/server/history-reader.ts';

const createdAt = '2026-01-01T12:00:00Z';
const CLAIM =
  'CLAIM stage=red worker=vl-luna-5 model=gpt-6-luna lease-until=2026-01-01T12:20:00Z head=none run=vl-luna-5@20260101T120000Z';
const PLAN = 'PLAN READY round=1 planner=luna model=claude';
const issue = {
  __typename: 'Issue',
  title: 'feat: trust',
  number: 7,
  state: 'OPEN',
  author: { login: 'alex' },
  url: 'https://github.com/better-effect/effect/issues/7',
  createdAt,
  labels: { nodes: [] },
};
const pull = {
  __typename: 'PullRequest',
  title: 'fix: trust',
  number: 9,
  state: 'OPEN',
  author: { login: 'sam' },
  url: 'https://github.com/better-effect/effect/pull/9',
  createdAt,
  labels: { nodes: [] },
  closingIssuesReferences: { nodes: [] },
};
const pageOf = (item: object, events: readonly unknown[] = []) => [
  { data: { repository: { issueOrPullRequest: { ...item, timelineItems: { nodes: events } } } } },
];
const comment = (body: string, patch: object = {}) => ({
  __typename: 'IssueComment',
  createdAt,
  author: { login: 'carol' },
  databaseId: 54,
  body,
  ...patch,
});
const review = (body: string, patch: object = {}) => ({
  __typename: 'PullRequestReview',
  submittedAt: createdAt,
  author: { login: 'carol' },
  state: 'COMMENTED',
  body,
  ...patch,
});
const momentOf = (events: readonly unknown[], item: object = issue) =>
  historyItem(pageOf(item, events))?.events[1];

describe('history reader trust: unit tests are generated from this BDD description: Given an issue comment or a pull request review read from GitHub with its author association, When the reader builds the journey, Then a marker or a known key shows as work only for an owner, member or collaborator, and an outsider or a missing association shows as a plain comment', () => {
  it('[FHT-01] a CLAIM comment of a MEMBER shows as a reservation of the worker named in the marker (valid)', () => {
    const moment = momentOf([comment(CLAIM, { authorAssociation: 'MEMBER' })]);
    expect(moment?.action).toBe('Reserved red');
    expect(moment?.actor).toBe('vl-luna-5');
    expect(moment?.marker?.kind).toBe('claim');
  });

  it('[FHT-02] OWNER and COLLABORATOR comments are trusted and the association is read without regard to case (valid)', () => {
    for (const association of ['OWNER', 'COLLABORATOR', 'member'])
      expect(momentOf([comment(CLAIM, { authorAssociation: association })])?.marker).toBeDefined();
  });

  it('[FHT-03] a CLAIM comment of an outsider shows as a plain comment of its author with no marker (invalid)', () => {
    for (const association of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR']) {
      const moment = momentOf([comment(CLAIM, { authorAssociation: association })]);
      expect(moment?.marker).toBeUndefined();
      expect(moment?.action).toBe('Commented');
      expect(moment?.actor).toBe('carol');
      expect(moment?.group).toBe('discussion');
    }
  });

  it('[FHT-04] a marker-shaped comment with no association field is untrusted and shows as a plain comment (exceptional)', () => {
    const moment = momentOf([comment(CLAIM)]);
    expect(moment?.marker).toBeUndefined();
    expect(moment?.action).toBe('Commented');
  });

  it('[FHT-05] a RELEASED and a TRACE comment of an outsider show as plain comments (invalid)', () => {
    const released =
      'RELEASED stage=red worker=vl-luna-5 lease-until=2026-01-01T12:20:00Z reason=done';
    for (const body of [released, 'TRACE worker=vl-luna-5 outcome=ok'])
      expect(momentOf([comment(body, { authorAssociation: 'NONE' })])?.action).toBe('Commented');
  });

  it('[FHT-06] a known key line of an outsider is not shown as work and keeps no worker name, while the same line of a MEMBER is (invalid and valid)', () => {
    const outsider = momentOf([comment(PLAN, { authorAssociation: 'NONE' })]);
    expect(outsider?.action).toBe('Commented');
    expect(outsider?.actor).toBe('carol');
    expect(outsider?.group).toBe('discussion');
    const member = momentOf([comment(PLAN, { authorAssociation: 'MEMBER' })]);
    expect(member?.action).toBe('Submitted a plan');
    expect(member?.actor).toBe('luna');
    expect(member?.group).toBe('work');
  });

  it('[FHT-07] a pull request review with a known key shows as work for a COLLABORATOR and as a plain review for an outsider (valid and invalid)', () => {
    const trusted = momentOf([review(PLAN, { authorAssociation: 'COLLABORATOR' })], pull);
    expect(trusted?.action).toBe('Submitted a plan');
    const outsider = momentOf([review(PLAN, { authorAssociation: 'CONTRIBUTOR' })], pull);
    expect(outsider?.action).toBe('Review · commented');
    expect(outsider?.group).toBe('code');
    expect(momentOf([review(PLAN)], pull)?.action).toBe('Review · commented');
  });

  it('[FHT-08] an outsider claim in a review shows no marker and a member claim in a review shows one (valid and invalid)', () => {
    expect(momentOf([review(CLAIM, { authorAssociation: 'MEMBER' })], pull)?.marker).toBeDefined();
    expect(momentOf([review(CLAIM, { authorAssociation: 'NONE' })], pull)?.marker).toBeUndefined();
  });

  it('[FHT-09] a comment with a non-text association or a missing author login is untrusted (exceptional)', () => {
    expect(momentOf([comment(CLAIM, { authorAssociation: 7 })])?.marker).toBeUndefined();
    expect(
      momentOf([comment(CLAIM, { authorAssociation: 'MEMBER', author: null })])?.marker,
    ).toBeUndefined();
  });
});
