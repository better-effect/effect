import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import {
  numbersIn,
  recordIn,
  openNumbersOf,
  openActsOf,
  asksInBody,
  plainLinesOf,
  needsAct,
  asksLeftOf,
  endedQuestionOf,
  gateNamedIn,
  newestEndOf,
  openQuestionsOf,
  questionFactsOf,
} from '../src/index.ts';
const said = (body: string, trusted = true, hour = 10): TrackerComment => {
  const at = `2026-12-24T${String(hour).padStart(2, '0')}:00:00Z`;
  return {
    id: hour,
    body,
    trusted,
    createdAt: at,
    updatedAt: at,
    author: 'octo',
    url: `https://github.com/o/r/issues/5#issuecomment-${String(hour)}`,
  };
};
const askOf = (body: string) => questionFactsOf([said(body)]).asks[0];
const answer = (body: string) => endedQuestionOf({ kind: 'answer', body });
const settled = (body: string) => endedQuestionOf({ kind: 'settled', body });
const ask = said('## Q46: which?');
const reply = said('ANSWER Q46 (owner, x): A', true, 11);
const open = (...comments: readonly TrackerComment[]) =>
  openQuestionsOf([ask, ...comments]).map((q) => q.id);
describe('trusted questions and their replies', () => {
  it('[QLF-01] recognizes asks and acts', () => {
    expect(
      [
        'QUESTION',
        '## Q515: which?',
        'READY FOR OWNER MERGE sha=x',
        'NEEDS-HUMAN',
        'NEEDS-HUMAN escalation',
        'MODELS DISAGREE: hold',
      ].map((t) => askOf(t)?.kind),
    ).toEqual(['question', 'question', 'merge', 'act', 'act', 'act']);
  });
  it('[QLF-02] numbers are local to the heading or first six lines', () => {
    expect(
      [
        '## Q515: x',
        'QUESTION\n## Q469: x',
        'QUESTION\n**Q405 name**',
        'QUESTION Q<n>',
        'QUESTION Q#5102',
        'QUESTION\n\n\n\n\n\nQ77',
      ].map((t) => askOf(t)?.id),
    ).toEqual(['515', '469', '405', undefined, undefined, undefined]);
  });
  it('[QLF-03] only the answer forms of the owner count', () => {
    const forms = [
      'ANSWER Q46 (owner, x): A',
      'ANSWER (Q46, owner, x): A',
      'ANSWER (owner, x): Q46 A',
      'ANSWER (owner desk, owner approved Q46 A on 26 Dec; settled by DL-4): A',
      'ANSWER to the round-5 plan-review findings (worker-9)',
      'ANSWER (by decision; owner-question prep, x)',
      'ANSWER (owner-question prep, x)',
    ];
    expect(forms.map((body) => questionFactsOf([said(body)]).replies.length)).toEqual([
      1, 1, 1, 1, 0, 0, 0,
    ]);
  });
  it('requires owner attribution in the answer header', () => {
    for (const text of [
      'ANSWER Q440 (not owner, x): A.',
      'ANSWER Q440 (worker, owner, x): A.',
      'ANSWER Q440 (worker): example (owner, x): A.',
    ]) {
      expect(questionFactsOf([said(text)]).replies).toEqual([]);
    }
  });
  it('[QLF-04] Never counts in prose and headings, outside fences', () => {
    for (const line of ['person-acts', '`weakens-a-check`', 'something-new']) {
      expect(askOf(`## Q1: x\r\n\r\nNever: ${line}\r\n`)?.never).toBe(line);
    }
    for (const line of [
      '**Never:** person-acts',
      '**Never: person-acts**',
      '- Never: person-acts',
      '  Never: person-acts',
      '> Never: person-acts',
    ]) {
      expect(askOf(`## Q1: x\n\n${line}`)?.never).toBe('person-acts');
    }
    expect(askOf('## Q1: may we? Never: person-acts')?.never).toBe('person-acts');
    expect(askOf('## Q1: x\n```\nNever: x\n```')?.never).toBeUndefined();
  });
  it('[QLF-05] untrusted text has no effect', () => {
    expect(questionFactsOf([said('QUESTION', false), said(reply.body, false)])).toEqual({
      asks: [],
      replies: [],
    });
  });
  it('[QLF-06] matches whole gate names only', () => {
    expect(
      ['`frozen-paths`', 'frozen-paths', 'red-lint-types', 'frozen-paths-old'].map((t) =>
        gateNamedIn(t, ['frozen-paths', 'lint-types']),
      ),
    ).toEqual(['frozen-paths', 'frozen-paths', undefined, undefined]);
  });
  it('[QLF-07] reads the number in or directly after the answer header', () => {
    const own = [
      'ANSWER (owner, 27 Dec): **Q46: A.** Q47 follows.',
      'ANSWER Q46 (owner, x): A',
      'ANSWER (owner, Q46, x): A',
      'ANSWER (Q46, owner, x): A',
      'ANSWER (owner, 24 Dec): Q46 A',
      'ANSWER (owner): Owner decision Q46 A',
      'ANSWER (owner desk, owner approved Q46 A on x; Q99): A',
      'ANSWER (owner) Q46: A',
      'ANSWER (owner, x): Q46 A settles part of Q47',
      'ANSWER Q46 on #5 (owner, x): B',
    ];
    expect(own.map(answer)).toEqual(own.map(() => '46'));
    const none = [
      'ANSWER (owner, x): A, as in Q46',
      'ANSWER (owner; from Q46): A',
      'ANSWER (owner): B\nQ46',
      'ANSWER Q46-old (owner): A',
      'ANSWER (owner): no',
      'ANSWER (owner): A. Q46',
      'ANSWER (owner). A proposed Q46',
    ];
    expect(none.map(answer)).toEqual(none.map(() => undefined));
  });
  it('[QLF-08] titles prefer the question and omit boilerplate', () => {
    const forms = [
      '## Q46: which?',
      'QUESTION: which?',
      'QUESTION: Q<n>: which?',
      '## Q<n>: which?',
      'QUESTION Q#513\nwhich?',
      'QUESTION\n## which?',
      'QUESTION stage=green\n**which?**',
      'QUESTION\n**Question:** which?',
      'QUESTION\n## Options\n## which?',
      'QUESTION\n**What blocks**\n**which?**',
      'QUESTION\n**which?** words\n**Recommendation**',
      'QUESTION\nwhich?',
      'QUESTION\n**In plain words**\n## which?',
      'QUESTION\nQ<n>: which?',
    ];
    expect(forms.map((f) => askOf(f)?.title)).toEqual([
      'Q46: which?',
      ...forms.slice(1).map(() => 'which?'),
    ]);
  });
  it('[QLF-09] a refused tracker write is a person act', () => {
    expect(askOf('QUESTION: the tracker refused a write of run foo now')).toMatchObject({
      kind: 'act',
      never: 'person-acts',
    });
    expect(askOf('QUESTION: may the tracker refuse a write?')?.kind).toBe('question');
  });
  it('[QLF-10] a citation does not resolve a question, and an explicit reopening counts', () => {
    for (const body of ['Q46 is done', 'Q46: any news?', 'PLAN READY Q46'])
      expect(open(said(body, true, 11))).toEqual(['46']);
    expect(open(reply)).toEqual([]);
    for (const body of ['Q46 stays open', 'I reopen Q46', 'ANSWER (Q47, owner): B. Q46 stays open'])
      expect(open(reply, said(body, true, 12))).toEqual(['46']);
    expect(open(reply, said('Q46: the PR is still open', true, 12))).toEqual([]);
  });
  it('[QLF-11] distinguishes settlement from cited questions', () => {
    expect(
      [
        'SETTLED by DL-1: Q46 A',
        'SETTLED by rule: now Q46 needs no decision',
        'SETTLED by rule: option A of Q46',
        'SETTLED by RED scope (Q42, Q43), x: no',
        'SETTLED by rule: see Q46',
        'SETTLED by Q46: B',
        'SETTLED by rule: A, as in Q46',
      ].map(settled),
    ).toEqual(['46', '46', '46', undefined, undefined, undefined, undefined]);
  });
  it('[QLF-12] separates numbered headings and bold questions', () => {
    for (const questions of [
      '## Q455: A\n## Q456: B\n## Q457: C',
      '**Q455. A**\n**Q456: B**\n**Q457: C**',
    ]) {
      const body = `QUESTION\n${questions}\n- Q509\n**Q433** is x\nNever: x`;
      const asks = questionFactsOf([said(body)]).asks;
      expect(asks.map((q) => [q.id, q.never])).toEqual([
        ['455', 'x'],
        ['456', 'x'],
        ['457', 'x'],
      ]);
      expect(
        openQuestionsOf([said(body), said('ANSWER (owner): Q455 A', true, 12)]).map((q) => q.id),
      ).toEqual(['456', '457']);
      expect(questionFactsOf([said(`NEEDS-HUMAN\n${questions}`)]).asks).toHaveLength(1);
    }
  });
  it('[QLF-13] edits count at the edit time', () => {
    const edited = { ...ask, updatedAt: said('', true, 12).createdAt };
    const later = { ...reply, updatedAt: said('', true, 13).createdAt };
    expect(openQuestionsOf([edited, reply])).toHaveLength(1);
    expect(openQuestionsOf([edited, later])).toEqual([]);
    expect(open(reply, { ...edited, body: 'Q46 stays open' })).toEqual(['46']);
    expect(questionFactsOf([reply, later]).replies.map((r) => r.edited)).toEqual([false, true]);
  });
  it('[QLF-14] a reply that names another issue is no reply here (invalid, valid)', () => {
    const otherAsk = said('## Q46: which?');
    for (const head of [
      'ANSWER Q46 on #99 (owner, x): A',
      'ANSWER (owner, x): Q46 on #99: A',
      'SETTLED by DL-1: Q46 on #99 needs no reply',
    ]) {
      expect(questionFactsOf([said(head)]).replies).toStrictEqual([]);
      expect(openQuestionsOf([otherAsk, said(head, true, 11)])).toHaveLength(1);
      const own = said(head.replace('#99', '#5'), true, 11);
      expect(openQuestionsOf([otherAsk, own])).toStrictEqual([]);
    }
    const cites = said('ANSWER (owner, x): Q46, completes it (with Q35 on #493).', true, 11);
    expect(openQuestionsOf([otherAsk, cites])).toStrictEqual([]);
  });

  it('[QLF-15] a NEEDS-HUMAN that names a question and its issue waits for this question (valid, invalid)', () => {
    const forms = [
      'NEEDS-HUMAN: this item waits for Q46 on #9.',
      'NEEDS-HUMAN\n\nThe question is open already: #9, Q46.',
    ];
    for (const body of forms) expect(askOf(body)?.waitsFor).toStrictEqual({ id: '46', issue: '9' });
    for (const body of [
      'NEEDS-HUMAN: this item waits for Q46.',
      'NEEDS-HUMAN: see #9.',
      'NEEDS-HUMAN escalation stage=red runs=3\nQ46 on #9',
      'MODELS DISAGREE: Q46 on #9',
      '## Q46: as on #9?',
    ]) {
      expect(askOf(body)?.waitsFor).toBeUndefined();
    }
  });

  it('[QLF-16] for the queue any later answer, a SETTLED or a removed label ends a question with no number, and only that (valid, invalid)', () => {
    const old = said('QUESTION stage=plan\n\nwhich one?');
    const left = (...later: readonly TrackerComment[]) => asksLeftOf([old, ...later], 0).length;
    const ends = [
      'ANSWER (by decision, 4 Dec 2026): settled by existing decisions.',
      'ANSWER: A',
      'SETTLED by DL-9: no question is left',
      'UNBLOCKED (cleanup)\n\n- `wait:owner` is removed. No decision is open.',
    ];
    for (const body of ends) {
      expect(left(said(body, true, 11))).toBe(0);
      expect(newestEndOf([old, said(body, true, 11)])).toBe('2026-12-24T11:00:00Z');
      expect(left(said(body, false, 11))).toBe(1);
      expect(left(said(body, true, 9))).toBe(1);
    }
    for (const body of [
      'VERDICT: APPROVED\n\nThe text "`wait:owner` is removed." is right.',
      'PLAN READY round=2\n\nThe job writes: `wait:owner` is removed.',
      'RED READY\n\nThe case has: `wait:owner` is removed.',
      'ANSWER to the review of round 1',
      'ANSWER Q46 on #99 (owner, x): A',
      'any news?',
    ]) {
      expect(left(said(body, true, 11))).toBe(1);
    }
    const two = [said('## Q46: which?'), said('ANSWER Q46 (owner, x): A', true, 11)];
    expect(left(...two)).toBe(1);
  });

  it('[QLF-17] an act of an earlier period and a note on the own question leave the queue, and a merge marker stays (valid)', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    const kinds = (body: string, since: number) =>
      asksLeftOf([said(body)], since).map(({ kind }) => kind);
    expect(kinds('NEEDS-HUMAN: do x', 0)).toStrictEqual(['act']);
    expect(kinds('NEEDS-HUMAN: do x', now)).toStrictEqual([]);
    expect(kinds('NEEDS-HUMAN: waits for Q46 on #5', 0)).toStrictEqual([]);
    expect(kinds('READY FOR OWNER MERGE sha=x', now)).toStrictEqual(['merge']);
  });
});
describe('decision answers and records', () => {
  const issue = { title: 'Owner decision Q440 (DL-519): pending code', body: '' };
  const ended = (id: string, hour = 11) =>
    said(`ANSWER Q${id} (owner, x): A. Recorded as DL-519.`, true, hour);
  it('[QLF-18] finds all raw references and distinguishes dates and issue numbers', () => {
    const forms = [
      'Q440',
      'Q 440',
      'Q-440',
      'Question 440',
      'question 440',
      '**Q440**',
      '(Q440)',
      'Q440?',
      '## Q440: x',
      '> Q440',
      '[Q440]',
      '`Q440`',
      'Q440/441',
      'Q440 and 441',
      'Q440, 441',
      'Q440-441',
      'Q440 - 441',
      'Q440/Q441',
      'Q440 and Q441',
      'Q440-Q441',
      'Q440, Q441',
      'Q440, 9 Dec',
    ];
    expect(forms.map(numbersIn)).toEqual([
      ...Array.from({ length: 12 }, () => ['440']),
      ...Array.from({ length: 9 }, () => ['440', '441']),
      ['440'],
    ]);
    expect(numbersIn('DL-440 #440 xQ440 Question 2 Q 19 Q-11')).toEqual([]);
    expect(numbersIn('Q1, Q2 and Q3')).toEqual(['1', '2', '3']);
  });
  it('[QLF-19] allows only explicit citations under an already recorded title', () => {
    const free = [
      'use it (Q75)',
      'Q75 / DL-169',
      'Q75 (DL-169)',
      'Q770.2',
      'Q440: which?',
      'Q440 is done',
      'the result (Q75) applies',
      'Q440.2 done',
      'see Q75/DL-169',
      'take Q440',
    ];
    const held = [
      'Q75',
      'Q75?',
      '(Q75)',
      'Q75 is open',
      'see Q75 / DL-169 later',
      'Q770.2?',
      'see (Q75)?',
      'Q440 stays open',
      'Q440.2: which?',
      'Q440 part B: which?',
      'Q440 part 2?',
      'the rest of Q440 waits',
      'Q440: undecided',
      'Q440 is not settled',
      'Q440 left',
      'Q440 asked',
      'Q440: pending',
      'Q440.3 later',
      'Q440 not answered',
      'Q440 unanswered',
      'Q440 unsettled',
    ];
    const on = (body: string) => openNumbersOf({ ...issue, body }, [], '440').length;
    expect(free.filter((t) => on(t) > 0)).toEqual([]);
    expect(held.filter((t) => on(t) === 0)).toEqual([]);
    expect(openNumbersOf({ ...issue, body: 'see (Q75)' }, [])).toEqual(['440', '75']);
    expect(on('['.repeat(65000))).toBe(0);
  });
  it('[QLF-20] only the matching fence ends an example', () => {
    expect(plainLinesOf('a\n~~~~\n~~~\ninside\n```\ninside\n~~~~~\nb')).toEqual(['a', 'b']);
  });
  it('[QLF-21] requires the last trusted word about a number to answer it', () => {
    const last = ended('440', 14);
    const mark = ended('440');
    const held = [
      'Q440 stays open',
      'SETTLED by DL-1: Q440 done',
      'ANSWER Q440 on #4 (owner, x): A',
      'ANSWER Q441 (owner, x): see Q440',
      'Q440',
      '> Q440',
      '`Q440`',
    ];
    const pending = [
      'open',
      'reopen',
      'wait',
      'pending',
      'left',
      'later',
      'asked',
      'unanswered',
      'undecided',
      'unsettled',
      'not answered',
      'not decided',
      'not settled',
      '?',
    ];
    const replies = [...held, ...pending.map((s) => `${mark.body} ${s}`)].map((body) =>
      said(body, true, 12),
    );
    expect(replies.filter((c) => openNumbersOf(issue, [mark, c]).length === 0)).toEqual([]);
    expect(
      held.flatMap((body) => openNumbersOf(issue, [mark, said(body, true, 12), last])),
    ).toEqual([]);
    const cited = said('ANSWER Q441 (owner, x): see Q440', true, 12);
    expect(openNumbersOf(issue, [mark, cited])).toEqual(['440']);
    expect(openNumbersOf(issue, [mark, cited, last])).toEqual([]);
    expect(recordIn(cited.body)).toBeUndefined();
    expect(openNumbersOf(issue, [{ ...mark, trusted: false }])).toEqual(['440']);
    expect(openNumbersOf(issue, [said('ANSWER (owner, x): A')])).toEqual(['440']);
    const gone = '`wait:owner` is removed';
    const safe = ['.', ', thanks', '; OK', ' and done', ' from #5.'].map((s) => gone + s);
    safe.push(`\`open\` ${gone}. \`wait\``, '\n> still open?', '`open`', '\n~~~\nopen\n~~~');
    expect(safe.flatMap((s) => openNumbersOf(issue, [said(`${mark.body} ${s}`)]))).toEqual([]);
    expect(openNumbersOf(issue, [said(`${mark.body} \`wait:owner\``)])).toEqual(['440']);
  });
  it('[QLF-22] consumes one distinct answer for each act', () => {
    const acts = [
      'NEEDS-HUMAN',
      'needs a human',
      'Needs human',
      'needs-human',
      'READY FOR OWNER MERGE',
      'ready for owner',
      'MODELS DISAGREE',
      'models disagree',
      'prefix NEEDS-HUMAN',
      'Needs a human now',
    ];
    const free = said('ANSWER (owner, x): A. Recorded as DL-2.', true, 13);
    expect(acts.filter((body) => openActsOf({ ...issue, body }, []).length !== 1)).toEqual([]);
    expect(acts.flatMap((body) => openActsOf(issue, [said(body), free]))).toEqual([]);
    const act = said('NEEDS-HUMAN');
    expect(openActsOf(issue, [act, ended('440')])).toHaveLength(1);
    expect(openActsOf(issue, [act, ended('441')])).toEqual([]);
    expect(
      openActsOf(issue, [act, said('QUESTION Q441: x', true, 11), ended('441', 12)]),
    ).toHaveLength(1);
    expect(openActsOf(issue, [act, said('NEEDS-HUMAN', true, 12), free])).toHaveLength(1);
    expect(openActsOf(issue, [said('NEEDS-HUMAN and READY FOR OWNER'), free])).toHaveLength(1);
    expect(openActsOf(issue, [said('MODELS DISAGREE: x'), ended('440')])).toEqual([]);
    expect(openActsOf(issue, [said('MODELS DISAGREE and NEEDS-HUMAN'), ended('440')])).toHaveLength(
      2,
    );
    expect(openActsOf(issue, [said('NEEDS-HUMAN', true, 14), free])).toHaveLength(1);
    expect(openActsOf(issue, [act, said('ANSWER (owner, x): done', true, 11)])).toHaveLength(1);
    expect(openActsOf({ title: '', body: 'QUESTION: why?' }, [ended('440')])).toHaveLength(1);
  });
  it('[QLF-23] a person must confirm an actual action', () => {
    const forms = [
      'person-acts',
      'PERSON-ACTS',
      'person acts',
      '`person-acts`',
      'Never: person-acts',
      '- person-acts',
      '### What a person does',
      'QUESTION: the tracker refused a write of run foo now',
    ];
    expect(forms.filter((body) => !needsAct({ ...issue, body }, []))).toEqual([]);
    expect(forms.filter((body) => !needsAct(issue, [said(body), ended('440')]))).toEqual([]);
    expect(needsAct(issue, [said('person-acts', false)])).toBe(false);
    expect(needsAct({ ...issue, body: 'no-person-acts' }, [])).toBe(false);
  });
  it('[QLF-24] recognizes body asks and prioritizes a Never rule about actions', () => {
    const forms = [
      '**Never**: person-acts',
      '__Never:__ person-acts',
      'Never : person-acts',
      'Never: code\nNever: `person-acts`',
    ];
    expect(forms.map((t) => askOf(`QUESTION\n${t}`)?.never)).toEqual(
      forms.map(() => 'person-acts'),
    );
    expect(askOf('QUESTION\nNever: no-person-acts')?.never).toBe('no-person-acts');
    expect(
      [...forms, 'Which option?', 'Notes\nQUESTION: hold', '## Q440: x', 'done'].map((body) =>
        asksInBody({ ...issue, body }),
      ),
    ).toEqual([true, true, true, true, true, true, true, false]);
  });
  it('requires owner attribution in the answer header', () => {
    for (const text of [
      'ANSWER Q440 (not owner, x): A.',
      'ANSWER Q440 (worker, owner, x): A.',
      'ANSWER Q440 (worker): example (owner, x): A.',
    ]) {
      expect(questionFactsOf([said(text)]).replies).toEqual([]);
    }
  });
  it('keeps waiting answers open across line breaks and Markdown emphasis', () => {
    for (const why of ['The date is **not** decided.', 'The date is not\ndecided.']) {
      const body = `ANSWER Q440 (owner, x): ${why} Recorded as DL-42.`;
      expect(recordIn(body)).toBeUndefined();
      expect(openNumbersOf(issue, [said(body)])).toContain('440');
    }
  });
  it('recognizes indented Markdown headings for required actions', () => {
    expect(needsAct({ ...issue, body: '   ## What a person must do' }, [])).toBe(true);
  });
  it('rejects indented examples and lazy blockquote continuations as record evidence', () => {
    expect(recordIn('A.\n\n    Recorded as DL-42.')).toBeUndefined();
    expect(recordIn('A.\n\n> Example:\nRecorded as DL-42.')).toBeUndefined();
    expect(recordIn('A.\n\n> Example:\n\nRecorded as DL-42.')).toBe('DL-42');
  });
  it('retains ambiguous holds after a quote or paragraph even when a record exists', () => {
    for (const tail of [
      '> Example:\n- The end date is pending.',
      '> Example:\n## The end date is pending.',
      '    The end date is pending.',
    ]) {
      const body = `ANSWER Q440 (owner, x): A. Recorded as DL-42.\n${tail}`;
      expect(recordIn(body)).toBeUndefined();
      expect(openNumbersOf(issue, [said(body)])).toContain('440');
    }
  });
  it('[QLF-25] accepts a complete record sentence in settled prose', () => {
    expect(recordIn('A. Recorded as DL-42. Done.')).toBe('DL-42');
    const invalid = [
      'Saved Recorded as DL-42.',
      'Recorded as DL-42,',
      '> Recorded as DL-42.',
      '~~~\nRecorded as DL-42.\n~~~',
      'Recorded as DL-42. Pending',
      '`Recorded as DL-42.`',
      'Recorded as DL-42. Hold?',
      'Recorded as DL-42. Recorded as DL-43.',
    ];
    expect(invalid.map(recordIn)).toEqual(invalid.map(() => undefined));
  });
});
