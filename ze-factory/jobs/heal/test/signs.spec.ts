import { describe, expect, it } from '@rstest/core';
import {
  HOUR,
  at,
  fileOf,
  gatesFor,
  hoursAgo,
  ladder,
  rig,
  said,
  signNames,
  signsFor,
  trace,
  traces,
} from './support/rig.ts';

const DAY = 24;

const expired = (hours: number, reason = 'lease-expired') =>
  said(`RELEASED stage=green worker=w lease-until=none reason=${reason} run=w@r`, hours);

const claimText = (leaseUntil: string, head: string): string =>
  `CLAIM stage=green worker=w model=m lease-until=${leaseUntil} step=code head=${head} run=w@c`;

const HEAD = '1'.repeat(40);

const claimed = (over: { readonly hours?: number; readonly lease?: number } = {}) => ({
  ...said(claimText(at(over.lease ?? 1.6 * HOUR), HEAD), over.hours ?? 3),
  updatedAt: at(1.25 * HOUR),
});

const planReady = () => said('PLAN READY round=1 planner=p model=m', 2);
const redReady = () => said(`RED READY round=1 worker=w model=m sha=${HEAD}`, 2);
const greenReady = () => said(`GREEN READY round=1 worker=w model=m sha=${HEAD}`, 2);

const plan = 'plan';
const review = 'plan-review';

const bounces = (count: number): readonly string[] => [
  ...Array.from({ length: count }, () => [plan, review]).flat(),
  plan,
];

const laterKind = async (comments: ReturnType<typeof traces>, later: number): Promise<string> => {
  const r = rig({ items: [{ number: 7, comments }] });
  await r.pass();
  await r.clock.advance(later);
  return (await r.pass()).plan.kind;
};

const CASES = 'a sign is found exactly at its limit and not one below';

