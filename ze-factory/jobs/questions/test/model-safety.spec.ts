import { describe, expect, it } from '@rstest/core';
import { ask, comment, decide, modelWorld, wait, WAIT } from './support/model-world.ts';
const OWN = 'Asked by the job `questions`.';
describe('question routing safeguards', () => {
  it('[QMS-01] ignores fenced question headings and example numbers', async () => {
    for (const fence of ['~~~', '```']) {
      const w = modelWorld({
        comments: {
          1: [comment(1, ['## Q46: real?', fence, '## Q47: example?', fence].join('\n'))],
        },
      });
      const result = await w.run();
      expect(result.items).toMatchObject([{ question: 'Q46' }]);
      expect(result.items[0]?.['text']).not.toContain('Q47');
      expect((await w.run()).items).toEqual([]);
      const plain = modelWorld({
        comments: { 1: [comment(1, ['QUESTION', fence, '## Q47: example?', fence].join('\n'))] },
      });
      expect((await plain.run()).items).toEqual([]);
    }
  });
  it('[QMS-02] sends only the newest visible section of each number', async () => {
    for (const format of ['## Q', '**Q']) {
      const end = format === '## Q' ? ':' : ':**';
      const newer = `${format}46${end} latest?`;
      const other = `${format}47${end} other?`;
      const body = [
        'QUESTION',
        `${format}46${end} old?`,
        other,
        'details',
        newer,
        'new details',
      ].join('\n');
      const w = modelWorld({ comments: { 1: [comment(1, body)] } });
      expect((await w.run()).items).toMatchObject([
        { question: 'Q46', text: `${newer} new details` },
      ]);
      expect((await w.run()).items).toMatchObject([{ question: 'Q47', text: `${other} details` }]);
    }
  });
  it('[QMS-03] retains a stuck hash while showing only currently eligible work', async () => {
    const w = modelWorld({ comments: {} });
    for (let i = 0; i < 3; i++) await w.run(false);
    await w.run();
    expect(w.body()).toContain('no-question:1');
    w.change(1, { labels: [] });
    await w.run();
    expect(w.body()).not.toContain('no-question:1');
    w.change(1, { labels: [WAIT] });
    expect((await w.run()).kind).toBe('done');
    expect(w.body()).toContain('no-question:1');
    w.change(1, { title: 'updated' });
    expect((await w.run()).kind).toBe('ask-model');
    expect(w.body()).not.toContain('no-question:1');
  });
  it('[QMS-04] holds the job’s open question after a wait ends before a quorum check', async () => {
    const w = modelWorld({
      issues: [decide(1, { labels: ['kind:decision', 'stage:decide', WAIT] })],
      comments: { 1: [ask(46, 8, `which?\n${OWN}`)] },
    });
    expect((await w.run()).items).toEqual([]);
    w.change(1, { labels: ['kind:decision', 'stage:decide'] });
    expect((await w.run()).items).toEqual([]);
    expect((await w.run()).items).toEqual([]);
    w.tracker.addComment(1, comment(3, 'ANSWER Q46 (owner, x): A.', 5));
    w.change(1, {});
    expect((await w.run()).items).toMatchObject([{ kind: 'quorum' }]);
  });
  it('[QMS-05] waits for a successful scan of every waiting issue before starting any model', async () => {
    const w = modelWorld({ issues: [wait(), wait(2), decide(3)] });
    w.tracker.failNext('comments', 'ambiguous-write');
    expect((await w.run()).items).toEqual([]);
    expect(w.kit.stored.value).not.toHaveProperty('sent');
    expect((await w.run()).items).toHaveLength(3);
    w.change(1, { title: 'again' });
    w.change(2, { title: 'also' });
    w.tracker.failNext('labelTimes', 'ambiguous-write');
    expect((await w.run()).items).toEqual([]);
    expect((await w.run()).items).toHaveLength(2);
  });
});
