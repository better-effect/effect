import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { FAKE_SHA, sampleResult } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import { trialTreeOf } from '../src/finish-gate-deps.ts';
import { gateInputOf } from '../src/finish-gate-input.ts';
import { heldOf } from '../src/finish-common.ts';
import type { Held } from '../src/finish-common.ts';
import type { FinishDeps } from '../src/finish-types.ts';
import { finishBench, WORKTREE } from '../src/testkit/finish-bench.ts';

interface Site {
  readonly d: FinishDeps;
  readonly held: Held;
  readonly git: ReturnType<typeof finishBench>['git'];
}

function site(on: boolean, git: GitSeed = {}): Site {
  const bench = finishBench({ state: 'red', git, rules: [{ match: ['/bin/rm'] }] });
  const commands = { ...bench.deps.commands, redGreenTrial: on };
  const d = { ...bench.deps, commands, gitLock: serialLock() };
  const held = heldOf(d, bench.input.slot) ?? panic('the bench holds no run');
  return { d, held, git: bench.git };
}

const OWNED: GitSeed = { instances: { [WORKTREE]: 'one' } };
const accept: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'dispute-accepted',
  bodyFile: 'a.md',
};

describe('the scratch tree of the RED trial and the accepted dispute: unit tests generated from this BDD description: Given a RED run at its gates, When the gate dependencies are made, Then the key redGreenTrial gives a maker of a scratch tree in a folder of its own (FTT-01), with the key off, no lock or no worktree there is none (FTT-02), a worktree with no owner mark makes no tree (FTT-03), and a result that posts the accepted dispute tells the gates so (FTT-04)', () => {
  it('[FTT-01] the maker adds a detached tree at the commit, outside the folder of the early gates, and drops it (valid)', async () => {
    const { d, held, git } = site(true, OWNED);
    const trial = trialTreeOf(d, held) ?? panic('no maker of a trial tree');
    await run(trial.make(FAKE_SHA));
    const added = git.calls.find((call) => call.method === 'addWorktree')?.args[0];
    expect(added).toMatchObject({ kind: 'detached', commitish: FAKE_SHA });
    expect(JSON.stringify(added)).toContain('-trial/');
    await run(trial.drop(FAKE_SHA));
    expect(git.calls.some((call) => call.method === 'removeWorktree')).toBe(true);
  });

  it('[FTT-02] with the key off, with no lock and with no worktree there is no maker (invalid)', () => {
    const off = site(false);
    expect(trialTreeOf(off.d, off.held)).toBeUndefined();
    const on = site(true);
    const { gitLock, ...unlocked } = on.d;
    expect(gitLock).toBeDefined();
    expect(trialTreeOf(unlocked, on.held)).toBeUndefined();
    const treeless = { ...on.held, run: { ...on.held.run, worktree: null } };
    expect(trialTreeOf(on.d, treeless)).toBeUndefined();
  });

  it('[FTT-03] a worktree with no owner mark, and a mark that git cannot read, make no tree (exceptional)', async () => {
    const { d, held, git } = site(true);
    const trial = trialTreeOf(d, held) ?? panic('no maker of a trial tree');
    expect(await run(trial.make(FAKE_SHA))).toMatchObject({ value: undefined });
    git.failNext('readWorktreeInstance', 'fatal: x');
    expect(await run(trial.make(FAKE_SHA))).toMatchObject({ value: undefined });
    expect(git.calls.some((call) => call.method === 'addWorktree')).toBe(false);
  });

  it('[FTT-04] a result with the accepted dispute marks the gate input, and another result does not (valid, invalid)', () => {
    const { d, held } = site(false);
    const inputOf = (effects: readonly ResultEffect[]) =>
      gateInputOf(d, sampleResult({ effects }), held, 'red', undefined, null);
    expect(inputOf([accept]).disputeAccepted).toBe(true);
    expect(inputOf([]).disputeAccepted).toBeUndefined();
  });
});
