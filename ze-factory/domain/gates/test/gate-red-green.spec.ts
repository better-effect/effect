import { op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { sourcePartOf } from '../src/gate-red-green.ts';
import type { TrialTree } from '../src/index.ts';
import { again, gate, setup, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  GRAPH,
  GRAPH_FILE,
  RSTEST_BIN,
  rerunRule,
  reportOf,
  timeout,
} from './support/gate-logs.ts';

const TREE = '/work/trial';
const SPEC = 'tools/test/a.spec.ts';
const INSIDE = 'test/a.spec.ts';
const SOURCE_PART = 'diff --git a/tools/src/a.ts b/tools/src/a.ts\n+real code\n';
const TEST_PART = `diff --git a/${SPEC} b/${SPEC}\n+a case\n`;
const PROOF = 'zf-plan/issue-3570/w@20261201T100000Z';
const RED = rerunRule([INSIDE], 'fail').output;
const PASSED = rerunRule([INSIDE], 'pass').output;

interface Trees {
  readonly tree: TrialTree;
  readonly dropped: string[];
}

function trees(path: string | undefined = TREE): Trees {
  const dropped: string[] = [];
  return {
    dropped,
    tree: {
      make: () => op('make')(async () => Promise.resolve(path)),
      drop: (sha) =>
        op('drop')(async () => {
          dropped.push(sha);
          return Promise.resolve();
        }),
    },
  };
}

function proofGit(patch: string): GitSeed {
  return {
    remote: { [PROOF]: FAKE_SHA, [`origin/${PROOF}`]: FAKE_SHA, 'origin/main': FAKE_SHA },
    diff: patch,
  };
}

function redRun(outputs: readonly { code: number; stdout: string }[], patch: Setup = {}): Setup {
  const { commands } = setup().input;
  return {
    rules: [{ match: ['node', RSTEST_BIN], outputs }],
    files: { [GRAPH_FILE]: GRAPH, [GRAPH_FILE.replace('/work/wt', TREE)]: GRAPH },
    trialTree: trees().tree,
    git: proofGit(''),
    tweak: (git) => ({
      ...git,
      diff: (_cwd, _range, names) =>
        op('diff')(async () => Promise.resolve(names ? `${SPEC}\n` : `${SOURCE_PART}${TEST_PART}`)),
    }),
    ...patch,
    input: {
      state: 'red',
      expectedRedFailures: true,
      localGates: ['clean-tree', 'has-commits', 'red-proof'],
      commands: { ...commands, redGreenTrial: true },
      ...patch.input,
    },
  };
}

function notesOf(result: Awaited<ReturnType<typeof gate>>['result']): string {
  return result.kind === 'pass' ? result.notes.join('\n') : result.kind;
}

describe('the trial of the RED cases with the planned code: unit tests generated from this BDD description: Given a RED hand-in that passes its gates and a published proof of the plan, When the key redGreenTrial is on, Then the runner puts the source part of the proof on the RED head in a scratch tree and runs the changed specs there: cases that pass there are right (RGT-31), a case that still fails is asked about once with its message and with no line of the patch (RGT-32), only the part of the patch outside the frozen paths is used (RGT-33), and with the key off, no proof, a proof that does not apply, no tree or a timeout the hand-in goes on with a note, and the tree is always dropped (RGT-34 to RGT-36), and a proof that the patch rules refuse is never applied (RGT-37)', () => {
  it('[RGT-31] cases that fail on the stubs and pass with the planned code pass, and the tree is dropped (valid)', async () => {
    const own = trees();
    const made = await gate(redRun([RED, PASSED], { trialTree: own.tree }));
    expect(made.result).toMatchObject({ kind: 'pass', notes: [] });
    const cwds = made.s.exec.calls.filter((call) => call.args[0] === RSTEST_BIN).map((c) => c.cwd);
    expect(cwds).toStrictEqual(['/work/wt/tools', `${TREE}/tools`]);
    expect(own.dropped).toHaveLength(1);
    const ask = made.s.git.calls.find((call) => call.method === 'treeCommit')?.args[0];
    expect(ask).toMatchObject({ ours: FAKE_SHA, patch: SOURCE_PART });
  });

  it('[RGT-32] a case that fails with the planned code too is a follow-up with its message and no line of the patch, and the next time it is a note (invalid)', async () => {
    const { result, s } = await gate(redRun([RED]));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-green' });
    expect(whyOf(result)).toContain(`of ${SPEC} fails also with the code of the plan proof`);
    expect(whyOf(result)).toContain('expected 1 to be 2');
    expect(JSON.stringify(result)).not.toContain('real code');
    expect(notesOf(await again(s))).toContain('red-green: The RED case');
  });

  it('[RGT-33] the source part leaves each frozen file out, and a text that is no patch is empty (valid, exceptional)', () => {
    const frozen = (file: string): boolean => file.endsWith('.spec.ts');
    expect(sourcePartOf(`${TEST_PART}${SOURCE_PART}`, frozen)).toBe(SOURCE_PART);
    expect(sourcePartOf(TEST_PART, frozen)).toBe('');
    expect(sourcePartOf('no patch', frozen)).toBe('');
  });

  it('[RGT-34] with the key off and for a RED with no expected failure no tree is made (valid)', async () => {
    const own = trees();
    const { commands } = setup().input;
    const off = await gate(redRun([RED], { trialTree: own.tree, input: { commands } }));
    expect(off.result).toMatchObject({ kind: 'pass', notes: [] });
    expect(own.dropped).toStrictEqual([]);
  });

  it('[RGT-35] no published proof, a proof that does not apply, no maker and no tree are each a note and a pass (invalid)', async () => {
    const none = await gate(redRun([RED], { git: {} }));
    expect(notesOf(none.result)).toContain('no plan proof is published');
    const refused = { ...proofGit(''), treeCommit: { kind: 'refused', why: 'x' } } as const;
    const unfit = await gate(redRun([RED], { git: refused }));
    expect(notesOf(unfit.result)).toContain('does not apply on the RED head');
    const { trialTree, ...bare } = redRun([RED]);
    expect(trialTree).toBeDefined();
    expect(notesOf((await gate(bare)).result)).toContain('makes no scratch tree');
    const failing: TrialTree = {
      ...trees().tree,
      make: () => op('no')(async () => Promise.resolve(undefined)),
    };
    const treeless = await gate(redRun([RED], { trialTree: failing }));
    expect(notesOf(treeless.result)).toContain('could not be made');
  });

  it('[RGT-37] a published proof that names a file of credentials is a note, and no tree is made and no spec runs with it (invalid)', async () => {
    const own = trees();
    const bad = `${SOURCE_PART}diff --git a/.npmrc b/.npmrc\n+x\n`;
    const { tweak, ...run } = redRun([RED], { trialTree: own.tree, git: proofGit(bad) });
    expect(tweak).toBeDefined();
    const { result } = await gate({
      ...run,
      tweak: (git) => ({
        ...git,
        diff: (_cwd, _range, names) =>
          op('diff')(async () => Promise.resolve(names ? `${SPEC}\n` : bad)),
      }),
    });
    expect(notesOf(result)).toContain('the plan proof is refused: the patch names a file of');
    expect(own.dropped).toStrictEqual([]);
  });

  it('[RGT-36] a trial that times out and one whose tool does not start are a note and no finding (exceptional)', async () => {
    const slow = { code: 1, stdout: reportOf([timeout(INSIDE)]) };
    expect(notesOf((await gate(redRun([RED, slow]))).result)).toContain('a spec timed out');
    const broken = { code: 1, stdout: 'Segmentation fault' };
    expect(notesOf((await gate(redRun([RED, broken]))).result)).toContain('the specs did not run');
  });
});
