import { op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { closeFinishedJob } from '../src/job.ts';
import {
  MINUTE,
  EVIDENCE,
  RIGHT,
  SETTLED,
  asked,
  claimed,
  closedNumbers,
  comment,
  iso,
  one,
  rigOf,
  settledBy,
  value,
  waiting,
  writes,
} from './fixtures/close-rig.ts';
import type { Item, Over, Rig } from './fixtures/close-rig.ts';
import { HIDING_FORMS, ONLY_THE_OWNER } from './fixtures/hiding-forms.ts';
import {
  BODY_5117,
  BODY_5146,
  NEW_EVENT_BODY,
  WHO_CLOSES_4088,
  QUESTION_5102,
  QUESTION_5129,
  TRACE_486,
} from './fixtures/event-issues.ts';

const methodsOf = (rig: Rig) => rig.tracker.calls.map((call) => call.method);
describe('the close-finished job: unit tests generated from this BDD description: Given an issue that a person, a claim or a label still holds, When a pass runs, Then the job writes nothing on it and the summary shows it', () => {
  it('[CFB-11] a reopened issue with the comment stays open, also with another head and a day later (valid)', async () => {
    const stands = comment(
      1,
      EVIDENCE.replaceAll('8225d1c18', 'fffffffff'),
      iso(SAMPLE_TIME - 10 * MINUTE),
    );
    const rig = rigOf(one, { reopened: [1], comments: { 1: [stands] } });
    expect(await rig.pass()).toContain('left open again: 1');
    await rig.kit.clock.advance(24 * 60 * MINUTE);
    const later = { ...rig.kit.pass, mayGoOn: () => true };
    await value(closeFinishedJob.prepare(rig.ports, later));
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-15] with no right an event with wait:owner stays open, gets no comment and is counted (invalid)', async () => {
    const rig = rigOf([waiting]);
    expect(await rig.pass()).toContain('left for the owner: 1');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-16] a question of the form "## Q#5102:" keeps the issue open also with the right (invalid)', async () => {
    const rig = rigOf([{ number: 5102, labels: ['wait:owner'] }], asked(5102, QUESTION_5102));
    expect(await rig.pass()).toContain('question: #5102');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-17] a question of the form "## Q<n>:" keeps the issue open also with the right (invalid)', async () => {
    const rig = rigOf([{ number: 5129, labels: ['wait:owner'] }], asked(5129, QUESTION_5129));
    expect(await rig.pass()).toContain('question: #5129');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-18] an event of an author who is not trusted stays open with and without wait:owner, and the summary lists it (invalid)', async () => {
    const rig = rigOf([{ number: 1 }, waiting], {
      ...RIGHT,
      authors: { 1: 'mallory', 60: 'mallory' },
      untrustedAuthors: ['mallory'],
    });
    expect(await rig.pass()).toContain('untrusted author: #1, #60');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-21] an event with a question and no wait:owner stays open, and the summary lists it (invalid)', async () => {
    const rig = rigOf(one, asked(1, 'QUESTION why'));
    expect(await rig.pass()).toContain('question: #1');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-22] a label that was set after the board was read stops the write, for an event and for a settled issue (exceptional)', async () => {
    for (const label of ['wait:owner', 'stage:red']) {
      const rig = rigOf(
        [
          { number: 1, labels: [label] },
          { ...SETTLED, labels: [label] },
        ],
        {
          ...settledBy(),
          ...RIGHT,
        },
      );
      rig.kit.board.issues = rig.kit.board.issues.map((issue) => ({ ...issue, labels: [] }));
      await rig.pass();
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('retries both changed label sets at the original board timestamp', async () => {
    const rig = rigOf([{ number: 1 }, SETTLED], { ...settledBy(), ...RIGHT });
    const board = rig.kit.board;
    const original = board.issues;
    board.issues = original.map((i) => ({ ...i, labels: [...i.labels, 'scope:core'] }));
    await rig.pass();
    expect(writes(rig)).toStrictEqual([]);
    board.issues = original;
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([
      [1, 'completed'],
      [9, 'completed'],
    ]);
    expect(writes(rig).filter((name) => name === 'postComment')).toHaveLength(2);
  });

  it('respects a new hold between publishing evidence and closing', async () => {
    const rig = rigOf(one);
    rig.tracker.before('postComment', () => {
      rig.tracker.setLabels(1, ['wait:owner']);
    });
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['postComment']);
  });

  it('never applies an old verification to an event with no matching check', async () => {
    const rig = rigOf([{ number: 9, title: 'event: a new release is published' }], settledBy());
    await rig.pass();
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-23] an issue that was opened again stays open also when the job never closed it (valid)', async () => {
    const rig = rigOf([{ number: 1 }, SETTLED], { ...settledBy(), reopened: [1, 9] });
    expect(await rig.pass()).toContain('left open again: 1');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-24] a live claim in the comments with no claim ref stops the close, and the close comes after its end (invalid, valid)', async () => {
    const rig = rigOf([SETTLED], settledBy(claimed(SAMPLE_TIME + 20 * MINUTE)));
    await rig.pass();
    expect(writes(rig)).toStrictEqual([]);
    await rig.kit.clock.advance(21 * MINUTE);
    await value(closeFinishedJob.prepare(rig.ports, { ...rig.kit.pass, mayGoOn: () => true }));
    expect(closedNumbers(rig)).toStrictEqual([[9, 'completed']]);
  });

  it('[CFB-25] a claim that ended with RELEASED does not stop the close (valid)', async () => {
    const released = comment(4, 'RELEASED stage=plan worker=a lease-until=none reason=done');
    const rig = rigOf([SETTLED], settledBy(claimed(SAMPLE_TIME + 20 * MINUTE), released));
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([[9, 'completed']]);
  });

  it('[CFB-26] an event with a live claim in the comments stays open, and the summary counts it (invalid)', async () => {
    const rig = rigOf(one, { comments: { 1: [claimed(SAMPLE_TIME + 20 * MINUTE)] } });
    expect(await rig.pass()).toContain('claimed: 1');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-27] a label that another one replaced stops the write (exceptional)', async () => {
    const rig = rigOf([{ number: 1, labels: ['wait:owner'] }], RIGHT);
    rig.kit.board.issues = rig.kit.board.issues.map((issue) => ({ ...issue, labels: ['scope:a'] }));
    await rig.pass();
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-28] a text of a trusted person on an event keeps it open, also an answer, and the lines of a run do not (invalid, valid)', async () => {
    const passOf = async (...bodies: readonly string[]) => {
      const comments = {
        1: bodies.map((body, id) => comment(id + 1, body, iso(SAMPLE_TIME + id))),
      };
      const rig = rigOf(one, { ...RIGHT, comments });
      const summary = await rig.pass();
      return closedNumbers(rig).length === 1 ? 'closed' : summary;
    };
    const texts = [
      'Please keep this open.',
      'ANSWER (owner, 27 Dec): the label is right',
      'CLAIM: no.',
    ];
    for (const text of texts) expect(await passOf(text)).toContain('text of a person: #1');
    const asks = await passOf('QUESTION why', 'ANSWER (owner, 27 Dec, Q5 A). Q6 follows.');
    expect(asks).toContain('question: #1');
    expect(await passOf(TRACE_486, 'RELEASED stage=plan worker=a')).toBe('closed');
  });

  it('[CFB-29] the summary counts a settled issue that stays open in each pass, with its reason (valid)', async () => {
    const later = (body: string) => settledBy(comment(3, body, iso(SAMPLE_TIME - MINUTE)));
    const reasons: readonly (readonly [Over, string])[] = [
      [later('It still fails.'), '1 with a text of a person (#9)'],
      [later('QUESTION why'), '1 with a question (#9)'],
      [settledBy(claimed(SAMPLE_TIME + 20 * MINUTE)), '1 claimed'],
      [{ ...settledBy(), reopened: [9] }, '1 opened again'],
    ];
    for (const [over, reason] of reasons) {
      const rig = rigOf([SETTLED], over);
      expect(await rig.pass()).toContain(`left settled issues open: ${reason}`);
      expect(await rig.pass()).toContain(`left settled issues open: ${reason}`);
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('[CFB-30] an event whose own body says to keep it open stays open, and the summary lists it (invalid)', async () => {
    for (const body of [
      'Keep this open: only I close it.',
      'Only the owner closes this issue.',
      BODY_5117,
    ]) {
      const rig = rigOf([{ number: 1, body }]);
      expect(await rig.pass()).toContain('sentence in the body: #1');
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('[CFB-31] a text that a person writes between the two reads of a settled issue stops the close (exceptional)', async () => {
    const rig = rigOf([SETTLED], settledBy());
    const stop = comment(9, 'Stop. Do not close this.', iso(SAMPLE_TIME - MINUTE));
    const { comments } = rig.tracker;
    let reads = 0;
    Object.assign(rig.tracker, {
      comments: (n: number) =>
        op<{ errors: TrackerError }>('sample-comments')(async (ctx) => {
          reads += 1;
          const found = await ctx.use(comments(n));
          return reads === 1 ? found : [...found, stop];
        }),
    });
    expect(await rig.pass()).toContain('1 with a text of a person');
    expect(reads).toBe(2);
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-33] #5146 and #4088 as they stand, and a body with no word about a close, stay open also with the right (invalid)', async () => {
    for (const body of [BODY_5146, WHO_CLOSES_4088, 'The workflow CI finishes.', '']) {
      const rig = rigOf([{ number: 5146, body, labels: ['wait:owner'] }], RIGHT);
      expect(await rig.pass()).toContain('sentence in the body: #5146');
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('[CFB-34] an event and a settled issue with a claim ref stay open, and nobody reads them (invalid)', async () => {
    const rig = rigOf([{ number: 1 }, SETTLED], settledBy());
    rig.kit.board.claimRefs = ['claim/issue-1', 'claim/issue-9'];
    await rig.pass();
    expect(methodsOf(rig)).toStrictEqual(['finishedParents']);
    rig.kit.board.claimRefs = ['claim/issue-11', 'claim/issue-90'];
    await rig.pass();
    expect(closedNumbers(rig)).toHaveLength(2);
  });

  it('[CFB-39] a settled issue that the owner sets back to plan, or changes after the last comment, stays open with no word (invalid)', async () => {
    const plan = rigOf([{ ...SETTLED, labels: ['stage:plan'] }], settledBy());
    expect(await plan.pass()).not.toContain('left settled');
    const changed = rigOf([{ ...SETTLED, updatedAt: iso(SAMPLE_TIME - 40 * MINUTE) }], settledBy());
    expect(await changed.pass()).toContain('1 changed after the last comment (#9)');
    for (const rig of [plan, changed]) expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-40] a blocker or the label blocked holds an event and a settled issue, and the summary counts the event (invalid)', async () => {
    for (const block of [{ blockedBy: 1 }, { labels: ['blocked'] }, { labels: ['wait:batch'] }]) {
      const rig = rigOf(
        [
          { number: 1, ...block },
          { ...SETTLED, ...block },
        ],
        settledBy(),
      );
      expect(await rig.pass()).toContain('blocked: 1');
      expect(methodsOf(rig)).toStrictEqual(['finishedParents']);
    }
  });

  it('[CFB-41] a sentence of the verdict or of the body has its own word, and the summary names five issues at most (valid)', async () => {
    const said = iso(SAMPLE_TIME - 60 * MINUTE);
    const before = iso(SAMPLE_TIME - 90 * MINUTE);
    const marker = comment(1, 'VERIFIED sha=abc1234 files=a.md command="x" findings=0', before);
    const verdict = comment(
      2,
      'VERDICT: APPROVED\nstage=plan-review\n\nI close this myself.',
      said,
    );
    const numbers = [21, 22, 23, 24, 25, 26];
    const rig = rigOf(
      numbers.map((number) => ({ ...SETTLED, number })),
      { comments: Object.fromEntries(numbers.map((number) => [number, [marker, verdict]])) },
    );
    expect(await rig.pass()).toContain(
      '6 with a sentence in the verdict or the body (#21, #22, #23, #24, #25)',
    );
    const body = rigOf([{ ...SETTLED, body: 'Only the owner closes this issue.' }], settledBy());
    expect(await body.pass()).toContain('1 with a sentence in the verdict or the body (#9)');
    for (const each of [rig, body]) expect(writes(each)).toStrictEqual([]);
  });

  it('[CFB-43] the sentence of the owner holds in each Markdown form, before and after the sentence that leaves the close, for an event and for both settled kinds (invalid)', async () => {
    const plan = comment(4, 'PLAN READY round=1 planner=a model=b', iso(SAMPLE_TIME - 90 * MINUTE));
    const verdict = comment(
      5,
      'VERDICT: APPROVED\nstage=plan-review',
      iso(SAMPLE_TIME - 60 * MINUTE),
    );
    const unneeded = { comments: { 9: [plan, verdict] } };
    const missed: string[] = [];
    for (const [name, form] of Object.entries(HIDING_FORMS)) {
      const said = form(ONLY_THE_OWNER);
      const cases: readonly (readonly [string, readonly Item[], Over])[] = [
        ['event, after', [{ number: 1, body: `${NEW_EVENT_BODY}\n\n${said}` }], RIGHT],
        ['event, before', [{ number: 1, body: `${said}\n\n${NEW_EVENT_BODY}` }], RIGHT],
        ['verified', [{ ...SETTLED, body: said }], settledBy()],
        ['not needed', [{ ...SETTLED, body: `Not needed: main has it.\n\n${said}` }], unneeded],
      ];
      for (const [kind, items, over] of cases) {
        const rig = rigOf(items, over);
        await rig.pass();
        if (writes(rig).length > 0) missed.push(`${name}: ${kind}`);
      }
    }
    expect(Object.keys(HIDING_FORMS)).toHaveLength(31);
    expect(missed).toStrictEqual([]);
  });

  it('[CFB-44] a comment or a code block with no word about a close does not hold an issue, and an event needs its sentence before them (valid, invalid)', async () => {
    for (const form of ['<!-- a note -->', '```sh\ngh pr view 3\n```', '    code', '> a quote']) {
      const settled = rigOf([{ ...SETTLED, body: `${form}\n\ntext` }], settledBy());
      await settled.pass();
      expect(closedNumbers(settled)).toStrictEqual([[9, 'completed']]);
      const after = rigOf([{ number: 1, body: `${NEW_EVENT_BODY}\n\n${form}` }]);
      await after.pass();
      expect(closedNumbers(after)).toStrictEqual([[1, 'completed']]);
      const before = rigOf([{ number: 1, body: `${form}\n\n${NEW_EVENT_BODY}` }]);
      expect(await before.pass()).toContain('sentence in the body: #1');
      expect(writes(before)).toStrictEqual([]);
    }
  });
});
