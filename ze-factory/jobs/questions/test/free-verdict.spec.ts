import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import { freeVerdictOf, REST_MS } from '../src/free-verdict.ts';
import type { FreeInput } from '../src/free-verdict.ts';
import { histories, said } from './support/real-waits.ts';
const at = (day: number, time: string) => `2026-12-${String(day)}T${time}:00.000Z`;
const ON = at(24, '10:00');
const REPLY = at(24, '11:00');
const GONE = '`wait:owner` is removed.';
const ASK = said(1, ON, '## Q46: which?');
const answer = (text: string) => said(2, REPLY, `ANSWER Q46 (owner, x): ${text}`);
const ANSWER = answer(`A. ${GONE}`);
const SETTLED = said(3, at(24, '12:00'), `SETTLED by DL-9: Q46 needs no reply. ${GONE}`);
const later = (text: string) => said(4, at(24, '13:00'), text);
const before = (text: string) => said(0, at(23, '09:00'), text);
const times = { on: ON, off: undefined };
const previous = { on: ON, off: at(23, '11:00') };
const verdict = (comments: readonly TrackerComment[], patch: Partial<FreeInput> = {}) =>
  freeVerdictOf({
    labels: [],
    body: '',
    comments,
    now: Date.parse(at(24, '18:00')),
    times,
    settledFrees: true,
    ...patch,
  });
const end = (comments: readonly TrackerComment[], patch: Partial<FreeInput> = {}) => {
  const result = verdict(comments, patch);
  return result.kind === 'free' ? 'free' : result.why;
};
const real = (n: keyof typeof histories) =>
  histories[n].map((body, i) => said(i, [ON, REPLY, at(24, '12:00')][i] ?? ON, body));
