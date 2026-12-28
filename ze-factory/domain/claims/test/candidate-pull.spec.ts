import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Pick } from '@better-effect/tools-pick';
import type { PullSnapshot } from '@better-effect/zf-model';
import { samplePull } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import { lineWithPull } from '../src/candidate-pull.ts';
import type { PullFound } from '../src/candidate-pull.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const PULL = samplePull(9, { branch: 'issue-7' });

function rigOf(pulls: readonly PullSnapshot[] = [PULL]): CandidateRig {
  return candidateRig({ issues: [redIssue(7, ['stage:red-review'])], pulls });
}

function lineOf(state: string, pull?: number): Pick {
  return { number: 7, state, title: 'item', priority: 'P2', hint: '', pull };
}

async function found(r: CandidateRig, line: Pick, findPull = true): Promise<PullFound> {
  const ended = await run(lineWithPull({ ...r.ports, findPull }, line));
  return ended.kind === 'ok' ? ended.value : panic(new Error(`lineWithPull ${ended.kind}`));
}

function asked(r: CandidateRig): number {
  return r.tracker.calls.filter((call) => call.method === 'openPullOf').length;
}

describe('the PR of a line: unit tests generated from this BDD description: Given a line of a stage that needs the head of a PR, When the board shows no PR for it, Then the claim reads the open PR of the branch and takes its number (CPL-01); When the board shows a PR, the stage needs no head or the key is off, Then nothing is read (CPL-02); When no PR is open, Then the line stays as it is (CPL-03); When the read fails, Then the failure is told (CPL-04); When a slot walks the lines, Then the claim uses the found PR (CPL-05)', () => {
  it('[CPL-01] a review or merge line with no PR gets the number of the open PR and one event (valid)', async () => {
    for (const state of ['red-review', 'code-review', 'merge']) {
      const r = rigOf();
      expect(await found(r, lineOf(state))).toMatchObject({
        kind: 'line',
        found: true,
        line: { number: 7, pull: 9 },
      });
      expect(r.log.events.filter((each) => each.event === 'line-pull-found')).toMatchObject([
        { detail: { issue: 7, state, pull: 9 } },
      ]);
    }
  });

  it('[CPL-02] a line with a PR, a line of another stage and a line with the key off read nothing (valid)', async () => {
    const r = rigOf();
    const same = { kind: 'line', found: false };
    expect(await found(r, lineOf('red-review', 3))).toMatchObject({ ...same, line: { pull: 3 } });
    expect(await found(r, lineOf('red'))).toMatchObject(same);
    expect(await found(r, lineOf('plan-review'))).toMatchObject(same);
    expect(await found(r, lineOf('red-review'), false)).toMatchObject(same);
    expect(asked(r)).toBe(0);
  });

  it('[CPL-03] with no open PR the line has no PR and no event is written (invalid)', async () => {
    const r = rigOf([]);
    const read = await found(r, lineOf('red-review'));
    expect(read).toStrictEqual({ kind: 'line', found: false, line: lineOf('red-review') });
    expect(r.log.events).toStrictEqual([]);
  });

  it('[CPL-04] a tracker that fails gives the failure and no line (exceptional)', async () => {
    const r = rigOf();
    r.tracker.failNext('openPullOf', 'permission-denied');
    expect(await found(r, lineOf('red-review'))).toMatchObject({ kind: 'failed', read: 'pull' });
  });

  it('[CPL-05] a claim walk reads the snapshot of the found PR, and with the key off it reads no PR (valid, invalid)', async () => {
    for (const findPull of [true, false]) {
      const r = rigOf();
      await run(claimForFreeSlots({ ...r.ports, findPull }, { now: r.clock.now(), exclude: [] }));
      const read = r.tracker.calls.some((call) => call.method === 'pull' && call.args[0] === 9);
      expect(read).toBe(findPull);
    }
  });
});
