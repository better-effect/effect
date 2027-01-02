import { describe, expect, it } from '@rstest/core';
import type { PassPlan } from '@better-effect/zf-job-contract';
import { healJob } from '../src/job.ts';
import { recordOf } from '../src/record.ts';
import { EMPTY_STORE, storeOf } from '../src/store.ts';
import {
  HOUR,
  SESSION_GAP,
  at,
  fileOf,
  rig,
  said,
  signNames,
  signsFor,
  traces,
} from './support/rig.ts';
import type { Rig } from './support/rig.ts';

const ASK = 'NEEDS-HUMAN escalation stage=green runs=3 window=7d';
const CLAIM = `CLAIM stage=green worker=w model=m lease-until=${at(2 * HOUR)} step=code head=${'1'.repeat(40)} run=w@c`;

async function unreadPass(r: Rig, stop: boolean) {
  if (!stop) r.tracker.failNext('comments', 'outage');
  return (await r.pass({ mayGoOn: () => !stop })).plan;
}

const quiet = (count: number) => ({
  kind: 'done',
  summary: `${String(count)} issues, 0 read, 0 with a sign, 0 sent, ${String(count)} not read`,
});

function orderOf(plan: PassPlan) {
  const input = plan.kind === 'ask-model' ? plan.inputs[0] : undefined;
  return input?.kind === 'file' ? input.about.split('\n') : [];
}

describe('heal evidence: unit tests generated from this BDD description: Given a previous observation, When the evidence changes or cannot be read, Then the job distinguishes an unread issue from a missing sign', () => {
  it('[HEV-01] [regression] only a trusted newer question heading supersedes the escalation (valid, invalid)', async () => {
    const ask = said(ASK, 5);
    const heading = '## Q42: Which stage should resume?';
    expect(await signsFor({ comments: [ask, said(heading)] })).toStrictEqual([]);
    expect(await signsFor({ comments: [ask, said(heading, 1, false)] })).toStrictEqual([
      'escalation',
    ]);
  });

  it('[HEV-02] [regression] a review move needs a successful read before reporting a missing marker (exceptional)', async () => {
    for (const stage of ['plan-review', 'red-review', 'code-review']) {
      const labels = [`stage:${stage}`];
      for (const stop of [false, true]) {
        const r = rig({ items: [{ number: 7 }] });
        await r.completedPass();
        r.touch(7, labels);
        expect(await unreadPass(r, stop)).toStrictEqual(quiet(1));
        expect(signNames(await r.completedPass(), 7)).toStrictEqual(['marker-missing']);
        r.touch(7, labels);
        expect(await unreadPass(r, stop)).toStrictEqual(quiet(1));
        expect(await r.completedPass()).toStrictEqual({
          kind: 'done',
          summary: '1 issues, 1 read, 1 with a sign, 0 sent',
        });
      }
    }
  });

  it('[HEV-03] [regression] two failed reads of a new claim do not make its ref a lone ref (exceptional)', async () => {
    const r = rig({ items: [{ number: 7 }] });
    await r.completedPass();
    r.board.claimRefs = ['claim/green-7'];
    r.add(7, [said(CLAIM)]);
    expect(await unreadPass(r, false)).toStrictEqual(quiet(1));
    expect(await unreadPass(r, false)).toStrictEqual(quiet(1));
    expect((await r.completedPass()).kind).toBe('done');
  });

  it('[HEV-04] [regression] three cached claims count as long only once their records can be read (exceptional)', async () => {
    const numbers = [7, 8, 9];
    const items = numbers.map((number) => ({
      number,
      comments: [{ ...said(CLAIM, 3), updatedAt: at(1.25 * HOUR) }],
    }));
    const r = rig({ items });
    await r.completedPass();
    await r.clock.advance(HOUR);
    for (const number of numbers) r.touch(number);
    expect(await unreadPass(r, true)).toStrictEqual(quiet(3));
    expect(fileOf(await r.completedPass()).claims.map((c) => c.issue)).toStrictEqual(numbers);
  });

  it('[HEV-05] [regression] reversing two stage labels preserves the reported hit (valid)', async () => {
    const labels = ['stage:red', 'stage:green'];
    const r = rig({ items: [{ number: 7, labels }] });
    expect(signNames(await r.completedPass(), 7)).toStrictEqual(['two-stage-labels']);
    r.touch(7, labels.toReversed());
    expect(await r.completedPass()).toStrictEqual({
      kind: 'done',
      summary: '1 issues, 1 read, 1 with a sign, 0 sent',
    });
  });

  it('[HEV-06] [regression] a record missing any required claim or time field invalidates the store (invalid)', () => {
    const record = recordOf({
      number: 7,
      updatedAt: at(0),
      comments: [],
      before: undefined,
      now: Date.parse(at(0)),
    });
    const stored = { ...EMPTY_STORE, sessionAt: 1, facts: { 7: record } };
    expect(storeOf(stored)).toStrictEqual(stored);
    for (const key of ['claim', 'askedAt', 'newestAt', 'updatedAt']) {
      const partial = Object.fromEntries(Object.entries(record).filter(([field]) => field !== key));
      expect(storeOf({ ...stored, facts: { 7: partial } })).toStrictEqual(EMPTY_STORE);
    }
  });

  it('[HEV-07] [regression] an interrupted session retries with a stale warning and no second Loop comment (exceptional)', async () => {
    for (const sign of ['too-many-runs', 'escalation']) {
      for (const stop of [false, true]) {
        const comments = sign === 'escalation' ? [said(ASK)] : traces(6);
        const r = rig({ items: [{ number: 7, comments }] });
        const { plan } = await r.pass();
        expect(orderOf(plan)).toHaveLength(1);
        const first = fileOf(plan).hits[0]?.comment?.firstLine ?? '';
        expect(first).toContain(`Loop: ${sign}`);
        r.add(7, [said(`${first}\nThe cause.`, 0)]);
        await r.clock.advance(SESSION_GAP);
        const retry = await unreadPass(r, stop);
        expect(signNames(retry, 7)).toStrictEqual([sign]);
        const file = fileOf(retry);
        expect(file.notRead).toBe(1);
        expect(file.hits[0]).not.toHaveProperty('comment');
        const lines = orderOf(retry);
        expect(lines).toHaveLength(2);
        expect(lines[1]).toContain('#7.');
      }
    }
  });

  it('[HEV-08] [regression] option problems name the field without adding a config path (invalid)', () => {
    expect(healJob.optionProblems?.({ runsInStage: 0 })).toStrictEqual([
      'runsInStage is no whole number from 1 up',
    ]);
    expect(healJob.optionProblems?.({ weeklyPart: 'yes' })).toStrictEqual([
      'weeklyPart is no boolean',
    ]);
    expect(healJob.optionProblems?.(null)).toStrictEqual(['the block is no object']);
  });
});
