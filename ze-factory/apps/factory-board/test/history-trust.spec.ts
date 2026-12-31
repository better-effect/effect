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
  authorAssociation: 'MEMBER',
  url: 'https://github.com/better-effect/effect/pull/9',
  createdAt,
  labels: { nodes: [] },
  headRefName: 'feature/other',
  headRefOid: 'abc123',
  isDraft: false,
  body: 'Closes #7',
  headRepository: { nameWithOwner: 'better-effect/effect' },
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
const inferredOf = (patch: object) => historyItem(pageOf({ ...pull, ...patch }))?.inferred;

describe('history reader trust: unit tests are generated from this BDD description: Given an issue comment, a pull request review or a pull request read from GitHub with its author association and head repository, When the reader builds the journey, Then a marker or a known key shows as work only for an owner, member or collaborator, an outsider or a missing association shows as a plain comment, and a pull request without a closing reference is joined to an issue only from the same repository and with a trusted author or the issue branch', () => {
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

  it('[FHT-10] a same-repository pull of a trusted author with a closing line and no GitHub reference is linked to that issue (valid)', () => {
    expect(inferredOf({})).toBe(7);
  });

  it('[FHT-11] a pull from a fork is not linked to an issue even for a MEMBER author or the issue branch name (invalid)', () => {
    const fork = { headRepository: { nameWithOwner: 'mallory/effect' } };
    expect(inferredOf(fork)).toBeUndefined();
    expect(inferredOf({ ...fork, headRefName: 'issue-7' })).toBeUndefined();
  });

  it('[FHT-12] a pull with no head repository or a deleted fork is not linked (exceptional)', () => {
    expect(inferredOf({ headRepository: null })).toBeUndefined();
    expect(inferredOf({ headRepository: undefined })).toBeUndefined();
  });

  it('[FHT-13] a same-repository pull of an outsider on an unrelated branch is not linked, and is linked on the issue branch (invalid and valid)', () => {
    expect(inferredOf({ authorAssociation: 'NONE' })).toBeUndefined();
    expect(inferredOf({ authorAssociation: 'NONE', headRefName: 'issue-7' })).toBe(7);
  });

  it('[FHT-14] a pull with no association is untrusted, and the repository name is compared without regard to case (exceptional and valid)', () => {
    expect(inferredOf({ authorAssociation: undefined })).toBeUndefined();
    expect(inferredOf({ headRepository: { nameWithOwner: 'Better-Effect/Effect' } })).toBe(7);
  });

  it('[FHT-15] a pull whose body has no closing line is not linked and an issue is never given an inferred link (invalid)', () => {
    expect(inferredOf({ body: 'no link' })).toBeUndefined();
    expect(historyItem(pageOf(issue))?.inferred).toBeUndefined();
  });

  it('[FHT-10] a marker of the bot that acts for a login shows as work, and another bot or a user with its name does not (valid, invalid)', () => {
    const trust = { trustedLogins: [], actsFor: { 'runner-app[bot]': 'carol' } };
    const kindOf = (author: object): string | undefined => {
      const node = comment(CLAIM, { author, authorAssociation: 'NONE' });
      return historyItem(pageOf(issue, [node]), trust)?.events[1]?.marker?.kind;
    };
    const bot = { __typename: 'Bot', login: 'runner-app' };
    const actorOf = (author: object): string | undefined =>
      historyItem(pageOf(issue, [comment('text', { author })]), trust)?.events[1]?.actor;
    expect(actorOf(bot)).toBe('carol');
    expect(actorOf({ __typename: 'User', login: 'runner-app' })).toBe('runner-app');
    expect(actorOf({})).toBe('Unknown account');
    expect(kindOf(bot)).toBe('claim');
    expect(kindOf({ __typename: 'Bot', login: 'other-app' })).toBeUndefined();
    expect(kindOf({ __typename: 'User', login: 'runner-app' })).toBeUndefined();
    expect(kindOf({ __typename: 'Bot' })).toBeUndefined();
  });
});
