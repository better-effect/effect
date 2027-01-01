import { describe, expect, it } from '@rstest/core';
import { settledCloseOf } from '../src/settled-issues.ts';
import type { SettledItem } from '../src/settled-issues.ts';
import { TRACE_486 } from './fixtures/event-issues.ts';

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
const planned = at(1, 'PLAN READY round=1 planner=a model=b', '2026-12-27T09:00:00Z');
const verdict = (body = APPROVED, createdAt = '2026-12-27T10:00:00Z', trusted = true) =>
  at(2, body, createdAt, trusted);

const item = (over: Partial<SettledItem> = {}): SettledItem => {
  const comments = over.comments ?? [verified, verdict()];
  return {
    number: 7,
    body: '',
    labels: ['stage:plan-review'],
    blockedBy: 0,
    updatedAt: comments
      .map(({ updatedAt }) => updatedAt)
      .toSorted()
      .at(-1),
    comments,
    now: NOW,
    ...over,
  };
};
const unneeded = (over: Partial<SettledItem> = {}) =>
  item({ body: 'Not needed: the docs say it', comments: [planned, verdict()], ...over });

describe('settled issues: unit tests generated from this BDD description: Given an open issue and the markers on it, When the job asks for the close that they settle, Then only an approved plan review of a verification or of a plan that concludes "Not needed" closes it', () => {
  it('[CFX-01] VERIFIED, then an approved plan review, closes as completed with the link of the verdict (valid)', () => {
    expect(settledCloseOf(item())).toStrictEqual({
      word: 'Verified',
      reason: 'completed',
      url: URL,
      createdAt: '2026-12-27T10:00:00Z',
    });
  });

  it('[CFX-02] both kinds close with stage:plan-review, as #4146, and with no stage label, and stay open with any other stage, also when the owner sets stage:plan with no word (valid, invalid)', () => {
    for (const settled of [item, unneeded]) {
      for (const labels of [['stage:plan-review', 'priority:P2'], ['priority:P2']]) {
        expect(settledCloseOf(settled({ labels }))).toMatchObject({ url: URL });
      }
      for (const labels of [
        ['stage:plan'],
        ['stage:green'],
        ['stage:plan-review', 'stage:plan'],
        ['wait:owner', 'stage:plan-review'],
      ]) {
        expect(settledCloseOf(settled({ labels }))).toBeUndefined();
      }
    }
  });

  it('[CFX-03] VERIFIED with no verdict stays open (invalid)', () => {
    expect(settledCloseOf(item({ comments: [verified] }))).toBeUndefined();
  });

  it('[CFX-04] an approved plan that concludes "Not needed" closes as not planned, also with stage:plan-review (valid)', () => {
    const expected = {
      word: 'Not needed',
      reason: 'not planned',
      url: URL,
      createdAt: '2026-12-27T10:00:00Z',
    };
    expect(settledCloseOf(unneeded())).toStrictEqual(expected);
    expect(
      settledCloseOf(
        unneeded({ labels: ['stage:plan-review'], body: 'a request\n\n## Conclusion: not needed' }),
      ),
    ).toStrictEqual(expected);
  });

  it('[CFX-05] an approved normal plan with a heading "Not needed" and file blocks stays open (invalid)', () => {
    const body = '## Conclusion: not needed\n\n### ze-factory/a/src/b.ts';
    expect(settledCloseOf(unneeded({ body }))).toBeUndefined();
  });

  it('[CFX-06] a newer PLAN READY, ANSWER, QUESTION or changes-requested verdict keeps the issue open (invalid)', () => {
    const later = [
      ['PLAN READY round=1 planner=a model=b', undefined],
      ['ANSWER (owner): no', 'text'],
      ['QUESTION why', 'question'],
      ['VERDICT: CHANGES_REQUESTED\nstage=plan-review', undefined],
    ] as const;
    for (const [body, end] of later) {
      const comments = [verified, verdict(), at(3, body, '2026-12-27T11:00:00Z')];
      expect(settledCloseOf(item({ comments }))).toBe(end);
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
    for (const settled of [item, unneeded]) {
      for (const label of ['epic', 'kind:tracking']) {
        expect(settledCloseOf(settled({ labels: ['stage:plan-review', label] }))).toBeUndefined();
      }
    }
  });

  it('[CFX-11] a text of a trusted person after the verdict keeps the issue open, and lines of a run do not (invalid, valid)', () => {
    const later = (body: string, trusted = true, time = '2026-12-27T11:00:00Z') =>
      settledCloseOf(item({ comments: [verified, verdict(), at(3, body, time, trusted)] }));
    for (const text of [
      'This is not fixed. Please keep it open.',
      'REJECTED BY A PERSON: the fault is still there',
      'Verified: no, it still fails on main.',
      'Not needed: I do not agree.',
      `Verified: ${URL}\n\nIt still fails.`,
      'Follow-up filed: #8. Keep this one open until it is done.',
      'PLAN AMENDMENT: the check moves to another file',
      'SETTLED by DL-1',
      'AC REWORD 1: the same words',
      'CLAIM: this is not fixed.',
    ]) {
      expect(later(text)).toBe('text');
    }
    expect(later('Please keep it open.', true, '2026-12-27T10:00:00Z')).toBe('text');
    for (const line of [
      'RELEASED stage=plan-review worker=a lease-until=none reason=done',
      TRACE_486,
      'Follow-up filed: #8',
      `Verified: ${URL}`,
      `Verified: ${URL}\r\n\r\n---\r\n_Generated by [a tool](https://example.org)_`,
    ]) {
      expect(later(line)).toMatchObject({ word: 'Verified' });
    }
    const edited = { ...verified, updatedAt: '2026-12-27T11:00:00Z' };
    expect(settledCloseOf(item({ comments: [edited, verdict()] }))).toBe('text');
    expect(later('Please keep it open.', false)).toMatchObject({ word: 'Verified' });
  });

  it('[CFX-12] the forms of a conclusion close the issue, in the body and the long form also in the plan marker (valid)', () => {
    const bodies = [
      'Not needed: main has it.',
      'Conclusion: not needed.',
      '# Conclusion: this issue is not needed any more',
      '## Plan conclusion: not needed',
      '### Conclusion: not needed',
      '### Conclusion: this issue is not needed',
      '#### Plan conclusion: this issue is not needed.',
      '## Conclusion: not needed\n\nMain has already shipped this.',
      'This issue is not needed. Close it.',
    ];
    for (const body of bodies) {
      expect(settledCloseOf(unneeded({ body }))).toMatchObject({ word: 'Not needed' });
    }
    const marker = { ...planned, body: `${planned.body}\n\nConclusion: this issue is not needed.` };
    expect(settledCloseOf(unneeded({ body: '', comments: [marker, verdict()] }))).toMatchObject({
      word: 'Not needed',
    });
  });

  it('[CFX-13] a heading or a sentence that only starts with "not needed", and a plan with work, stay open (invalid)', () => {
    const bodies = [
      '## Not needed\n\n- a new package\n\n## Plan\n\nChange one line.',
      'Not needed for step 1, needed for step 2.',
      'not needed yet; build it after #12',
      'Not needed: no new feature.\n\n## How\n### 1. `packages/core/src/a.ts`\nUpdate behavior.',
      'Not needed: a new file.\n\n### `README`\nUpdate behavior.',
      'Conclusion: not needed for step 1',
      'Conclusion: not needed until #12 lands',
      'a request\n\n```text\nNot needed: a sample\n```',
      '<!--\nNot needed: a note\n-->\na request',
      'Not needed: a new file.\n\n### `README`\n- What: a line',
      'Not needed: a new file.\n\n- **What:** a line',
    ];
    for (const body of bodies) expect(settledCloseOf(unneeded({ body }))).toBeUndefined();
    const marker = { ...planned, body: `${planned.body}\n\nNot needed: red review.` };
    expect(settledCloseOf(unneeded({ body: '', comments: [marker, verdict()] }))).toBeUndefined();
  });

  it('keeps conditional conclusions open through line wraps and spaces', () => {
    for (const suffix of [
      ' **until** #7 lands',
      ' _if_ #7 lands',
      '\nuntil #12 lands',
      '  for step 1',
      '\twhen this lands',
    ]) {
      const body = `Conclusion: not needed${suffix}`;
      expect(settledCloseOf(unneeded({ body }))).toBeUndefined();
      const marker = { ...planned, body: `${planned.body}\n\n${body}` };
      expect(settledCloseOf(unneeded({ body: '', comments: [marker, verdict()] }))).toBeUndefined();
    }
  });

  it('[CFX-14] a body that says who closes the issue or that it stays open holds it, also in a code block (invalid)', () => {
    for (const text of [
      'Only the owner closes this issue.',
      'Keep it open until the release.',
      '## What stays open',
      'This issue cannot be closed yet.',
      'You cant close this issue.',
      'Please dont close this issue.',
      'Nobody closes this issue but me.',
      'Don&#39;t close this issue.',
      'Don&rsquo;t close this issue.',
      'We won&#39;t close this issue.',
      'It shouldn&rsquo;t be closed now.',
      'Only the owner (D. Shekhovtsov) closes this issue.',
      'Only Mr. Shekhovtsov closes this issue.',
      '## Closing\n\nOnly the owner.',
      'Who may close this? Only the owner.',
      '## Closing\n\n<h3>Who closes this issue</h3>\n- the owner',
      'Closing this issue:\n\n- please wait\n\nThe release is on Friday.',
      'We won&#x2019;t close this issue.',
      '- Closing this issue\n\n  Who may close this? Only the owner.',
      'Can we close this?\n  Who can close it? Only the owner.',
      '## Closing\n\nThe owner&#39;s decision.',
      '## Closing\n\nThe owner&#x2019;s decision.',
      'It wonʼt close now.',
      'It won´t close now.',
      "It won\\'t close now.",
      'It won&lsquo;t close now.',
      'Close it un**t**il May.',
      'Clo&#39;se it un**t**il May.',
      'Can we close this?\n\n  We close it\n\nWho closes it\n\n1. The owner',
      '## Closing\n\n  We close it\n\nOnly the owner.',
    ]) {
      expect(settledCloseOf(item({ body: `Why.\n\n${text}` }))).toBe('sentence');
      expect(settledCloseOf(unneeded({ body: `Not needed: main has it.\n\n${text}` }))).toBe(
        'sentence',
      );
      expect(settledCloseOf(item({ body: `~~~\n${text}\n~~~` }))).toBe('sentence');
    }
  });

  it('[CFX-17] a conclusion after a sign that can hide it is no conclusion, in the body and in the plan marker, and one before it is (invalid, valid)', () => {
    const conclusion = 'Conclusion: not needed.';
    for (const sign of [
      '```\ncode\n```',
      '<!-- a note -->',
      '    code',
      '> a quote',
      '<details>',
    ]) {
      expect(settledCloseOf(unneeded({ body: `${sign}\n\n${conclusion}` }))).toBeUndefined();
      const marker = { ...planned, body: `${planned.body}\n\n${sign}\n\n${conclusion}` };
      expect(settledCloseOf(unneeded({ body: '', comments: [marker, verdict()] }))).toBeUndefined();
      expect(settledCloseOf(unneeded({ body: `${conclusion}\n\n${sign}` }))).toMatchObject({
        word: 'Not needed',
      });
    }
  });

  it('[CFX-15] an issue that changed after its last comment, with no comment about it, stays open (invalid, valid)', () => {
    const last = Date.parse('2026-12-27T10:00:00Z');
    const after = (seconds: number) => new Date(last + seconds * 1000).toISOString();
    expect(settledCloseOf(item({ updatedAt: after(60) }))).toMatchObject({ word: 'Verified' });
    for (const updatedAt of [after(61), after(5400), undefined, 'no date']) {
      expect(settledCloseOf(item({ updatedAt }))).toBe('touched');
      expect(settledCloseOf(unneeded({ updatedAt }))).toBe('touched');
    }
    const released = 'RELEASED stage=plan-review worker=a lease-until=none reason=done';
    const run = at(3, released, after(120));
    const comments = [verified, verdict(), run];
    expect(settledCloseOf(item({ comments, updatedAt: after(121) }))).toMatchObject({
      word: 'Verified',
    });
    const edited = { ...run, updatedAt: after(600) };
    expect(
      settledCloseOf(item({ comments: [verified, verdict(), edited], updatedAt: after(600) })),
    ).toMatchObject({ word: 'Verified' });
    const beat = {
      ...at(3, 'CLAIM stage=plan-review worker=a lease-until=none', after(-60)),
      updatedAt: after(600),
    };
    expect(
      settledCloseOf(item({ comments: [verified, beat, verdict()], updatedAt: after(600) })),
    ).toMatchObject({ word: 'Verified' });
    const stranger = [verified, verdict(), at(3, 'Thanks!', after(900), false)];
    expect(settledCloseOf(item({ comments: stranger, updatedAt: after(900) }))).toMatchObject({
      word: 'Verified',
    });
    const fresh = [verified, verdict(APPROVED, '2026-12-27T11:40:00Z')];
    expect(settledCloseOf(item({ comments: fresh, updatedAt: '2026-12-27T11:45:00Z' }))).toBe(
      'young',
    );
  });

  it('[CFX-16] the label blocked and an open blocker keep a settled issue open (invalid)', () => {
    for (const settled of [item, unneeded]) {
      expect(settledCloseOf(settled({ blockedBy: 1 }))).toBeUndefined();
      expect(settledCloseOf(settled({ labels: ['blocked'] }))).toBeUndefined();
    }
  });

  it('[CFX-18] [regression] the newest author marker decides, not the first one (valid, invalid)', () => {
    const later = (body: string) => at(3, body, '2026-12-27T09:30:00Z');
    const plan = later('PLAN READY round=1 planner=a model=b');
    expect(settledCloseOf(item({ comments: [verified, plan, verdict()] }))).toBeUndefined();
    const checked = later(verified.body);
    expect(settledCloseOf(item({ comments: [planned, checked, verdict()] }))).toMatchObject({
      word: 'Verified',
    });
  });
});
