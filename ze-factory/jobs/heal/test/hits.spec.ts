import { describe, expect, it } from '@rstest/core';
import { boardPull } from '@better-effect/zf-job-contract/testkit';
import {
  HOUR,
  fileOf,
  hoursAgo,
  rig,
  said,
  sentOf,
  signNames,
  trace,
  traces,
} from './support/rig.ts';
import type { Item } from './support/rig.ts';

const ASK = 'NEEDS-HUMAN escalation stage=green runs=3 window=7d';
const TWO = ['stage:red', 'stage:green'];

const gated = (count: number): readonly Item[] =>
  Array.from({ length: count }, (_, index) => ({
    number: 10 + index,
    comments: [trace({ gate: 'frozen-paths', outcome: 'failed' })],
  }));

const commentOfHit = async (items: readonly Item[]) => {
  const { plan } = await rig({ items }).pass();
  return fileOf(plan).hits[0]?.comment;
};

describe('which hits go to the model: unit tests generated from this BDD description: Given the signs of the open issues, When passes run, Then the worst hit is first and a hit that a completed pass had comes again only when it gets worse', () => {
  it('[HHT-01] the issue with the most runs is first, before an escalation and the rest (valid)', async () => {
    const r = rig({
      items: [
        { number: 7, labels: TWO },
        { number: 8, comments: [said(ASK)] },
        { number: 9, comments: traces(7) },
        { number: 10, comments: traces(9) },
      ],
    });
    const { plan } = await r.pass();
    expect(sentOf(plan)).toStrictEqual([10, 9, 8, 7]);
  });

  it('[HHT-02] one issue with three signs is one hit with three signs (valid)', async () => {
    const r = rig({
      items: [{ number: 7, labels: TWO, comments: traces(6, { outcome: 'failed' }) }],
    });
    const { plan } = await r.pass();
    expect(sentOf(plan)).toStrictEqual([7]);
    expect(signNames(plan, 7)).toStrictEqual([
      'repeated-failure',
      'too-many-runs',
      'two-stage-labels',
    ]);
  });

  it('[HHT-03] 6 runs that were read and then 10 are not sent, and 11 are (valid, invalid)', async () => {
    const r = rig({ items: [{ number: 7, comments: traces(6) }] });
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    r.add(7, traces(4, { hours: 0.5 }));
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
    r.add(7, traces(1, { hours: 0.25 }));
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
  });

  it('[HHT-04] a new sign sends a read issue again, and a sign that went away does not (valid, invalid)', async () => {
    const r = rig({ items: [{ number: 7, comments: traces(6) }] });
    await r.completedPass();
    r.touch(7, TWO);
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    r.touch(7, ['stage:green']);
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
  });

  it('[HHT-05] 12 hits give 10, and the next pass gives the other 2 (valid)', async () => {
    const numbers = Array.from({ length: 12 }, (_, index) => 101 + index);
    const r = rig({ items: numbers.map((number) => ({ number, labels: TWO })) });
    const first = sentOf(await r.completedPass());
    const second = sentOf(await r.completedPass());
    expect(first).toHaveLength(10);
    expect(second).toHaveLength(2);
    expect([...first, ...second].toSorted((a, b) => a - b)).toStrictEqual(numbers);
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
  });

  it('[HHT-06] a closed issue with an open PR changes the summary and is no hit (valid)', async () => {
    const plain = await rig({ items: [{ number: 7 }] }).pass();
    const r = rig({ items: [{ number: 7 }] });
    r.board.pulls = [boardPull(70, 4321)];
    const { plan } = await r.pass();
    expect(plan.kind).toBe('done');
    expect(plan).not.toStrictEqual(plain.plan);
  });

  it('[HHT-07] a hit holds at most 20 runs, newest first, each with its class and gate (valid)', async () => {
    const comments = Array.from({ length: 25 }, (_, index) =>
      trace({ hours: 30 - index, cause: 'runner-fault', gate: 'red-proof' }),
    );
    const { plan } = await rig({ items: [{ number: 7, comments }] }).pass();
    const runs = fileOf(plan).hits[0]?.runs ?? [];
    expect(runs).toHaveLength(20);
    const times = runs.map((run) => Date.parse(run.at));
    expect(times).toStrictEqual(times.toSorted((a, b) => b - a));
    expect(times[0]).toBe(Date.parse(hoursAgo(6)));
    expect(runs[0]).toMatchObject({
      stage: 'green',
      outcome: 'completed',
      class: 'runner-fault',
      gate: 'red-proof',
    });
  });

  it('[HHT-08] a gate read at 3 issues sends nothing at 5 and comes again at 6 (valid, invalid)', async () => {
    const r = rig({ items: gated(6) });
    r.set(gated(3));
    const first = await r.completedPass();
    expect(fileOf(first).gates).toMatchObject([{ gate: 'frozen-paths', step: 1 }]);
    r.set(gated(5));
    expect((await r.completedPass()).kind).toBe('done');
    r.set(gated(6));
    const third = await r.completedPass();
    expect(fileOf(third).gates).toMatchObject([{ gate: 'frozen-paths', step: 2 }]);
  });

  it('[HHT-09] a gate that falls and comes back within 72 hours sends nothing (invalid)', async () => {
    for (const [high, low] of [
      [6, 4],
      [3, 2],
    ] as const) {
      const r = rig({ items: gated(high) });
      await r.completedPass();
      r.set(gated(low));
      expect((await r.completedPass()).kind).toBe('done');
      await r.clock.advance(HOUR);
      r.set(gated(high));
      expect((await r.completedPass()).kind).toBe('done');
    }
  });

  it('[HHT-10] the comment of each of the two signs has its first line, and a new step gives a new one (valid)', async () => {
    for (const stage of ['green', 'red']) {
      const labels = [`stage:${stage}`];
      const six = await commentOfHit([{ number: 7, labels, comments: traces(6, { stage }) }]);
      expect(six).toStrictEqual({
        firstLine: `Loop: too-many-runs in ${stage}, step 1.`,
        stands: false,
      });
      const eleven = await commentOfHit([{ number: 7, labels, comments: traces(11, { stage }) }]);
      expect(eleven?.firstLine).toBe(`Loop: too-many-runs in ${stage}, step 2.`);
      const ask = said(ASK, 5);
      const escalated = await commentOfHit([{ number: 7, labels, comments: [ask] }]);
      expect(escalated?.firstLine).toBe(`Loop: escalation in ${stage} of ${ask.createdAt}.`);
    }
  });

  it('[HHT-11] the comment stands for the same line of a trusted login, and not for an untrusted one or another step (valid, invalid)', async () => {
    const line = 'Loop: too-many-runs in green, step 1.';
    const cases = [
      { comment: said(`${line}\nThe cause.`), stands: true },
      { comment: { ...said(line), author: 'another' }, stands: true },
      { comment: said(line, 1, false), stands: false },
      { comment: said('Loop: too-many-runs in green, step 2.'), stands: false },
      { comment: said(`See: ${line}`), stands: false },
    ];
    for (const { comment, stands } of cases) {
      const found = await commentOfHit([{ number: 7, comments: [...traces(6), comment] }]);
      expect(found).toStrictEqual({ firstLine: line, stands });
    }
  });
});
