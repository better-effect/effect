import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import {
  BODIES,
  GOOD_STATUS,
  openPull,
  review,
  reviewSeed,
  status,
  swap,
  verdict,
  writes,
} from './review-kit.ts';

const ISSUE = SAMPLE_ISSUE;
const LOCAL = 'c'.repeat(40);
const OTHER = 'd'.repeat(40);
const WHO = `worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const UNPUSHED = 'the run has commits that are not pushed: put a push effect before this marker';

const red: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'tests-ready',
  bodyFile: 'bodies/ready.md',
};
const push: ResultEffect = { kind: 'push' };

function redSeed(
  effects: readonly ResultEffect[],
  git: NonNullable<Parameters<typeof seedBench>[0]>['git'] = {},
  head = 'none',
): Bench {
  return seedBench({ state: 'red', labels: ['stage:red'], effects, run: { head }, git });
}

function movingRemote(bench: Bench, start: Readonly<Record<string, string>>): Bench {
  const remote = new Map(Object.entries(start));
  const { git } = bench;
  const moving: Bench['git'] = {
    ...git,
    remoteHead: (branch) => async () => Promise.resolve(ok(remote.get(branch))),
    push: (cwd, refspec, env) => {
      remote.set(refspec.replace('HEAD:refs/heads/', ''), LOCAL);
      return git.push(cwd, refspec, env);
    },
  };
  return { ...bench, deps: { ...bench.deps, git: moving } };
}

function readyBodies(bench: Bench): readonly string[] {
  return bench.tracker
    .commentsOf(ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('RED READY'));
}

describe('ready marker: unit tests generated from this BDD description: Given a ready marker and a run that may have commits that are not on the remote, When the result has or has not a push effect before the marker, Then the sha is the head of that push, a forgotten push is refused with a plain text and nothing is written, and a run with no commits and no push gets the remote head', () => {
  it('[RDY-01] a RED READY with a local commit that is not pushed and no push effect is refused and nothing is written (invalid)', async () => {
    const bench = redSeed([red], { head: LOCAL, own: [LOCAL] });
    const end = await runBench(bench, {
      'bodies/ready.md': `RED READY round=1 ${WHO} sha=${LOCAL}\n\nfailing cases`,
    });
    expect(end).toStrictEqual({ kind: 'refused', index: 0, why: UNPUSHED });
    expect(writes(bench)).toStrictEqual([]);
    expect(readyBodies(bench)).toStrictEqual([]);
  });

  it('[RDY-02] a GREEN READY with a local commit that is not pushed and no push effect is refused up front, even after other effects (invalid)', async () => {
    const note: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'none',
      bodyFile: 'bodies/note.md',
    };
    const green: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'implementation-ready',
      bodyFile: 'bodies/ready.md',
    };
    const bench = seedBench({
      state: 'green',
      labels: ['stage:green'],
      effects: [note, { kind: 'mark-pr-ready' }, green],
      pulls: [{ ...openPull(), draft: true }],
      run: { pull: 7 },
      git: { head: LOCAL, own: [LOCAL] },
    });
    const end = await runBench(bench, {
      'bodies/note.md': 'a note',
      'bodies/ready.md': `GREEN READY round=1 ${WHO} sha=${LOCAL}`,
    });
    expect(end).toMatchObject({ kind: 'refused', index: 2, why: UNPUSHED });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RDY-03] with a push effect before the marker, a wrong sha is replaced by the head of the push (valid)', async () => {
    const seeded = redSeed([push, red], { head: LOCAL, own: [LOCAL] });
    const bench = movingRemote(seeded, { [`issue-${String(ISSUE)}`]: SAMPLE_SHA });
    const end = await runBench(bench, {
      'bodies/ready.md': `RED READY round=1 ${WHO} sha=${OTHER}`,
    });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(readyBodies(seeded)).toStrictEqual([`RED READY round=1 ${WHO} sha=${LOCAL}`]);
  });

  it('[RDY-04] a run with no commit, no push and sha=none gets the remote head (valid)', async () => {
    const bench = redSeed([red], {}, '');
    const end = await runBench(bench, { 'bodies/ready.md': `RED READY round=1 ${WHO} sha=none` });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(readyBodies(bench)).toStrictEqual([`RED READY round=1 ${WHO} sha=${SAMPLE_SHA}`]);
  });

  it('[RDY-05] a run with no commit and no push whose sha is another non-empty value goes to the check and is refused (invalid)', async () => {
    const bench = redSeed([red]);
    const end = await runBench(bench, {
      'bodies/ready.md': `RED READY round=1 ${WHO} sha=${OTHER}`,
    });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: `sha= must be ${SAMPLE_SHA}, it is ${OTHER}`,
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RDY-06] a push before the marker on a branch that is not on the remote gives the head to the marker (exceptional)', async () => {
    const seeded = redSeed([push, red], {
      head: LOCAL,
      own: [LOCAL],
      remote: { main: SAMPLE_SHA },
    });
    const bench = movingRemote(seeded, { main: SAMPLE_SHA });
    const end = await runBench(bench, { 'bodies/ready.md': 'RED READY' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(readyBodies(seeded)).toStrictEqual([`RED READY round=1 ${WHO} sha=${LOCAL}`]);
  });

  it('[RDY-07] a verdict status gets the round and the model of the verdict, and the written status is right (valid)', async () => {
    const wrongStatus = status('CHANGES REQUESTED round 9 by someone-else');
    const bench = seedBench(reviewSeed([review, verdict, wrongStatus, swap]));
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 4 });
    const call = bench.tracker.calls.find((item) => item.method === 'setVerdictStatus');
    expect(call?.args).toStrictEqual([SAMPLE_SHA, 'failure', GOOD_STATUS]);
    expect(bench.log.events.filter((event) => event.event === 'effect-normalized')).toStrictEqual([
      {
        slot: bench.input.slot,
        event: 'effect-normalized',
        detail: {
          index: 2,
          replaced: ['round: 9 -> 1', `model: someone-else -> ${SAMPLE_MODEL}`],
        },
      },
    ]);
  });

  it('[RDY-08] a verdict status with a wrong word keeps its refusal after the round is set (invalid)', async () => {
    const wrongWord = status(`APPROVED round 9 by ${SAMPLE_MODEL}`);
    const bench = seedBench(reviewSeed([review, verdict, wrongWord, swap]));
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'refused', index: 2 });
    expect(writes(bench)).toStrictEqual([]);
  });
});
