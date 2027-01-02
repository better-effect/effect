import { describe, expect, it } from '@rstest/core';
import { boardPull } from '@better-effect/zf-job-contract/testkit';
import {
  HOUR,
  SESSION_GAP,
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

const expired = (hours: number) =>
  said('RELEASED stage=green worker=w lease-until=none reason=lease-expired run=w@r', hours);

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
        { number: 6, labels: TWO },
        { number: 7, labels: TWO, comments: [expired(1), expired(2), expired(3)] },
        { number: 8, comments: [said(ASK)] },
        { number: 9, comments: traces(9) },
        { number: 10, comments: traces(7) },
      ],
    });
    const { plan } = await r.pass();
    expect(sentOf(plan)).toStrictEqual([9, 10, 8, 7, 6]);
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

  it('[HHT-03] after 6 runs that were read, 10 are not sent and 11 are, 20 are not and 21 are, 40 are not and 41 are (valid, invalid)', async () => {
    const r = rig({ items: [{ number: 7, comments: traces(6) }] });
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    for (const more of [4, 9, 19]) {
      r.add(7, traces(more, { hours: 0.5 }));
      expect(sentOf(await r.completedPass())).toStrictEqual([]);
      r.add(7, traces(1, { hours: 0.25 }));
      expect(sentOf(await r.completedPass())).toStrictEqual([7]);
      expect(sentOf(await r.completedPass())).toStrictEqual([]);
    }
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
    const near = rig({ items: [{ number: 7 }] });
    near.board.pulls = [boardPull(70, 7)];
    expect((await near.pass()).plan).toStrictEqual(plain.plan);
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
      cost: 1.5,
      run: /run=(\S+)/u.exec(comments[24]?.body ?? '')?.[1],
    });
  });

  it('[HHT-08] a gate read at 3 issues sends nothing at 5 and comes again at 6 (valid, invalid)', async () => {
    const r = rig({ items: gated(6) });
    r.set(gated(3));
    const first = await r.completedPass();
    expect(fileOf(first).gates).toMatchObject([{ gate: 'frozen-paths', issues: 3, step: 1 }]);
    r.set(gated(5));
    expect((await r.completedPass()).kind).toBe('done');
    r.set(gated(6));
    const third = await r.completedPass();
    expect(fileOf(third).gates).toMatchObject([{ gate: 'frozen-paths', issues: 6, step: 2 }]);
    const other = [30, 31, 32].map((number) => ({
      number,
      comments: [trace({ gate: 'red-proof', outcome: 'failed' })],
    }));
    const two = rig({ items: [...gated(3), ...other] });
    two.set(gated(3));
    await two.completedPass();
    two.set([...gated(3), ...other]);
    const second = fileOf(await two.completedPass());
    expect(second.gates).toMatchObject([{ gate: 'red-proof', step: 1 }]);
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

  it('[HHT-12] a loop in another stage goes to the model, also when the old loop has more runs, and the old one does not come again (valid, invalid)', async () => {
    const r = rig({ items: [{ number: 7, comments: traces(12, { stage: 'plan', hours: 20 }) }] });
    expect(fileOf(await r.completedPass()).hits[0]?.stage).toBe('plan');
    r.add(7, traces(5, { stage: 'red', hours: 2 }));
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
    r.add(7, traces(1, { stage: 'red' }));
    const [hit] = fileOf(await r.completedPass()).hits;
    expect(hit).toMatchObject({
      issue: 7,
      stage: 'red',
      comment: { firstLine: 'Loop: too-many-runs in red, step 1.', stands: false },
    });
    r.add(7, traces(1, { stage: 'plan', hours: 0.5 }));
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
    const planned = traces(3, { stage: 'plan', outcome: 'failed', hours: 20 });
    const failing = rig({ items: [{ number: 7, comments: planned }] });
    expect(sentOf(await failing.completedPass())).toStrictEqual([7]);
    failing.add(7, traces(3, { stage: 'red', outcome: 'failed', hours: 2 }));
    const [second] = fileOf(await failing.completedPass()).hits;
    expect(second).toMatchObject({ issue: 7, stage: 'red' });
    expect(sentOf(await failing.completedPass())).toStrictEqual([]);
  });

  it('[HHT-13] a second escalation after an answer goes to the model, and one that was read does not (valid, invalid)', async () => {
    const r = rig({ items: [{ number: 7, comments: [said(ASK, 9)] }] });
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
    const second = said(ASK, 2);
    r.add(7, [said('ANSWER: go on', 3), second]);
    const [hit] = fileOf(await r.completedPass()).hits;
    expect(hit?.comment?.firstLine).toBe(`Loop: escalation in green of ${second.createdAt}.`);
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
  });

  it('[HHT-14] with a loop and an escalation the comment is the one that does not stand yet (valid)', async () => {
    const loop = 'Loop: too-many-runs in green, step 1.';
    const ask = said(ASK, 5);
    const asked = `Loop: escalation in green of ${ask.createdAt}.`;
    const base = [...traces(6), ask];
    const cases = [
      { posted: [], firstLine: loop, stands: false },
      { posted: [said(loop)], firstLine: asked, stands: false },
      { posted: [said(asked)], firstLine: loop, stands: false },
      { posted: [said(loop), said(asked)], firstLine: loop, stands: true },
    ];
    for (const { posted, firstLine, stands } of cases) {
      const found = await commentOfHit([{ number: 7, comments: [...base, ...posted] }]);
      expect(found).toStrictEqual({ firstLine, stands });
    }
  });

  it('[HHT-15] an issue that moved on keeps the stage and the runs of its failures (valid)', async () => {
    const failed = traces(3, { stage: 'red', outcome: 'failed', hours: 5 });
    const { plan } = await rig({
      items: [{ number: 7, comments: [...failed, trace({ hours: 2 })] }],
    }).pass();
    const [hit] = fileOf(plan).hits;
    expect(hit?.stage).toBe('red');
    expect(hit?.runs.map((run) => run.stage)).toStrictEqual(['red', 'red', 'red']);
  });

  it('[HHT-16] a hit holds the newest cause line of its stage, on one line of 200 characters, and none when no run has one (valid, invalid)', async () => {
    const causeOf = async (notes: readonly string[]) => {
      const comments = notes.map((note, index) => trace({ note, hours: 9 - index / 10 }));
      const other = trace({ stage: 'red', note: '\ncause: another stage', hours: 1 });
      const { plan } = await rig({
        items: [{ number: 7, comments: [...comments, ...traces(5, { hours: 20 }), other] }],
      }).pass();
      return fileOf(plan).hits[0]?.cause;
    };
    expect(await causeOf(['\ncause: old', '\nread: a.md\ncause: gate-tool-fault', ''])).toBe(
      'gate-tool-fault',
    );
    expect(Array.from((await causeOf([`\ncause: ${'x'.repeat(900)}`])) ?? '')).toHaveLength(200);
    expect(await causeOf(['', '\nsummary: the cause: none'])).toBe('');
  });

  it('[HHT-18] a step that was read stays read when the count falls and another sign goes to the model (invalid)', async () => {
    const old = traces(5, { hours: 60 });
    const r = rig({ items: [{ number: 7, comments: [...old, ...traces(6)] }] });
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    await r.clock.advance(12 * HOUR);
    r.touch(7, TWO);
    const { hits } = fileOf(await r.completedPass());
    expect(hits[0]?.signs[0]?.facts).toBe('6 runs in green');
    r.add(7, traces(5, { hours: 0.5 }));
    expect(sentOf(await r.completedPass())).toStrictEqual([]);
  });

  it('[HHT-19] an issue that was closed and is open again is new (valid)', async () => {
    const items = [{ number: 7, labels: TWO }];
    const r = rig({ items });
    await r.completedPass();
    r.set([]);
    expect((await r.completedPass()).kind).toBe('done');
    r.set(items);
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    const looped = [{ number: 8, comments: traces(6) }];
    const loop = rig({ items: looped });
    await loop.completedPass();
    loop.set([]);
    await loop.completedPass();
    loop.set(looped);
    expect(sentOf(await loop.completedPass())).toStrictEqual([8]);
  });

  it('[HHT-17] long claims that were read do not come again, and three new ones do (valid, invalid)', async () => {
    const long = (number: number): Item => {
      const body = `CLAIM stage=green worker=w model=m lease-until=${hoursAgo(-40)} step=code head=${'1'.repeat(40)} run=w@${String(number)}`;
      return { number, comments: [{ ...said(body, 3), updatedAt: hoursAgo(-40) }] };
    };
    const r = rig({ items: [1, 2, 3, 4, 5, 6].map(long) });
    r.set([1, 2, 3].map(long));
    await r.completedPass();
    await r.clock.advance(SESSION_GAP);
    const issues = async () => {
      const plan = await r.completedPass();
      return plan.kind === 'done' ? [] : fileOf(plan).claims.map(({ issue }) => issue);
    };
    expect(await issues()).toStrictEqual([1, 2, 3]);
    r.set([1, 2, 3, 4, 5].map(long));
    expect(await issues()).toStrictEqual([]);
    await r.clock.advance(SESSION_GAP);
    expect(await issues()).toStrictEqual([]);
    r.set([1, 2, 3, 4, 5, 6].map(long));
    expect(await issues()).toStrictEqual([]);
    await r.clock.advance(SESSION_GAP);
    expect(await issues()).toStrictEqual([4, 5, 6]);
    expect(await issues()).toStrictEqual([]);
    for (const number of [1, 2, 3]) {
      const body = `CLAIM stage=green worker=w model=m lease-until=${hoursAgo(-40)} step=code head=${'2'.repeat(40)} run=w@next-${String(number)}`;
      r.add(number, [{ ...said(body, 1), updatedAt: hoursAgo(-40) }]);
    }
    expect(await issues()).toStrictEqual([]);
    await r.clock.advance(SESSION_GAP);
    expect(await issues()).toStrictEqual([1, 2, 3]);
  });

  it('[HHT-20] a gate that was away for 71 hours stays read, and one that was away for 72 hours is new (valid, invalid)', async () => {
    for (const { away, kind } of [
      { away: 71, kind: 'done' },
      { away: 72, kind: 'ask-model' },
    ]) {
      const failed = (hours: number) => trace({ gate: 'red-proof', outcome: 'failed', hours });
      const items = [7, 8, 9].map((number) => ({ number, comments: [failed(1)] }));
      const r = rig({ items });
      const { runId } = await r.pass();
      r.kit.completed.add(runId);
      r.set(items.slice(1));
      await r.clock.advance(away * HOUR);
      await r.pass();
      r.set(items);
      for (const { number } of items) r.add(number, [failed(-away)]);
      expect((await r.pass()).plan.kind).toBe(kind);
    }
  });

  it('[HHT-21] two stage labels, a missing marker or an unknown stage are new when they come back or when the stage is another one (valid, invalid)', async () => {
    const other = ['stage:merge', 'stage:plan'];
    const r = rig({ items: [{ number: 7, labels: TWO }] });
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    r.touch(7, other);
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    expect((await r.completedPass()).kind).toBe('done');
    r.touch(7);
    expect((await r.completedPass()).kind).toBe('done');
    r.touch(7, other);
    expect(sentOf(await r.completedPass())).toStrictEqual([7]);
    const review = rig({ items: [{ number: 7, labels: ['stage:plan-review'] }] });
    expect(sentOf(await review.completedPass())).toStrictEqual([7]);
    review.touch(7, ['stage:code-review']);
    expect(sentOf(await review.completedPass())).toStrictEqual([7]);
    const odd = rig({ items: [{ number: 7, labels: ['stage:unknown'] }] });
    expect(sentOf(await odd.completedPass())).toStrictEqual([7]);
    odd.touch(7, ['stage:odd']);
    expect(sentOf(await odd.completedPass())).toStrictEqual([7]);
  });

  it('[HHT-22] [regression] a gate reported at six issues stays quiet at nine and returns at twelve (valid, invalid)', async () => {
    const r = rig({ items: gated(12) });
    r.set(gated(6));
    expect(fileOf(await r.completedPass()).gates).toStrictEqual([
      { gate: 'frozen-paths', issues: 6, step: 2 },
    ]);
    r.set(gated(9));
    expect((await r.completedPass()).kind).toBe('done');
    r.set(gated(12));
    expect(fileOf(await r.completedPass()).gates).toStrictEqual([
      { gate: 'frozen-paths', issues: 12, step: 3 },
    ]);
  });
});
