import { describe, expect, it } from '@rstest/core';
import { settledCloseOf } from '../src/settled-issues.ts';
import type { SettledItem } from '../src/settled-issues.ts';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const URL = 'https://github.com/octo/repo/issues/7#issuecomment-2';
const at = (id: number, body: string, createdAt: string, trusted = true) => ({
  id,
  url: `https://github.com/octo/repo/issues/7#issuecomment-${String(id)}`,
  author: 'octo',
  createdAt,
  updatedAt: createdAt,
  body,
  trusted,
});
const APPROVED = 'VERDICT: APPROVED\nROUND: 1\nstage=plan-review reviewer=a';
const verified = at(
  1,
  'VERIFIED sha=abc1234 files=a.md command="x" findings=0',
  '2026-12-27T09:00:00Z',
);
const planned = at(
  1,
  'PLAN READY round=1 planner=a model=b\n\nNot needed: the docs say it',
  '2026-12-27T09:00:00Z',
);
const verdict = (body = APPROVED, createdAt = '2026-12-27T10:00:00Z', trusted = true) =>
  at(2, body, createdAt, trusted);

const item = (over: Partial<SettledItem> = {}): SettledItem => ({
  number: 7,
  body: '',
  labels: [],
  comments: [verified, verdict()],
  now: NOW,
  ...over,
});
const unneeded = (over: Partial<SettledItem> = {}) =>
  item({ comments: [planned, verdict()], ...over });

describe('settled issues: unit tests generated from this BDD description: Given an open issue and the markers on it, When the job asks for the close that they settle, Then only an approved plan review of a verification or of a plan that concludes "Not needed" closes it', () => {
  it('[CFX-01] VERIFIED, then an approved plan review, closes as completed with the link of the verdict (valid)', () => {
    expect(settledCloseOf(item())).toStrictEqual({
      word: 'Verified',
      reason: 'completed',
      url: URL,
    });
  });

  it('[CFX-02] the same with any stage label stays open (invalid)', () => {
    for (const label of ['stage:plan-review', 'stage:plan', 'stage:green']) {
      expect(settledCloseOf(item({ labels: [label] }))).toBeUndefined();
    }
  });

  it('[CFX-03] VERIFIED with no verdict stays open (invalid)', () => {
    expect(settledCloseOf(item({ comments: [verified] }))).toBeUndefined();
  });

  it('[CFX-04] an approved plan that concludes "Not needed" closes as not planned, also with stage:plan-review (valid)', () => {
    const expected = { word: 'Not needed', reason: 'not planned', url: URL };
    expect(settledCloseOf(unneeded())).toStrictEqual(expected);
    expect(
      settledCloseOf(unneeded({ labels: ['stage:plan-review'], body: '## Not needed' })),
    ).toStrictEqual(expected);
  });

  it('[CFX-05] an approved normal plan with a heading "Not needed" and file blocks stays open (invalid)', () => {
    const body = '## Not needed\n\n### ze-factory/a/src/b.ts\n- What: x';
    expect(settledCloseOf(unneeded({ body }))).toBeUndefined();
  });

  it('[CFX-06] a newer PLAN READY, ANSWER, QUESTION or changes-requested verdict keeps the issue open (invalid)', () => {
    const later = [
      'PLAN READY round=1 planner=a model=b',
      'ANSWER (owner): no',
      'QUESTION why',
      'VERDICT: CHANGES_REQUESTED\nstage=plan-review',
    ];
    for (const body of later) {
      const comments = [verified, verdict(), at(3, body, '2026-12-27T11:00:00Z')];
      expect(settledCloseOf(item({ comments }))).toBeUndefined();
    }
  });

  it('[CFX-07] an approval with stage=red-review or with no stage stays open (invalid)', () => {
    for (const body of ['VERDICT: APPROVED\nstage=red-review', 'VERDICT: APPROVED']) {
      expect(settledCloseOf(item({ comments: [verified, verdict(body)] }))).toBeUndefined();
    }
  });

  it('[CFX-08] a verdict of an author who is not trusted, and one that names another issue, stay open (invalid)', () => {
    const untrusted = verdict(APPROVED, '2026-12-27T10:00:00Z', false);
    const other = verdict(`${APPROVED} issue=#8`);
    expect(settledCloseOf(item({ comments: [verified, untrusted] }))).toBeUndefined();
    expect(settledCloseOf(item({ comments: [verified, other] }))).toBeUndefined();
  });

  it('[CFX-09] a verdict of 29 minutes and wait:owner keep the issue open, and 30 minutes do not (invalid, valid)', () => {
    const aged = (createdAt: string) =>
      settledCloseOf(item({ comments: [verified, verdict(APPROVED, createdAt)] }));
    expect(aged('2026-12-27T11:31:00Z')).toBe('young');
    expect(aged('2026-12-27T11:30:00Z')).toMatchObject({ word: 'Verified' });
    expect(settledCloseOf(item({ labels: ['wait:owner'] }))).toBeUndefined();
  });

  it('[CFX-10] an epic whose body says "not needed" is no candidate (invalid)', () => {
    expect(settledCloseOf(unneeded({ labels: ['epic'], body: 'Not needed' }))).toBeUndefined();
  });
});
