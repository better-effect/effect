import { describe, it, expect } from '@rstest/core';
import { questionsJob } from '../src/job.ts';
import {
  ago,
  ask,
  comment,
  decide,
  wait,
  modelWorld,
  WAIT,
  HOUR,
  PAGES,
} from './support/model-world.ts';
const VOTE = 'QUORUM short asker=one picked=none roster=two missing=2';
const OWN = 'Asked by the job `questions`.';
describe('question routing eligibility', () => {
  it('[QMI-01] sends the question number, one-line text and page', async () => {
    const r = await modelWorld().run();
    expect(r.items).toMatchObject([
      {
        number: 1,
        kind: 'open-question',
        page: PAGES['open-question'],
        question: 'Q46',
        labels: [WAIT],
        title: 'Issue 1',
        never: null,
        updatedAt: ago(1),
      },
    ]);
    expect(r.items[0]?.['text']).toContain('which?');
  });
  it('[QMI-02] protects every Never, act, merge and reference to another issue', async () => {
    for (const body of [
      '## Q46: which?\nNever: person-acts',
      '## Q46: which?\nNever: unknown',
      'NEEDS-HUMAN escalation',
      'READY FOR OWNER MERGE sha=abc',
      'NEEDS-HUMAN: this waits for Q46 on #9',
    ]) {
      const r = await modelWorld({
        comments: { 1: [comment(1, body)] },
        pages: { 'open-question': 'q.md', 'no-question': 'n.md' },
      }).run();
      expect(r.items, body).toEqual([]);
    }
    for (const issue of [
      wait(1, { body: 'Never: secret' }),
      wait(1, { labels: [WAIT, 'system-change'] }),
    ]) {
      const r = await modelWorld({ issues: [issue], pages: { 'open-question': 'q.md' } }).run();
      expect(r.items).toEqual([]);
    }
  });
  it('[QMI-03] skips a model decision when routing a wait', async () => {
    const r = await modelWorld({
      issues: [wait(1, { labels: [WAIT, 'decided-by:models'] })],
      pages: { 'open-question': 'q.md' },
    }).run();
    expect(r.kind).toBe('done');
  });
  it('[QMI-04] sends an unexplained wait, excluding human and special issues', async () => {
    const labels = ['epic', 'kind:decision', 'kind:person-built', 'kind:tracking', 'system-change'];
    const issues = [
      wait(),
      ...labels.map((l, i) => wait(i + 2, { labels: [WAIT, l] })),
      wait(7, { body: 'Never: special' }),
      wait(8, { title: 'Q48: which?' }),
      wait(9, { body: '## What a person does' }),
      wait(10, { body: 'QUESTION: which?' }),
    ];
    expect((await modelWorld({ issues, comments: {} }).run()).items).toMatchObject([
      { number: 1, kind: 'no-question', question: null },
    ]);
  });
  it('[QMI-05] requires 24 full hours before a vote check', async () => {
    const r = await modelWorld({
      issues: [decide(), decide(2, { createdAt: ago(24 - 1 / HOUR) })],
      comments: {},
    }).run();
    expect(r.items).toMatchObject([{ number: 1, kind: 'quorum', page: PAGES.quorum }]);
  });
  it('[QMI-09] [QMM-27] uses the edited time of the newest trusted quorum marker and holds human work', async () => {
    const latest = { ...comment(4, VOTE, 5), updatedAt: ago(0.5) };
    const comments = {
      1: [latest, comment(6, VOTE, 2)],
      2: [comment(7, 'NEEDS-HUMAN: help')],
      3: [{ ...latest, trusted: false }],
    };
    const r = await modelWorld({
      issues: [
        decide(),
        decide(2),
        decide(3),
        decide(4, { body: 'Never: permission' }),
        decide(5, { body: '## What a person does' }),
      ],
      comments,
    }).run();
    expect(r.items).toMatchObject([{ number: 3 }]);
  });
  it('[QMI-10] a Never question is for its cause only', async () => {
    const r = await modelWorld({
      pages: PAGES,
      comments: { 1: [ask(46, 8, 'which?\nNever: signing')] },
    }).run();
    expect(r.items).toMatchObject([{ kind: 'cause', question: 'Q46', never: 'signing' }]);
  });
  it('[QMI-11] ignores a question with no number, even in an older period', async () => {
    for (const off of [ago(8), ago(12)]) {
      expect(
        (await modelWorld({ comments: { 1: [comment(1, 'QUESTION: which?')] }, off }).run()).items,
      ).toEqual([]);
    }
  });
  it('[QMI-12] [QMM-20] validates the page names and skips missing pages', async () => {
    expect((await modelWorld({ pages: {} }).run()).items).toEqual([]);
    expect(questionsJob.optionProblems?.({ pages: PAGES })).toEqual([]);
    for (const pages of [{ bad: 'x.md' }, { quorum: '' }, { quorum: '../escape.md' }]) {
      expect(questionsJob.optionProblems?.({ pages }).join(' ')).toContain('pages.');
    }
  });
  it('[QMI-13] routes one question at a time even with several questions in one comment', async () => {
    for (const answer of [true, false]) {
      const w = modelWorld({
        comments: { 1: [comment(1, 'QUESTION\n## Q46: old?\n## Q47: another?')] },
      });
      expect((await w.run()).items).toMatchObject([{ question: 'Q46' }]);
      if (answer) {
        w.tracker.addComment(1, comment(2, 'SETTLED by DL-1: Q46 is done.', 5));
        w.change(1, {});
      }
      expect((await w.run()).items).toMatchObject([{ question: 'Q47' }]);
      expect((await w.run()).items).toEqual([]);
    }
  });
  it('[QMI-14] reopened or edited questions already answered belong to the owner', async () => {
    const settled = comment(3, 'SETTLED by DL-1: Q46 is done.', 7);
    for (const notes of [
      [ask(), settled, comment(4, 'CORRECTION: Q46 stays open', 6)],
      [{ ...ask(), updatedAt: ago(5) }, settled],
      [ask(), comment(3, 'ANSWER Q46 (owner, x): A.', 7), comment(5, 'I reopen Q46', 6)],
    ]) {
      expect(
        (await modelWorld({ pages: PAGES, comments: { 1: notes } }).run()).items,
      ).toMatchObject([{ kind: 'cause', question: 'Q46' }]);
    }
  });
  it('[QMI-15] [QMM-16] an answered Never decision can lack enforcement, a system change cannot go out', async () => {
    const answer = comment(2, 'ANSWER Q46 (owner, x): A. Recorded as DL-23.', 6);
    const base = wait(1, { labels: ['kind:decision'], title: 'Q46: which?' });
    const issues = [
      base,
      { ...base, number: 2, labels: ['kind:decision', 'system-change'] },
      { ...base, number: 3 },
      decide(4),
    ];
    const r = await modelWorld({
      issues,
      comments: { 1: [ask(46, 9, 'which?\nNever: permission'), answer], 2: [answer], 3: [ask()] },
    }).run();
    expect(r.items).toMatchObject([
      { number: 4, kind: 'quorum' },
      { number: 1, kind: 'enforcement' },
    ]);
  });
  it('[QMI-16] [QMM-24] sends the latest question with flat, bounded text and title', async () => {
    const title = 'x'.repeat(500);
    const latest = ask(46, 4, `newest?\n${'z'.repeat(3000)}`);
    const r = await modelWorld({
      issues: [wait(1, { title })],
      comments: { 1: [latest, ask()] },
    }).run();
    expect(r.items).toHaveLength(1);
    const item = r.items[0];
    expect(item?.['title']).toHaveLength(256);
    expect(item?.['text']).toHaveLength(2000);
    expect(item?.['text']).toContain('newest?');
    expect(item?.['text']).not.toContain('\n');
  });
  it('[QMI-17] distinguishes its own signature from examples and later human text', async () => {
    const own = ask(46, 8, `which?\n${OWN}`);
    const issues = [wait(), wait(2), wait(3), wait(4)];
    const r = await modelWorld({
      issues,
      comments: {
        1: [own],
        2: [ask(46, 8, `which?\nExample ${OWN}`)],
        3: [ask(46, 8, `which?\n~~~\n${OWN}\n~~~`)],
        4: [own, ask(46, 3, 'updated?')],
      },
    }).run();
    expect(r.items.map((item) => item['number'])).toEqual([2, 3, 4]);
  });
});

it('reserves reopened decisions, previously settled questions and body-only owner requests at quorum', async () => {
  const w = modelWorld({
    issues: [
      decide(1),
      decide(2),
      decide(3, { body: 'NEEDS-HUMAN: this waits for Q46 on #9' }),
      decide(4, { body: 'READY FOR OWNER MERGE sha=abc' }),
      decide(5),
    ],
    reopened: [1],
    comments: {
      2: [
        ask(),
        comment(3, 'SETTLED by DL-1: Q46 is done.', 7),
        comment(4, 'CORRECTION: Q46 stays open', 6),
      ],
    },
  });
  expect((await w.run()).items).toMatchObject([{ number: 5, kind: 'quorum' }]);
  expect((await w.run()).items).toStrictEqual([]);
});

it('caches a confirmed reopened decision and retries an unread standing', async () => {
  for (const rights of [[], ['route-questions']]) {
    const w = modelWorld({ issues: [decide()], comments: {}, rights, reopened: [1] });
    w.tracker.failNext('issueStanding', 'temporarily unavailable');
    for (let i = 0; i < 3; i++) expect((await w.run()).items).toStrictEqual([]);
    expect(w.tracker.calls.filter((call) => call.method === 'issueStanding')).toHaveLength(2);
  }
});
