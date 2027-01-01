import { describe, it, expect } from '@rstest/core';
import { ago, ask, comment, wait, modelWorld, RIGHT, WAIT, PAGES } from './support/model-world.ts';
const KEY = 'Cause: 2-words (Q46)';
const LINE = '- Cause `2-words`: 2 questions. One answer can fit several.';
const END = 'SETTLED by model-decisions: Q46 goes to decision #12.';
const SENTENCE = '`wait:owner` is removed.';
const BOTH = [RIGHT, 'take-wait-off', 'take-settled-wait-off'];
const pair = () => [ask(), comment(2, KEY, 7)];
describe('shared causes and release proof', () => {
  it('[QCG-01] [QCG-04] [QCG-06] [QCG-07] [QCG-08] [QMM-19] groups the latest key within its part and preserves ticks across reads', async () => {
    const issues = [wait(), wait(2), wait(3), wait(4)];
    const comments = {
      1: pair(),
      2: [
        ask(),
        { ...comment(4, KEY, 10), updatedAt: ago(5) },
        comment(3, 'Cause: other (Q46)', 6),
      ],
      3: [ask(46, 8, 'which?\nNever: person-acts'), comment(4, KEY, 6)],
    };
    const w = modelWorld({ issues, comments, pages: PAGES });
    const r = await w.run();
    expect(w.body()).toContain(LINE);
    expect(r.causes).toMatchObject([{ key: '2-words', count: 3, title: 'Issue 1' }]);
    const ticked = w.body().replace('[ ] [#1]', '[x] [#1]');
    const next = modelWorld({ issues, comments, old: ticked, stored: w.kit.stored.value });
    await next.run();
    expect(next.body()).toBe(ticked);
    next.tracker.addComment(2, comment(6, END, 2));
    next.change(2, {});
    await next.run();
    expect(next.body()).not.toContain(LINE);
  });
  it('[QCG-02] [QCG-03] rejects loose syntax, stale keys and untrusted comments', async () => {
    for (const bad of [
      comment(2, KEY, 10),
      { ...comment(2, KEY, 5), trusted: false },
      ...['A', 'a-b-c-d-e-f-g', 'a'.repeat(61)].map((key) => comment(2, `Cause: ${key} (Q46)`, 5)),
      comment(2, `${KEY}\nextra`, 5),
      comment(2, KEY.replace('46', '47'), 5),
    ]) {
      const w = modelWorld({ pages: { cause: 'key.md' }, comments: { 1: [ask(), bad] } });
      expect((await w.run()).items).toMatchObject([{ kind: 'cause' }]);
    }
  });
  it('[QCG-05] [QMM-12] gates take precedence and gate keys join them once', async () => {
    const w = modelWorld({
      issues: [wait(), wait(2)],
      comments: {
        1: [ask(46, 9, 'why frozen-paths?'), comment(1, KEY, 6)],
        2: [ask(), comment(2, 'Cause: gate-frozen-paths (Q46)', 6)],
      },
      gates: ['frozen-paths'],
      pages: PAGES,
    });
    const r = await w.run();
    expect(r.causes).toMatchObject([{ key: 'gate-frozen-paths', count: 2 }]);
    expect(w.body()).toContain('Gate `frozen-paths`: 2 questions.');
    expect(r.items).toHaveLength(2);
  });
  it('[QMM-05] [QMM-06] [QMM-10] [QMM-11] requires exact settlement and rest, ignoring only an exact cause line', async () => {
    const full = `${END} ${SENTENCE}`;
    for (const [text, h, later, stays] of [
      [full, 1, '', true],
      [full, 2, '', false],
      [END, 3, '', true],
      [full.replace('Q46', 'the question'), 3, '', true],
      [full, 3, 'CORRECTION: Q46 stays open', true],
      [full, 3, KEY, false],
      [full, 3, `${KEY} more`, true],
      [full, 3, `${KEY}\nmore`, true],
    ] as const) {
      const comments = {
        1: [ask(), comment(2, text, h), ...(later === '' ? [] : [comment(3, later, 1)])],
      };
      const w = modelWorld({ comments, rights: BOTH });
      await w.run();
      expect(w.tracker.labelsOf(1).includes(WAIT), text + later).toBe(stays);
    }
  });
  it('[QMM-13] leaves a settled wait to the owner without the second right', async () => {
    const w = modelWorld({
      comments: { 1: [ask(), comment(2, `${END} ${SENTENCE}`, 3)] },
      rights: [RIGHT, 'take-wait-off'],
    });
    expect((await w.run()).items).toEqual([]);
    expect(w.tracker.labelsOf(1)).toContain(WAIT);
    expect(w.body()).toContain('waits for you');
  });
});
