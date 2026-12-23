import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import {
  BODIES,
  GOOD_STATUS,
  openPull,
  PULL,
  reviewSeed,
  review,
  status,
  swap,
  verdict,
  writes,
} from './review-kit.ts';

describe('upfront checks: unit tests generated from this BDD description: Given a result with several effects, When one effect has a bad shape or a bad reference, Then the result is refused with the text of that effect before any effect is written, and a result with no bad effect is written as before', () => {
  it('[UPF-01] a good four-effect review result is written in order (valid)', async () => {
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), swap]));
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(writes(bench)).toStrictEqual([
      'postReview',
      'postComment',
      'setVerdictStatus',
      'swapLabel',
      'labelPull',
    ]);
  });

  it('[UPF-02] a status description in free text is written by the director from the state, and a state that does not go with the verdict at the third effect writes nothing and keeps the refusal text (valid, invalid)', async () => {
    const free = seedBench(reviewSeed([review, verdict, status('CHANGES_REQUESTED'), swap]));
    expect(await runBench(free, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
    const wrong: ResultEffect = { kind: 'verdict-status', state: 'success', description: 'fine' };
    const bench = seedBench(reviewSeed([review, verdict, wrong, swap]));
    const end = await runBench(bench, BODIES);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 2,
      why: 'success does not go with APPROVED after a changes-requested verdict',
    });
    expect(writes(bench)).toStrictEqual([]);
    expect(bench.tracker.commentsOf(PULL)).toStrictEqual([]);
  });

  it('[UPF-03] a bad effect at the first position writes nothing (invalid)', async () => {
    const bad: ResultEffect = { kind: 'review', file: 'missing.json' };
    const bench = seedBench(reviewSeed([bad, verdict, status(GOOD_STATUS), swap]));
    const end = await runBench(bench, BODIES);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'missing.json does not exist in the run folder',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-04] a bad effect in the middle writes nothing (invalid)', async () => {
    const wrongSha = `VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${'c'.repeat(40)}`;
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), swap]));
    const end = await runBench(bench, { ...BODIES, 'bodies/verdict.md': wrongSha });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: `line 3: sha= must be ${SAMPLE_SHA}, it is ${'c'.repeat(40)}`,
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-17] a verdict with no field line gets the fields of the director, and the refusal names only the sha that the model must give (invalid)', async () => {
    const noFields = 'VERDICT: CHANGES_REQUESTED\nROUND: 1\nThe change has a fault.';
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), swap]));
    const end = await runBench(bench, { ...BODIES, 'bodies/verdict.md': noFields });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: `line 3: sha= must be ${SAMPLE_SHA}, it is absent`,
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-05] a bad effect at the last position writes nothing (invalid)', async () => {
    const lastBad: ResultEffect = { kind: 'add-label', label: 'bogus' };
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), lastBad]));
    const end = await runBench(bench, BODIES);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 3,
      why: 'bogus is not a label a result may add',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-06] a status that disagrees with the verdict this result posts is refused before the verdict is posted (invalid)', async () => {
    const wrongWord = status(`APPROVED round 1 by ${SAMPLE_MODEL}`);
    const bench = seedBench(reviewSeed([review, verdict, wrongWord, swap]));
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'refused', index: 2 });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-07] a placeholder that points at no earlier effect is refused before any write (invalid)', async () => {
    const bench = seedBench({
      state: 'plan',
      labels: ['stage:plan'],
      effects: [
        { kind: 'add-label', label: 'wait:owner' },
        { kind: 'edit-issue-body', bodyFile: 'bodies/b.md' },
      ],
    });
    const end = await runBench(bench, { 'bodies/b.md': 'see {{url:5}}' });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: 'unresolved placeholders {{url:5}}',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-08] a placeholder that points at an earlier effect of the result waits for its receipt and is resolved (valid)', async () => {
    const bench = seedBench({
      state: 'plan',
      labels: ['stage:plan'],
      effects: [
        { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'bodies/a.md' },
        { kind: 'edit-issue-body', bodyFile: 'bodies/b.md' },
      ],
    });
    const end = await runBench(bench, { 'bodies/a.md': 'note', 'bodies/b.md': 'see {{url:0}}' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(bench.tracker.issueOf(SAMPLE_ISSUE)?.body).toContain('#issuecomment-');
  });

  it('[UPF-09] an unreadable snapshot ends the effects before the first write (exceptional)', async () => {
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), swap]));
    for (let n = 0; n < 8; n += 1) bench.tracker.failNext('issue', 'outage');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'failed-no-write', cause: 'snapshot-unreadable', index: 0 });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-15] a first snapshot read that fails while later reads work writes nothing and ends failed-no-write (exceptional)', async () => {
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), swap]));
    for (let n = 0; n < 3; n += 1) bench.tracker.failNext('issue', 'outage');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'failed-no-write', cause: 'snapshot-unreadable' });
    expect(writes(bench)).toStrictEqual([]);
    const again = await runBench(bench, BODIES);
    expect(again).toMatchObject({ kind: 'done', effectsDone: 4 });
  });

  it('[UPF-16] a readable snapshot runs the up-front checks and the effects as before (valid)', async () => {
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), swap]));
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
  });

  it('[UPF-10] a marker that needs the PR to be ready is not refused for the draft state before the mark-pr-ready of the same result (valid)', async () => {
    const ready = `GREEN READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
    const effects: readonly ResultEffect[] = [
      { kind: 'mark-pr-ready' },
      { kind: 'comment', on: 'issue', marker: 'implementation-ready', bodyFile: 'bodies/ready.md' },
    ];
    const bench = seedBench({
      state: 'green',
      labels: ['stage:green'],
      effects,
      pulls: [{ ...openPull(), draft: true }],
      run: { pull: PULL },
    });
    const end = await runBench(bench, { 'bodies/ready.md': ready });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(['markReady', 'postComment']);
  });

  it('[UPF-11] a bad marker line is refused up front even when a push comes before it (invalid)', async () => {
    const effects: readonly ResultEffect[] = [
      { kind: 'push' },
      { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: 'bodies/ready.md' },
    ];
    const bench = seedBench({ state: 'red', labels: ['stage:red'], effects });
    const end = await runBench(bench, { 'bodies/ready.md': 'PLAN READY round=1' });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: 'the first line is not a tests-ready marker',
    });
    expect(bench.git.shaPushes).toStrictEqual([]);
  });

  it('[UPF-12] a wrong swap row is refused up front even when a comment comes before it (invalid)', async () => {
    const badSwap: ResultEffect = {
      kind: 'swap-state-label',
      from: 'code-review',
      to: 'plan',
      row: 'no-such-row',
    };
    const bench = seedBench(reviewSeed([review, verdict, status(GOOD_STATUS), badSwap]));
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'refused', index: 3 });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPF-13] a run that made no commit has the head none: the sha of RED READY is the head that the push of the same result gives, and the result is written (valid)', async () => {
    const effects: readonly ResultEffect[] = [
      { kind: 'push' },
      { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: 'bodies/ready.md' },
    ];
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects,
      run: { head: 'none' },
    });
    const ready = `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
    const end = await runBench(bench, { 'bodies/ready.md': ready });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
  });

  it('[UPF-14] a run that made no commit and writes sha=none in RED READY gets the head of the push in the written body (valid)', async () => {
    const effects: readonly ResultEffect[] = [
      { kind: 'push' },
      { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: 'bodies/ready.md' },
    ];
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects,
      run: { head: 'none' },
    });
    const ready = `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=none`;
    const end = await runBench(bench, { 'bodies/ready.md': ready });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(
      bench.tracker
        .commentsOf(SAMPLE_ISSUE)
        .map((comment) => comment.body)
        .filter((body) => body.startsWith('RED READY')),
    ).toStrictEqual([
      `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`,
    ]);
  });
  it('[UPF-18] a hand-off from red to red-review of an item with no PR and no open-pr effect is refused before the first write, with the text that names the effect to add (invalid)', async () => {
    const effects: readonly ResultEffect[] = [
      { kind: 'push' },
      { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: 'bodies/ready.md' },
      { kind: 'swap-state-label', from: 'red', to: 'red-review', row: 'red-handoff' },
    ];
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects,
      run: { head: 'none' },
    });
    const ready = `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
    const end = await runBench(bench, { 'bodies/ready.md': ready });
    expect(end).toMatchObject({ kind: 'refused', index: 2 });
    expect(end.kind === 'refused' ? end.why : '').toContain('add the effect `open-pr`');
    expect(writes(bench)).toStrictEqual([]);
  });
});
