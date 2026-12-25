import { describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import { DEFAULT_GATE_EXECUTOR, serialLock } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import { fakeExec, sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import type { FakeExec, FakeGit, FakeLog, GitSeed } from '@better-effect/zf-testkit';
import { earlyTreePathOf } from '@better-effect/zf-worktrees';
import type { EarlyTrees } from '../src/finish-types.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { ciOnlyGatesOf, earlyTreesOf } from '../src/wiring-early-gates.ts';
import { gatingOf } from '../src/wiring-gating.ts';
import { testDeps, testHeavy } from './support/context.ts';

const SHA = 'd'.repeat(40);
const FROM = '/work/green-7';
const SLOT = 'mbp-worker-1';
const ASK = {
  slot: SLOT,
  runId: 'octo/mbp/green-7@1',
  issue: 7,
  sha: SHA,
  from: FROM,
  runDir: '/runs/one/early',
};

interface Rig {
  readonly c: WiringContext;
  readonly git: FakeGit;
  readonly exec: FakeExec;
  readonly log: FakeLog;
  readonly path: string;
  readonly trees: EarlyTrees | undefined;
}

function rigOf(patch: Partial<DirectorConfig>, git: GitSeed = {}): Rig {
  const base = testDeps({
    state: sampleState(),
    git: { ignored: { [FROM]: ['node_modules/'] }, ...git },
  });
  const exec = fakeExec([{ match: ['/bin/sh'] }, { match: ['/bin/rm'] }, { match: ['pnpm'] }]);
  const config = { ...base.plan.config, ...patch };
  const files = base.deps.files;
  const c: WiringContext = {
    plan: { ...base.plan, config },
    deps: {
      ...base.deps,
      exec,
      files: {
        ...files,
        runs: { ...files.runs, read: () => async () => Promise.resolve(ok('m')) },
      },
    },
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  const { worktreesFolder } = config;
  const path = earlyTreePathOf({ mainClone: c.plan.mainClone, worktreesFolder, slot: SLOT }, SHA);
  return { c, git: base.git, exec, log: base.log, path, trees: earlyTreesOf(c) };
}

const ON = { earlyGates: { enabled: true } } as const;

describe('wiring of the early gates: unit tests generated from this BDD description: Given a wiring context, When the gate runtime is built, Then the early trees exist only with the key on (WEG-01), the gates that run only in CI are left out and an executor of this machine or of overflow leaves out no other gate (WEG-02), a tree is made at the snapshot and removed by its slot and commit (WEG-03), and a tree that stays is told and a git that refuses gives no tree (WEG-04)', () => {
  it('[WEG-01] with no key and with the key off there is no early tree, with the key on there is one (valid, invalid)', () => {
    expect(rigOf({}).trees).toBeUndefined();
    expect(gatingOf(rigOf({ earlyGates: { enabled: false } }).c)).not.toHaveProperty('earlyTrees');
    expect(gatingOf(rigOf(ON).c)).toHaveProperty('earlyTrees');
  });

  it('[WEG-02] the gates of CI are left out when they run only there (valid, invalid)', () => {
    const ciGates = ['vocabulary', 'lint-types'];
    const ci = { ...DEFAULT_GATE_EXECUTOR, kind: 'ci', ciGates } as const;
    expect(ciOnlyGatesOf(ci)).toStrictEqual(ciGates);
    expect(ciOnlyGatesOf({ ...ci, kind: 'local' })).toStrictEqual([]);
    expect(ciOnlyGatesOf(undefined)).toStrictEqual([]);
    const overflow = { ...ci, kind: 'overflow' } as const;
    expect(ciOnlyGatesOf(overflow)).toStrictEqual([]);
    expect(ciOnlyGatesOf({ ...overflow, alwaysCi: ['lint-types'] })).toStrictEqual(['lint-types']);
    expect(rigOf({ ...ON, gateExecutor: ci }).trees?.skip).toStrictEqual(ciGates);
  });

  it('[WEG-03] the tree is made at the snapshot with the modules of the session worktree, and removed again (valid)', async () => {
    const { trees, git, exec, log, path } = rigOf(ON);
    if (trees === undefined) return panic(new Error('no early trees'));
    expect(await run(trees.make(ASK))).toMatchObject({ kind: 'ok', value: path });
    const added = git.calls.find((call) => call.method === 'addWorktree');
    expect(added?.args).toStrictEqual([{ kind: 'detached', path, commitish: SHA }]);
    expect(exec.calls.map((call) => call.command)).toStrictEqual(['/bin/sh', 'pnpm']);
    expect(exec.calls.every((call) => call.cwd === path)).toBe(true);
    await run(trees.drop({ slot: SLOT, sha: SHA }));
    const removed = git.calls.find((call) => call.method === 'removeWorktree');
    expect(removed?.args).toStrictEqual([path, true]);
    expect(log.events.map((event) => event.event)).not.toContain('early-tree-kept');
  });

  it('[WEG-04] a tree that git does not remove is told with its path, and an add that git refuses gives no tree (exceptional)', async () => {
    const { trees, git, log, path } = rigOf(ON);
    if (trees === undefined) return panic(new Error('no early trees'));
    git.failNext('removeWorktree', 'busy');
    await run(trees.drop({ slot: SLOT, sha: SHA }));
    expect(log.events).toMatchObject([{ slot: SLOT, event: 'early-tree-kept', detail: { path } }]);
    git.failNext('addWorktree', 'taken');
    expect(await run(trees.make(ASK))).toMatchObject({ kind: 'ok', value: undefined });
  });
});
