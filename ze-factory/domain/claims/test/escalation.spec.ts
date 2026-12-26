import { describe, expect, it } from '@rstest/core';
import { err, op, panic } from '@better-effect/kernel';
import { SAMPLE_TIME, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { isoOf, traceClassOf, TrackerError } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { claimForFreeSlots } from '../src/candidates.ts';
import { itemMarkersOf } from '@better-effect/zf-process-rules';
import { sampleSnapshot } from '@better-effect/zf-testkit';
import {
  CAUSE_ESCALATION,
  DEFAULT_ESCALATION,
  DEFAULT_LIMITS,
  escalationCheck,
  escalationLimitsOf,
  escalationRuleOf,
} from '../src/escalation.ts';
import { sendOwedNotes } from '../src/escalation.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../src/testkit/candidate-rig.ts';

const DAY = 86_400_000;
const AGENT = 'octo/mbp/other';

function trace(run: string, stage: string, outcome: string, cause?: string): string {
  const failure = cause === undefined ? '' : ` class=${cause}`;
  return `TRACE worker=${AGENT} model=m run=${run} outcome=${outcome} off-path=0 tokens=1 cost=0 stage=${stage}${failure}\nread: x`;
}

function traces(
  rows: readonly (readonly [string, number, string, string, string?])[],
): Readonly<Record<number, readonly TrackerComment[]>> {
  return {
    7: rows.map(([run, ageDays, stage, outcome, cause], index) =>
      comment(10 + index, isoOf(SAMPLE_TIME - ageDays * DAY), trace(run, stage, outcome, cause)),
    ),
  };
}

async function tick(r: CandidateRig): Promise<void> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
}