describe(`the signs that code finds: unit tests generated from this BDD description: Given the comments and labels of one issue, When a pass runs, Then ${CASES}`, () => {
  it('[HSG-01] 6 runs in one stage in 72 hours are a hit, 5 are none, and 6 with one of 73 hours ago are none (valid, invalid)', async () => {
    for (const stage of ['green', 'red']) {
      const labels = [`stage:${stage}`];
      const six = await signsFor({ labels, comments: traces(6, { stage }) });
      expect(six).toStrictEqual(['too-many-runs']);
      expect(await signsFor({ labels, comments: traces(5, { stage }) })).toStrictEqual([]);
      const old = [...traces(5, { stage }), trace({ stage, hours: 73 })];
      expect(await signsFor({ labels, comments: old })).toStrictEqual([]);
      const broken = { ...trace({ stage }), createdAt: 'yesterday', updatedAt: 'yesterday' };
      const unknown = [
        ...traces(5, { stage }),
        { ...broken, body: broken.body.replace(/ended=\S+/u, 'ended=x') },
      ];
      expect(await signsFor({ labels, comments: unknown })).toStrictEqual([]);
    }
    const spread = [...traces(3), ...traces(3, { stage: 'red' })];
    expect(await signsFor({ comments: spread })).toStrictEqual([]);
    expect(await laterKind(traces(6), 73 * HOUR)).toBe('done');
  });

  it('[HSG-02] stopped and ownership-lost do not count, and two traces of one run count once (invalid)', async () => {
    const ended = [trace({ outcome: 'stopped' }), trace({ outcome: 'ownership-lost' })];
    expect(await signsFor({ comments: [...traces(5), ...ended] })).toStrictEqual([]);
    const twice = [trace({ run: 'w@same' }), trace({ run: 'w@same', hours: 2 })];
    expect(await signsFor({ comments: [...traces(4), ...twice] })).toStrictEqual([]);
    const ran = (outcome: string, hours: number) => trace({ run: 'w@again', outcome, hours });
    const failed = traces(2, { outcome: 'failed', hours: 5 });
    const stopped = [...failed, ran('failed', 3), ran('stopped', 2)];
    expect(await signsFor({ comments: stopped })).toStrictEqual([]);
    const resumed = [...failed, ran('stopped', 3), ran('failed', 2)];
    expect(await signsFor({ comments: resumed })).toStrictEqual(['repeated-failure']);
  });

  it('[HSG-03] a trace of a job pass and a trace with no stage do not count (invalid)', async () => {
    const others = [trace({ stage: 'heal' }), trace({ stage: '' }), said('TRACE broken')];
    expect(await signsFor({ comments: [...traces(5), ...others] })).toStrictEqual([]);
    for (const jobPass of [
      traces(6, { stage: 'heal' }),
      traces(3, { stage: 'heal', outcome: 'failed' }),
      traces(6, { stage: '' }),
    ]) {
      expect(await signsFor({ comments: jobPass })).toStrictEqual([]);
    }
  });

  it('[HSG-04] a trace of an untrusted login does not count (invalid)', async () => {
    const comments = [...traces(5), trace({ trusted: false })];
    expect(await signsFor({ comments })).toStrictEqual([]);
  });

  it('[HSG-05] two stage labels are a hit, and one stage label with kind labels is none (valid, invalid)', async () => {
    const two = await signsFor({ labels: ['stage:red', 'stage:green'] });
    expect(two).toStrictEqual(['two-stage-labels']);
    const reviews = await signsFor({ labels: ['stage:code-review', 'stage:green'] });
    expect(reviews).toStrictEqual(['two-stage-labels']);
    expect(await signsFor({ labels: ['stage:red', 'kind:bug', 'kind:tooling'] })).toStrictEqual([]);
  });

  it('[HSG-06] 3 expired claims in 7 days are a hit, 2 are none, and 3 with one of 8 days ago are none (valid, invalid)', async () => {
    const hit = [expired(1), expired(50), expired(6.5 * DAY)];
    expect(await signsFor({ comments: hit })).toStrictEqual(['expired-claims']);
    expect(await signsFor({ comments: hit.slice(0, 2) })).toStrictEqual([]);
    const old = [expired(1), expired(50), expired(8 * DAY)];
    expect(await signsFor({ comments: old })).toStrictEqual([]);
    const other = [expired(1), expired(2), expired(3, 'handoff'), expired(4, 'done')];
    expect(await signsFor({ comments: other })).toStrictEqual([]);
    expect(await laterKind(hit, DAY * HOUR)).toBe('done');
  });

  it('[HSG-07] 3 failed or blocked runs in one stage are a hit, and 2 failed with 1 handed off are none (valid, invalid)', async () => {
    const failed = (hours: number, outcome = 'failed', stage = 'green') =>
      trace({ outcome, hours, stage });
    for (const stage of ['green', 'red']) {
      const hit = [
        failed(1, 'failed', stage),
        failed(2, 'blocked', stage),
        failed(3, 'failed', stage),
      ];
      expect(await signsFor({ comments: hit })).toStrictEqual(['repeated-failure']);
    }
    const near = [failed(1), failed(2), failed(3, 'handed-off')];
    expect(await signsFor({ comments: near })).toStrictEqual([]);
    const spread = [failed(1), failed(2), failed(3, 'failed', 'red')];
    expect(await signsFor({ comments: spread })).toStrictEqual([]);
    const old = [failed(1), failed(2), failed(73)];
    expect(await signsFor({ comments: old })).toStrictEqual([]);
    expect(await laterKind([failed(1), failed(2), failed(3)], 73 * HOUR)).toBe('done');
  });

  it('[HSG-08] plan to plan review and back four times is a hit, three times is none, and two runs of one stage are no move (valid, invalid)', async () => {
    const labels = ['stage:plan'];
    const hit = await signsFor({ labels, comments: ladder(bounces(4)) });
    expect(hit).toStrictEqual(['two-states']);
    expect(await signsFor({ labels, comments: ladder(bounces(3)) })).toStrictEqual([]);
    const oneShort = ladder(bounces(4).slice(0, -1));
    expect(await signsFor({ labels, comments: oneShort })).toStrictEqual([]);
    const doubled = ['red', 'red', 'green', 'red', 'green', 'red', 'green'];
    expect(await signsFor({ comments: ladder(doubled) })).toStrictEqual([]);
    expect(await signsFor({ labels, comments: ladder(bounces(4), 80) })).toStrictEqual([]);
    expect(await laterKind(ladder(bounces(4)), 73 * HOUR)).toBe('done');
  });

  it('[HSG-09] three live claims of 2 hours whose heads did not move for an hour are one hit, and two, a new comment, a new head, no head, a young or a dead claim give none (valid, invalid)', async () => {
    const twoPasses = async (
      seed: ReturnType<typeof claimed>,
      change: (r: ReturnType<typeof rig>) => Promise<void> = async () => Promise.resolve(),
    ) => {
      const r = rig({
        items: [
          { number: 7, comments: [seed] },
          { number: 8, comments: [claimed()] },
          { number: 9, comments: [claimed()] },
        ],
      });
      expect((await r.completedPass()).kind).toBe('done');
      await r.clock.advance(0.5 * HOUR);
      expect((await r.pass()).plan.kind).toBe('done');
      await r.clock.advance(0.5 * HOUR);
      await change(r);
      const { plan: second } = await r.pass();
      return second;
    };
    const file = fileOf(await twoPasses(claimed()));
    expect(file.hits).toStrictEqual([]);
    expect(file.claims).toStrictEqual(
      [7, 8, 9].map((issue) => ({ issue, stage: 'green', since: hoursAgo(3), head: HEAD })),
    );
    const stillLong = await twoPasses(claimed(), async (r) => {
      r.add(7, [said('Any news?', -0.9, false)]);
      r.touch(8);
      r.touch(9);
      await Promise.resolve();
    });
    expect(fileOf(stillLong).claims.map(({ issue }) => issue)).toStrictEqual([7, 8, 9]);
    const commented = await twoPasses(claimed(), async (r) => {
      r.add(7, [said('Still at it.', -1)]);
      await Promise.resolve();
    });
    const claim = claimed();
    const moved = await twoPasses(claim, async (r) => {
      await r.tracker.editComment(claim.id, claimText(at(1.6 * HOUR), '2'.repeat(40)))({});
      r.touch(7);
    });
    const headless = { ...claimed(), body: claimText(at(1.6 * HOUR), 'none') };
    const others = [headless, claimed({ hours: 0.9 }), claimed({ lease: 0.5 * HOUR })];
    const plans = [commented, moved];
    for (const other of others) plans.push(await twoPasses(other));
    expect(plans.map((each) => each.kind)).toStrictEqual(plans.map(() => 'done'));
  });

  it('[HSG-10] plan review, red review, code review and merge without their marker are a hit, and each marker of the plan clears it (valid, invalid)', async () => {
    const cases = [
      {
        stage: 'plan-review',
        markers: [
          planReady(),
          said(`VERIFIED sha=${HEAD} files=a command="pnpm test" findings=0`, 2),
        ],
        wrong: redReady(),
      },
      {
        stage: 'red-review',
        markers: [
          redReady(),
          said(`DISPUTE ACCEPTED round=1 worker=w model=m sha=${HEAD}`, 2),
          said(`RED CARRIED sha=${HEAD} model=m`, 2),
        ],
        wrong: planReady(),
      },
      { stage: 'code-review', markers: [greenReady()], wrong: redReady() },
      { stage: 'merge', markers: [greenReady()], wrong: planReady() },
    ];
    for (const { stage, markers, wrong } of cases) {
      const labels = [`stage:${stage}`];
      expect(await signsFor({ labels })).toStrictEqual(['marker-missing']);
      expect(await signsFor({ labels, comments: [wrong] })).toStrictEqual(['marker-missing']);
      for (const marker of markers) {
        expect(await signsFor({ labels, comments: [marker] })).toStrictEqual([]);
      }
    }
    for (const stage of ['plan', 'red', 'green']) {
      expect(await signsFor({ labels: [`stage:${stage}`] })).toStrictEqual([]);
    }
  });

  it('[HSG-11] stage:unknown is a hit, and stage:decide and stage:approval are none (valid, invalid)', async () => {
    expect(await signsFor({ labels: ['stage:unknown'] })).toStrictEqual(['unknown-stage']);
    for (const label of ['stage:decide', 'stage:approval']) {
      expect(await signsFor({ labels: [label] })).toStrictEqual([]);
    }
  });

  it('[HSG-12] a claim ref with no marker in two passes is a hit, and in one pass, with a marker or for a job it is none (valid, invalid)', async () => {
    const twoPasses = async (refs: readonly string[], after = refs, held = false) => {
      const claim = said(claimText(at(2 * HOUR), HEAD), 0.5);
      const r = rig({ items: [{ number: 7, comments: held ? [claim] : [] }] });
      r.board.claimRefs = refs;
      const first = await r.completedPass();
      r.board.claimRefs = after;
      const { plan: second } = await r.pass();
      return [signNames(first, 7), signNames(second, 7)];
    };
    expect(await twoPasses(['claim/green-7'])).toStrictEqual([[], ['lone-claim-ref']]);
    expect(await twoPasses(['claim/green-7'], [])).toStrictEqual([[], []]);
    expect(await twoPasses([], ['claim/green-7'])).toStrictEqual([[], []]);
    expect(await twoPasses(['claim/green-7'], undefined, true)).toStrictEqual([[], []]);
    expect(await twoPasses(['claim/job-heal', 'claim/green-70'])).toStrictEqual([[], []]);
    expect(await twoPasses(['claim/review-7'])).toStrictEqual([[], []]);
  });

  it('[HSG-13] one gate on 3 issues is a hit, on 2 none, three times on one issue none, and the gate none is none (valid, invalid)', async () => {
    const on = (number: number, gate = 'frozen-paths', outcome = 'failed', hours = 1) => ({
      number,
      comments: [trace({ gate, outcome, hours })],
    });
    const hit = [on(7), on(8, 'frozen-paths', 'blocked'), on(9)];
    expect(await gatesFor(hit)).toStrictEqual([{ gate: 'frozen-paths', step: 1 }]);
    expect(await gatesFor(hit.slice(0, 2))).toStrictEqual([]);
    const one = { number: 7, comments: traces(3, { gate: 'red-proof', outcome: 'failed' }) };
    expect(await gatesFor([one])).toStrictEqual([]);
    expect(await gatesFor([on(7, 'none'), on(8, 'none'), on(9, 'none')])).toStrictEqual([]);
    const good = [on(7), on(8), on(9, 'frozen-paths', 'completed')];
    expect(await gatesFor(good)).toStrictEqual([]);
    const old = [on(7), on(8), on(9, 'frozen-paths', 'failed', 73)];
    expect(await gatesFor(old)).toStrictEqual([]);
  });

  it('[HSG-14] NEEDS-HUMAN escalation as the newest ask is a hit, and with a later answer it is none (valid, invalid)', async () => {
    const ask = said('NEEDS-HUMAN escalation stage=green runs=3 window=7d', 5);
    expect(await signsFor({ comments: [ask] })).toStrictEqual(['escalation']);
    const answered = [ask, said('ANSWER: go on', 2)];
    expect(await signsFor({ comments: answered })).toStrictEqual([]);
    const later = [said('ANSWER: go on', 9), ask];
    expect(await signsFor({ comments: later })).toStrictEqual(['escalation']);
    const other = said('NEEDS-HUMAN stage-conflict labels=stage:red,stage:green', 5);
    expect(await signsFor({ comments: [other] })).toStrictEqual([]);
    const untrusted = { ...ask, trusted: false, createdAt: hoursAgo(5) };
    expect(await signsFor({ comments: [untrusted] })).toStrictEqual([]);
    const asked = [ask, said('QUESTION why', 1)];
    expect(await signsFor({ comments: asked })).toStrictEqual([]);
  });
});