const q47 = said(2, ON, '## Q47: why?');
const a47 = later(`ANSWER (Q47, owner): A. ${GONE}`);
const old = before('## Q601: other?');
const two = 'QUESTION\n## Q46: which?\n## Q47: why?';
const askBoth = said(1, ON, two);
const edited = (c: TrackerComment, updatedAt: string) => ({ ...c, updatedAt });
describe('release a waiting issue only after explicit, settled proof', () => {
  it('[QFR-01] two hours exactly', () => {
    const now = Date.parse(REPLY) + REST_MS;
    expect([now - 1, now].map((time) => end([ASK, ANSWER], { now: time }))).toEqual([
      'rest',
      'free',
    ]);
  });
  it('[QFR-02] a settlement can release when permitted', () => {
    expect(end([ASK, SETTLED])).toBe('free');
  });
  it('[QFR-03] 384 keeps the label even without Never', () => {
    expect(end(real(384))).toBe('never');
    expect(end([ASK, answer('`wait:owner` stays until merged.')])).toBe('reply-keeps-label');
  });
  it('[QFR-04] 721 prior period and unanswered sibling', () => {
    expect(end(real(721), { times: { off: at(24, '14:00'), on: at(24, '15:00') } })).toBe(
      'no-question',
    );
    expect(end(real(721).slice(0, 2))).toBe('open');
  });
  it('[QFR-05] 2811 sensitive kind takes priority', () => {
    expect(end(real(2811), { labels: ['system-change'] })).toBe('kind');
    expect(end(real(2811))).toBe('never');
  });
  it('[QFR-06] 1158 still needs a merge', () => {
    expect(end(real(1158))).toBe('person-act');
  });
  it('[QFR-07] a preceding escalation or merge holds', () => {
    for (const line of [
      'NEEDS-HUMAN: x',
      'NEEDS-HUMAN escalation',
      'MODELS DISAGREE: x',
      'READY FOR OWNER MERGE sha=x',
    ])
      expect(end([before(line), ASK, ANSWER])).toBe('person-act');
  });
  it('[QFR-08] each question needs a reply', () => {
    const all = [ASK, q47, said(4, ON, '## Q48: where?'), ANSWER, a47];
    expect(end(all)).toBe('open');
    expect(end([...all, later(`ANSWER Q48 (owner): A. ${GONE}`)])).toBe('free');
  });
  it('[QFR-09] wrong id stays', () => {
    expect(end([ASK, a47])).toBe('open');
  });
  it('[QFR-10] absent or late label', () => {
    expect(end([ASK, ANSWER], { times: { on: undefined, off: undefined } })).toBe('label-unread');
    expect(end([ASK, ANSWER], { times: { ...times, on: REPLY } })).toBe('label-newer');
  });
  it('[QFR-11] contradictory label instructions', () => {
    for (const text of ['stays until then', 'is not removed', 'I put it back'])
      expect(end([ASK, answer(`A. ${GONE} ` + `\`wait:owner\` ${text}.`)])).toBe(
        'reply-keeps-label',
      );
  });
  it('[QFR-12] only exact run lines are harmless', () => {
    const trace = 'TRACE worker=a outcome=done\nwip: abc';
    for (const line of ['CLAIM stage=plan worker=a', 'RELEASED stage=plan reason=handoff', trace])
      expect(end([ASK, ANSWER, later(line)])).toBe('free');
    for (const line of [
      'RELEASED stage=red reason=blocked',
      'CLAIM this is not done',
      `${trace}\nStop.`,
      'TRACE Q46 read',
      'RELEASED stage=red reason=done (stop)',
    ])
      expect(end([ASK, ANSWER, later(line)])).toBe('later-word');
  });
  it('[QFR-13] the exact job comment permits retry', () => {
    const line = `Q46 has its reply: ${ANSWER.url}`;
    expect(end([ASK, ANSWER, { ...later(line), author: 'other' }])).toBe('free');
    expect(end([ASK, ANSWER, later(`${line} Stop.`)])).toBe('later-word');
    expect(
      end([
        ASK,
        q47,
        ANSWER,
        a47,
        said(8, at(24, '14:00'), `Q46, Q47 have their reply: ${a47.url}`),
      ]),
    ).toBe('free');
  });
  it('[QFR-14] protected kinds stay', () => {
    for (const label of [
      'epic',
      'kind:decision',
      'kind:tracking',
      'kind:person-built',
      'kind:question-queue',
    ])
      expect(end([ASK, ANSWER], { labels: [label] })).toBe('kind');
  });
  it('[QFR-15] Never from an older period counts', () => {
    for (const period of [times, previous])
      expect(end([before('## Q45: act\nNever: person-acts'), ASK, ANSWER], { times: period })).toBe(
        'never',
      );
  });
  it('[QFR-16] an unnumbered earlier question holds', () => {
    expect(end([before('QUESTION'), ASK, ANSWER])).toBe('no-number');
  });
  it('[QFR-17] acts from another period are finished', () => {
    expect(end([before('NEEDS-HUMAN'), ASK, ANSWER], { times: previous })).toBe('free');
  });
  it('[QFR-18] the old question cannot explain a new label', () => {
    expect(
      end([ASK, ANSWER, SETTLED], { times: { on: at(24, '11:30'), off: at(24, '11:15') } }),
    ).toBe('no-question');
  });
  it('[QFR-19] question close to the label explains it', () => {
    expect(
      [600000, 600001, 10800000].map((delta) =>
        end([ASK, ANSWER], {
          times: { ...times, on: new Date(Date.parse(ON) - delta).toISOString() },
        }),
      ),
    ).toEqual(['free', 'label-unexplained', 'label-unexplained']);
  });
  it('[QFR-20] only a person heading counts', () => {
    expect(
      ['## What a person does', 'What a person does'].map((body) => end([ASK, ANSWER], { body })),
    ).toEqual(['person-text', 'free']);
  });
  it('[QFR-21] an earlier open question holds despite references', () => {
    for (const line of [
      '',
      'Q601 is done',
      'Q601: any news?',
      'RELEASED stage=plan reason=blocked',
      'PLAN READY Q601',
    ])
      expect(end([old, before(line), ASK, ANSWER], { times: previous })).toBe('open');
    expect(
      end([old, said(3, at(23, '10:00'), 'ANSWER Q601 (owner): A'), ASK, ANSWER], {
        times: previous,
      }),
    ).toBe('free');
  });
  it('[QFR-22] owner-only proof returns the owner reply', () => {
    const opts = { settledFrees: false };
    expect(end([ASK, SETTLED], opts)).toBe('settled-only');
    for (const reply of [
      ANSWER,
      { ...ANSWER, createdAt: at(24, '13:00'), updatedAt: at(24, '13:00') },
    ])
      expect(verdict([ASK, reply, SETTLED], opts)).toMatchObject({
        kind: 'free',
        replies: [{ url: reply.url }],
      });
  });
  it('[QFR-23] a mixed proof still needs the right', () => {
    expect(end([ASK, q47, a47, SETTLED], { settledFrees: false })).toBe('settled-only');
  });
  it('[QFR-24] rest and corrections precede missing rights', () => {
    const opts = { settledFrees: false, now: Date.parse(at(24, '13:00')) };
    expect(end([ASK, SETTLED], opts)).toBe('rest');
    expect(end([ASK, SETTLED, later('Correction')], opts)).toBe('later-word');
  });
  it('[QFR-25] owner proof must independently pass each rule', () => {
    for (const item of [
      answer('`wait:owner` stays until pushed.'),
      said(4, at(24, '11:30'), 'CORRECTION: Q46 stays open'),
      said(4, at(24, '11:30'), 'RELEASED stage=red reason=blocked'),
    ]) {
      const all = [ASK, ANSWER, item, SETTLED];
      expect(end(all, { settledFrees: false })).toBe('settled-only');
      expect(end(all)).toBe('free');
    }
  });
  it('[QFR-26] later words of trusted people hold', () => {
    for (const line of [
      'Sorry, stop. I changed my mind',
      'How?',
      'ANSWER (Q55, owner): A',
      'VERDICT: APPROVED',
    ]) {
      expect(end([ASK, ANSWER, later(line)])).toBe('later-word');
      expect(end([ASK, ANSWER, { ...later(line), trusted: false }])).toBe('free');
    }
  });
  it('[QFR-27] the exact sentence is required', () => {
    for (const t of [
      'A',
      'A. Not before Friday.',
      'A, but first rename the key in Drive.',
      'later.',
      'point 1 A. Point 2 is still open.',
      'Done.',
      'I agree.',
      'Yes',
    ])
      expect(end([ASK, answer(t)])).toBe('reply-not-final');
  });
  it('[QFR-28] punctuation and fences', () => {
    for (const text of ['A. ', 'A.\r\n'])
      expect(end([ASK, answer(`${text + GONE} Done.`)])).toBe('free');
    for (const text of [
      `A\n${GONE}`,
      `A. After the merge ${GONE}`,
      `A. When pushed: ${GONE}`,
      `A. ${GONE.slice(0, -1)} when pushed.`,
      `A.\n\`\`\`\n${GONE}\n\`\`\``,
      `A.\n~~~\n${GONE}`,
      `A.\n> ${GONE}`,
      'A. wait:owner is removed.',
      'A. `wait:owner` is off.',
    ])
      expect(end([ASK, answer(text)])).not.toBe('free');
  });
  it('[QFR-29] mentions do not count as replies', () => {
    for (const t of ['Q47', 'Q47 A', 'as in Q47'])
      expect(end([askBoth, answer(`A, ${t}. ${GONE}`)])).toBe('open');
    expect(end([askBoth, answer('A.'), a47])).toBe('reply-not-final');
  });
  it('[QFR-30] multiple questions in one comment', () => {
    expect(end([askBoth, ANSWER])).toBe('open');
    expect(end([askBoth, ANSWER, a47])).toBe('free');
    expect(end([before(two), ASK, ANSWER], { times: previous })).toBe('open');
    expect(end([before('QUESTION'), ASK, ANSWER], { times: previous })).toBe('no-number');
  });
  it('[QFR-31] edit times control freshness', () => {
    const late = at(24, '12:33');
    expect(end([edited(before('Stop.'), late), ASK, ANSWER])).toBe('later-word');
    expect(end([ASK, edited(ANSWER, late)])).toBe('later-word');
    expect(end([edited(ASK, late), ANSWER])).toBe('open');
    expect(end([edited(before('Note.'), ON), ASK, ANSWER])).toBe('free');
    const claim = said(6, at(24, '11:00'), 'CLAIM stage=red worker=a');
    expect(end([ASK, edited(claim, at(24, '12:33')), ANSWER])).toBe('free');
  });

  it('[QFR-32] the rest counts from the newest of two replies (invalid, valid)', () => {
    const asks = said(1, ON, '## Q46: which name?\n\n## Q47: which place?');
    const last = said(3, at(24, '20:00'), `ANSWER (Q47, owner, 24 Dec): B. ${GONE}`);
    const now = Date.parse(at(24, '21:00'));
    expect(end([asks, ANSWER, last], { now })).toBe('rest');
    expect(end([asks, ANSWER, last], { now: now + REST_MS })).toBe('free');
  });

  it('[QFR-33] a merge marker of an earlier period keeps the label (invalid)', () => {
    const merge = said(8, at(20, '10:00'), 'READY FOR OWNER MERGE sha=x');
    const history = { on: ON, off: at(21, '00:00') };
    expect(end([merge, ASK, ANSWER], { times: history })).toBe('person-act');
  });

  it('[QFR-34] an answer for this number on another issue keeps the label (invalid)', () => {
    const other = said(2, REPLY, `ANSWER Q46 on #99 (owner, 24 Dec): A. ${GONE}`);
    expect(end([ASK, other])).toBe('open');
  });
  it('[QFR-35] a bold question number does not bypass issue scoping', () => {
    const reply = (n: number) =>
      said(2, REPLY, `ANSWER (owner, x): **Q46** on #${String(n)}. ${GONE}`);
    expect(end([ASK, reply(999)])).toBe('open');
    expect(end([ASK, reply(1)])).toBe('free');
  });
  it('[QFR-36] a different or shorter fence cannot end a code example', () => {
    for (const [outer, inner] of [
      ['~~~', '```'],
      ['````', '```'],
      ['~~~~', '~~~'],
    ] as const) {
      const code = `${outer}md\n${inner}\nA. ${GONE}\n${outer}`;
      const held = { ...ASK, body: `${ASK.body}\n${code}\nNever: person-acts` };
      expect(end([held, ANSWER])).toBe('never');
      expect(end([ASK, answer(`A.\n${code}`)])).toBe('reply-not-final');
      expect(end([ASK, answer(`A.\n${code}\nB. ${GONE}`)])).toBe('free');
    }
  });
  it('[QFR-37] comment IDs order trusted words in the same second as the reply', () => {
    const stop = (id: number) => said(id, REPLY, 'Stop. Do not remove.');
    expect(end([stop(3), ASK, ANSWER])).toBe('later-word');
    expect(end([ASK, ANSWER, stop(0)])).toBe('free');
  });
});