function eventsOf(r: CandidateRig, name: string): readonly unknown[] {
  return r.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

async function oldNoteRig(): Promise<{ r: CandidateRig; body: string }> {
  const first = rigOf({ comments: traces(THREE) });
  await tick(first);
  const [body = ''] = posted(first);
  const old = comment(50, isoOf(SAMPLE_TIME - 8 * DAY), body);
  return { r: rigOf({ comments: { 7: [...(traces(THREE)[7] ?? []), old] } }), body };
}

function posted(r: CandidateRig): readonly string[] {
  return r.tracker
    .commentsOf(7)
    .map((each) => each.body)
    .filter((body) => body.startsWith('NEEDS-HUMAN'));
}

function rigOf(seed: CandidateSeed): CandidateRig {
  return candidateRig({ state: sampleState({ slots: [sampleSlot()] }), ...seed });
}

function refusingNote(r: CandidateRig, first: 'sent' | 'unsent'): CandidateRig {
  const { tracker } = r.ports;
  const error = new TrackerError({
    message: 'lane',
    class: 'rate-limited',
    status: undefined,
    write: true,
    refused: 'lane',
  });
  const postComment = (n: number, body: string) =>
    op<{ errors: TrackerError }>('refused-note')(async (ctx) => {
      if (first === 'sent') await ctx.use(tracker.postComment(n, body));
      return ctx.fail(error);
    });
  return { ...r, ports: { ...r.ports, tracker: { ...tracker, postComment } } };
}

const THREE = [
  ['r1', 1, 'red', 'failed', 'model-result-invalid'],
  ['r2', 2, 'red', 'failed', 'gate-refused'],
  ['r3', 3, 'red', 'failed', 'session-stuck'],
] as const;

describe('item escalation: unit tests generated from this BDD description: Given an item with failed or expired runs or many review rounds in one stage, When a slot checks the line before the claim, Then at the limit the runner adds wait:owner and posts one NEEDS-HUMAN comment and skips the line, transient causes and old runs and runs before the newest escalation do not count, a failed label write skips the line as unknown, and a failed note keeps the label, a note that the write lane refuses is posted by a later pass (ADES-22) and only once (ADES-23); an older note with the same text is no proof of delivery, for an owed note (ADES-24) or a failed write (ADES-26), and an unread comment list keeps the note owed (ADES-25); a note that landed before the last refusal is not posted again (ADES-27)', () => {
  it('[ADES-01] 3 failed traces of red within 7 days add wait:owner and post one NEEDS-HUMAN escalation with the causes (valid)', async () => {
    const r = rigOf({ comments: traces(THREE) });
    await tick(r);
    expect(r.tracker.labelsOf(7)).toContain('wait:owner');
    const [body] = posted(r);
    expect(posted(r)).toHaveLength(1);
    expect(body?.split('\n')).toStrictEqual([
      'NEEDS-HUMAN escalation stage=red runs=3 window=7d',
      `- ${isoOf(SAMPLE_TIME - DAY)} run=r1 failed class=model-result-invalid`,
      `- ${isoOf(SAMPLE_TIME - 2 * DAY)} run=r2 failed class=gate-refused`,
      `- ${isoOf(SAMPLE_TIME - 3 * DAY)} run=r3 failed class=session-stuck`,
      'Remove the label wait:owner when the item may run again.',
    ]);
    expect(eventsOf(r, 'item-escalated')).toStrictEqual([{ issue: 7, stage: 'red', count: 3 }]);
    await tick(r);
    expect(posted(r)).toHaveLength(1);
  });

  it('[ADES-02] 2 failed traces and 1 lease-expired release count as 2 and escalate nothing (invalid)', async () => {
    const released = `RELEASED stage=red worker=${AGENT} lease-until=none reason=lease-expired run=r3`;
    const r = rigOf({
      comments: {
        7: [
          ...(traces(THREE.slice(0, 2))[7] ?? []),
          comment(30, isoOf(SAMPLE_TIME - 3 * DAY), released),
        ],
      },
    });
    await tick(r);
    expect(posted(r)).toStrictEqual([]);
    expect(r.tracker.labelsOf(7)).not.toContain('wait:owner');
  });

  it('[ADES-16] three lease-expired releases alone never escalate an item, and a third failed trace does (exceptional)', async () => {
    const released = (run: string): string =>
      `RELEASED stage=red worker=${AGENT} lease-until=none reason=lease-expired run=${run}`;
    const expired = [1, 2, 3].map((n) =>
      comment(40 + n, isoOf(SAMPLE_TIME - n * DAY), released(`x${String(n)}`)),
    );
    const only = rigOf({ comments: { 7: expired } });
    await tick(only);
    expect(posted(only)).toStrictEqual([]);
    const mixed = rigOf({ comments: { 7: [...expired, ...(traces(THREE)[7] ?? [])] } });
    await tick(mixed);
    expect(posted(mixed)[0]?.split('\n')[0]).toBe(
      'NEEDS-HUMAN escalation stage=red runs=3 window=7d',
    );
  });

  it('[ADES-03] outage and rate-limited traces do not count (invalid)', async () => {
    const r = rigOf({
      comments: traces([
        ['r1', 1, 'red', 'failed', 'outage'],
        ['r2', 2, 'red', 'failed', 'rate-limited'],
        ['r3', 3, 'red', 'failed', 'model-result-invalid'],
      ]),
    });
    await tick(r);
    expect(posted(r)).toStrictEqual([]);
    expect(r.tracker.labelsOf(7)).not.toContain('wait:owner');
  });

  it('[ADES-13] 3 failed traces with a transient or director-side cause, through the real trace class, do not escalate (invalid)', async () => {
    const causes = [
      'died',
      'session-lost',
      'outage',
      'rate-limited',
      'stale',
      'provider-wait',
      'ownership-unknown: read failed',
      'continue-refused: not paused',
      'start-needs-person',
      'start-exited',
      'gate-tool-fault: git',
      'self-check-failed',
      'environment: EPERM on ::1:3000',
    ];
    for (const cause of causes) {
      const failureClass = traceClassOf('failed', cause);
      const r = rigOf({
        comments: traces([
          ['r1', 1, 'red', 'failed', failureClass],
          ['r2', 2, 'red', 'failed', failureClass],
          ['r3', 3, 'red', 'failed', failureClass],
        ]),
      });
      await tick(r);
      expect({ cause, posted: posted(r) }).toStrictEqual({ cause, posted: [] });
    }
  });

  it('[ADES-14] an escalation of red-review does not reset the count of red (invalid)', async () => {
    const other = `NEEDS-HUMAN escalation stage=red-review runs=3 window=7d\n- x`;
    const r = rigOf({
      comments: {
        7: [...(traces(THREE)[7] ?? []), comment(40, isoOf(SAMPLE_TIME - 12 * 3_600_000), other)],
      },
    });
    await tick(r);
    expect(posted(r)[1]?.split('\n')[0]).toBe('NEEDS-HUMAN escalation stage=red runs=3 window=7d');
  });

  it('[ADES-04] failures before the newest escalation of the stage do not count, so a label removed by a person frees the item (valid)', async () => {
    const old = `NEEDS-HUMAN escalation stage=red runs=3 window=7d\n- x`;
    const r = rigOf({
      comments: {
        7: [...(traces(THREE)[7] ?? []), comment(40, isoOf(SAMPLE_TIME - 12 * 3_600_000), old)],
      },
    });
    await tick(r);
    expect(posted(r)).toStrictEqual([old]);
    expect(eventsOf(r, 'item-escalated')).toStrictEqual([]);
  });

  it('[ADES-05] failures of another stage or older than 7 days do not count (invalid)', async () => {
    const r = rigOf({
      comments: traces([
        ['r1', 1, 'green', 'failed', 'model-result-invalid'],
        ['r2', 8, 'red', 'failed', 'gate-refused'],
        ['r3', 3, 'red', 'failed', 'session-stuck'],
      ]),
    });
    await tick(r);
    expect(posted(r)).toStrictEqual([]);
  });

  it('[ADES-06] a label write that fails skips the line as unknown and writes escalation-failed (exceptional)', async () => {
    const r = rigOf({ comments: traces(THREE) });
    for (let index = 0; index < 60; index += 1) r.tracker.failNext('addLabel', 'outage');
    await tick(r);
    expect(eventsOf(r, 'escalation-failed')).toStrictEqual([{ issue: 7, class: 'outage' }]);
    expect(eventsOf(r, 'line-skipped')).toStrictEqual([
      { issue: 7, why: 'escalation failed', code: 'unknown' },
    ]);
    expect(posted(r)).toStrictEqual([]);
  });

  it('[ADES-07] a note post that fails keeps the label and writes escalation-note-failed (exceptional)', async () => {
    const r = rigOf({ comments: traces(THREE) });
    for (let index = 0; index < 60; index += 1) r.tracker.failNext('postComment', 'outage');
    await tick(r);
    expect(r.tracker.labelsOf(7)).toContain('wait:owner');
    expect(eventsOf(r, 'escalation-note-failed')).toStrictEqual([{ issue: 7, class: 'outage' }]);
    expect(posted(r)).toStrictEqual([]);
  });

  it('[ADES-08] an issue with two stage labels is escalated once with stage-conflict, and the next pass skips it as wait-owner (valid)', async () => {
    const r = rigOf({ issues: [redIssue(7, ['stage:plan', 'stage:red'])] });
    await tick(r);
    expect(posted(r)).toStrictEqual([
      'NEEDS-HUMAN stage-conflict labels=stage:plan,stage:red\nRemove the label wait:owner when the item may run again.',
    ]);
    await tick(r);
    expect(posted(r)).toHaveLength(1);
    expect(
      r.log.events
        .filter((event) => event.event === 'line-skipped')
        .map((event) => event.detail?.['code']),
    ).toStrictEqual(['wait-owner']);
  });

  it('[ADES-09] escalationRuleOf reads 3 and 7 days, and a broken line gives the default and the key in invalid (invalid)', () => {
    const line =
      '- `item-escalation`: 3 failed or expired runs of an item in one stage within 7 days, over all machines.\n- `review-rounds`: 5. text';
    expect(escalationRuleOf(line)).toStrictEqual({ runs: 3, windowMs: 7 * DAY });
    expect(escalationLimitsOf(line)).toStrictEqual({
      rule: DEFAULT_ESCALATION,
      rounds: 5,
      invalid: [],
    });
    expect(escalationRuleOf('- `item-escalation`: often.')).toBeUndefined();
    expect(escalationLimitsOf('- `item-escalation`: often.')).toStrictEqual({
      rule: DEFAULT_ESCALATION,
      rounds: 5,
      invalid: ['item-escalation', 'review-rounds'],
    });
    expect(escalationLimitsOf('')).toStrictEqual({
      rule: CAUSE_ESCALATION,
      rounds: 5,
      invalid: ['review-rounds'],
    });
  });

  const BY_CAUSE = '- `review-rounds`: 5. text\n- `claim-parallel`: 1. x\n';
  const byCause = (rows: Parameters<typeof traces>[0]): CandidateRig =>
    rigOf({ comments: traces(rows), limitsText: BY_CAUSE });

  it('[ADES-28] with no item-escalation line the second failure of the same cause sends the item to a person, and three failures of three causes do not (valid, invalid)', async () => {
    const same = byCause([
      ['r1', 3, 'red', 'failed', 'gate-refused'],
      ['r2', 2, 'red', 'failed', 'session-stuck'],
      ['r3', 1, 'red', 'failed', 'gate-refused'],
    ]);
    await tick(same);
    expect(same.tracker.labelsOf(7)).toContain('wait:owner');
    expect(posted(same)[0]?.split('\n')).toStrictEqual([
      'NEEDS-HUMAN escalation stage=red runs=2 cause=gate-refused',
      `- ${isoOf(SAMPLE_TIME - 3 * DAY)} run=r1 failed class=gate-refused`,
      `- ${isoOf(SAMPLE_TIME - DAY)} run=r3 failed class=gate-refused`,
      'Remove the label wait:owner when the item may run again.',
    ]);
    const other = byCause(THREE);
    await tick(other);
    expect(posted(other)).toStrictEqual([]);
  });

  it('[ADES-29] a run that ended well between two failures of one cause is progress, and a transient cause or another stage never counts (exceptional)', async () => {
    const between = byCause([
      ['r1', 3, 'red', 'failed', 'gate-refused'],
      ['r2', 2, 'red', 'handed-off'],
      ['r3', 1, 'red', 'failed', 'gate-refused'],
    ]);
    await tick(between);
    expect(posted(between)).toStrictEqual([]);
    const outside = byCause([
      ['r1', 4, 'red', 'failed', 'outage'],
      ['r2', 3, 'red', 'failed', 'outage'],
      ['r3', 2, 'plan', 'failed', 'gate-refused'],
      ['r4', 1, 'red', 'failed', 'gate-refused'],
    ]);
    await tick(outside);
    expect(posted(outside)).toStrictEqual([]);
  });

  const verdict = (id: number, stage: string, age: number) =>
    comment(
      id,
      isoOf(SAMPLE_TIME - age * 3_600_000),
      `VERDICT: CHANGES_REQUESTED\nstage=${stage} reviewer=x sha=abc`,
    );
  const dispute = (id: number, age: number) =>
    comment(
      id,
      isoOf(SAMPLE_TIME - age * 3_600_000),
      `DISPUTE round=${String(id)} worker=${AGENT} model=m head=h`,
    );
  const rounds = (state: string, comments: ReturnType<typeof comment>[]) =>
    escalationCheck({
      markers: [],
      items: itemMarkersOf(sampleSnapshot({ issueComments: comments })),
      state,
      now: SAMPLE_TIME,
      limits: DEFAULT_LIMITS,
    });

  it('[ADES-10] 5 verdicts that request changes in one review stage escalate with the rounds line, and 4 do not (valid, invalid)', () => {
    const five = [1, 2, 3, 4, 5].map((id) => verdict(id, 'red-review', 10 - id));
    expect(rounds('red-review', five.slice(1))).toBeUndefined();
    expect(rounds('red-review', five)).toStrictEqual({
      kind: 'escalate',
      why: '5 review rounds in red-review',
      stage: 'red-review',
      count: 5,
      lines: ['NEEDS-HUMAN escalation stage=red-review rounds=5'],
    });
    expect(rounds('plan-review', five)).toBeUndefined();
  });

  it('[ADES-11] 5 DISPUTE markers escalate in any stage, and the newest escalation of any stage resets the count (valid)', () => {
    const five = [1, 2, 3, 4, 5].map((id) => dispute(id, 20 - id));
    expect(rounds('red', five)?.lines).toStrictEqual(['NEEDS-HUMAN escalation stage=red rounds=5']);
    const reset = comment(
      9,
      isoOf(SAMPLE_TIME - 3_600_000),
      'NEEDS-HUMAN escalation stage=red rounds=5',
    );
    expect(rounds('red', [...five, reset])).toBeUndefined();
  });

  it('[ADES-15] disputes that a person cleared by an escalation do not fire again in the next stage (invalid)', () => {
    const five = [1, 2, 3, 4, 5].map((id) => dispute(id, 20 - id));
    const cleared = comment(
      9,
      isoOf(SAMPLE_TIME - 3_600_000),
      'NEEDS-HUMAN escalation stage=green rounds=5',
    );
    for (const stage of ['plan', 'red', 'code-review', 'merge']) {
      expect(rounds(stage, [...five, cleared])).toBeUndefined();
    }
  });

  it('[ADES-12] a verdict or a DISPUTE of an untrusted author counts for nothing (invalid)', () => {
    const forged = [1, 2, 3, 4, 5].map((id) => ({
      ...verdict(id, 'red-review', 10 - id),
      trusted: false,
    }));
    expect(rounds('red-review', forged)).toBeUndefined();
  });

  const approval = (id: number, stage: string, age: number) =>
    comment(
      id,
      isoOf(SAMPLE_TIME - age * 3_600_000),
      `VERDICT: APPROVED\nstage=${stage} reviewer=x sha=abc`,
    );

  it('[ADES-17] the rounds count from the newest approval of the stage: 5 before it and 1 after it do not escalate, and 5 after it do (valid, invalid)', () => {
    const before = [1, 2, 3, 4, 5].map((id) => verdict(id, 'plan-review', 40 - id));
    const approved = approval(6, 'plan-review', 20);
    const after = [7, 8, 9, 10, 11].map((id) => verdict(id, 'plan-review', 20 - id));
    expect(rounds('plan-review', before)?.count).toBe(5);
    expect(rounds('plan-review', [...before, approved, ...after.slice(0, 1)])).toBeUndefined();
    expect(rounds('plan-review', [...before, approved, ...after.slice(0, 4)])).toBeUndefined();
    expect(rounds('plan-review', [...before, approved, ...after])?.count).toBe(5);
  });

  it('[ADES-18] an approval of another stage and an approval of an untrusted author do not start the count again (invalid)', () => {
    const five = [1, 2, 3, 4, 5].map((id) => verdict(id, 'plan-review', 40 - id));
    expect(rounds('plan-review', [...five, approval(6, 'red-review', 20)])?.count).toBe(5);
    const forged = { ...approval(6, 'plan-review', 20), trusted: false };
    expect(rounds('plan-review', [...five, forged])?.count).toBe(5);
  });

  it('[ADES-19] [regression] the later one of the approval and the escalation starts the count, in both orders (exceptional)', () => {
    const escalated = (id: number, age: number) =>
      comment(
        id,
        isoOf(SAMPLE_TIME - age * 3_600_000),
        'NEEDS-HUMAN escalation stage=plan-review rounds=5',
      );
    const between = [11, 12, 13].map((id) => verdict(id, 'plan-review', 40 - id));
    const late = [21, 22].map((id) => verdict(id, 'plan-review', 30 - id));
    const approvalFirst = [approval(1, 'plan-review', 39), ...between, escalated(20, 15), ...late];
    const escalationFirst = [
      escalated(1, 39),
      ...between,
      approval(20, 'plan-review', 15),
      ...late,
    ];
    expect(rounds('plan-review', approvalFirst)).toBeUndefined();
    expect(rounds('plan-review', escalationFirst)).toBeUndefined();
  });

  it('[ADES-20] an approval does not start the count of the disputes again (invalid)', () => {
    const five = [1, 2, 3, 4, 5].map((id) => dispute(id, 20 - id));
    expect(rounds('plan-review', [...five, approval(6, 'plan-review', 2)])?.count).toBe(5);
  });

  it('[ADES-21] the plan reviews of #1538: 8 requests for changes and 3 disputes over its life, and none after the approval of 21 Dec, do not escalate on 24 Dec (exceptional)', () => {
    const at = (id: number, iso: string, body: string) => comment(id, iso, body);
    const review = (round: number, iso: string, word: string) =>
      at(
        round,
        iso,
        `VERDICT: ${word}\nROUND: ${String(round)}\nstage=plan-review round=${String(round)} reviewer=x model=m sha=-`,
      );
    const asked = 'CHANGES_REQUESTED';
    const history = [
      review(1, '2026-12-11T20:57:08Z', asked),
      review(2, '2026-12-11T21:28:37Z', asked),
      review(3, '2026-12-11T21:48:58Z', asked),
      review(4, '2026-12-11T22:06:23Z', asked),
      review(5, '2026-12-12T01:40:52Z', 'APPROVED'),
      review(6, '2026-12-12T03:33:38Z', asked),
      review(7, '2026-12-13T00:17:38Z', asked),
      review(8, '2026-12-14T11:53:23Z', asked),
      review(9, '2026-12-14T12:37:33Z', 'APPROVED'),
      at(20, '2026-12-16T16:11:36Z', `DISPUTE round=1 worker=${AGENT} model=m head=h`),
      review(10, '2026-12-21T00:05:25Z', asked),
      review(11, '2026-12-21T11:11:19Z', 'APPROVED'),
      at(21, '2026-12-21T18:28:27Z', `DISPUTE round=1 worker=${AGENT} model=m head=h`),
      at(22, '2026-12-24T00:50:31Z', `DISPUTE round=3 worker=${AGENT} model=m head=h`),
      at(23, '2026-12-24T06:53:56Z', 'PLAN READY round=17 planner=x model=opus'),
    ];
    const items = itemMarkersOf(sampleSnapshot({ issueComments: history }));
    const check = (limit: number) =>
      escalationCheck({
        markers: [],
        items,
        state: 'plan-review',
        now: Date.parse('2026-12-24T06:56:27Z'),
        limits: { ...DEFAULT_LIMITS, rounds: limit },
      });
    expect(items.filter((item) => item.key === 'verdict-changes-requested')).toHaveLength(8);
    expect(check(DEFAULT_LIMITS.rounds)).toBeUndefined();
    expect(check(4)).toBeUndefined();
    expect(check(3)).toMatchObject({ kind: 'escalate', count: 3 });
  });

  it('[ADES-22] a note that the lane refuses is posted by a later pass, once (exceptional)', async () => {
    const r = rigOf({ comments: traces(THREE) });
    await tick(refusingNote(r, 'unsent'));
    expect(posted(r)).toStrictEqual([]);
    expect(r.tracker.labelsOf(7)).toContain('wait:owner');
    await tick(r);
    await tick(r);
    expect(posted(r)).toHaveLength(1);
  });

  it('[ADES-23] a refused try after one that was sent posts no second note, and another failure owes nothing (valid, invalid)', async () => {
    const sent = rigOf({ comments: traces(THREE) });
    await tick(refusingNote(sent, 'sent'));
    await tick(sent);
    expect(posted(sent)).toHaveLength(1);
    const lost = rigOf({ comments: traces(THREE) });
    for (let index = 0; index < 60; index += 1) lost.tracker.failNext('postComment', 'outage');
    await tick(lost);
    expect(lost.ports.memory.owedNotes.size).toBe(0);
  });

  it('[ADES-24] an older note with the same text does not count as the owed one (valid)', async () => {
    const { r } = await oldNoteRig();
    await tick(refusingNote(r, 'unsent'));
    await tick(r);
    expect(posted(r)).toHaveLength(2);
  });

  it('[ADES-25] an owed note stays owed while the comment list cannot be read (exceptional)', async () => {
    const r = rigOf({});
    const down500 = new TrackerError({
      message: 'down',
      class: 'outage',
      status: undefined,
      write: false,
    });
    const comments = () => async () => Promise.resolve(err(down500));
    const owed = new Map([[7, { body: 'NEEDS-HUMAN x', at: SAMPLE_TIME }]]);
    const down = { ...r.ports, tracker: { ...r.ports.tracker, comments } };
    await sendOwedNotes(down, owed)({});
    expect(owed.size).toBe(1);
    expect(posted(r)).toStrictEqual([]);
    await sendOwedNotes(r.ports, owed)({});
    expect(owed.size).toBe(0);
    expect(posted(r)).toHaveLength(1);
  });

  it('[ADES-26] a failed note write is not proven by an older note with the same text (invalid)', async () => {
    const { r } = await oldNoteRig();
    for (let index = 0; index < 60; index += 1)
      r.tracker.failNext('postComment', 'ambiguous-write');
    await tick(r);
    expect(eventsOf(r, 'escalation-note-failed')).toHaveLength(1);
  });

  it('[ADES-27] a note created between the start and the refusal counts as delivered (valid)', async () => {
    const r = rigOf({ comments: traces(THREE) });
    const { tracker } = r.ports;
    const error = new TrackerError({
      message: 'lane',
      class: 'rate-limited',
      status: undefined,
      write: true,
      refused: 'lane',
    });
    const postComment = (n: number, body: string) =>
      op<{ errors: TrackerError }>('landed-then-refused')(async (ctx) => {
        await ctx.use(tracker.postComment(n, body));
        await r.clock.advance(10_000);
        return ctx.fail(error);
      });
    await tick({ ...r, ports: { ...r.ports, tracker: { ...tracker, postComment } } });
    await tick(r);
    expect(posted(r)).toHaveLength(1);
    expect(r.ports.memory.owedNotes.size).toBe(0);
  });
});
