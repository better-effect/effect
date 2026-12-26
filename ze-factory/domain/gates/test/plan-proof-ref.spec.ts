import { panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { PROOF_BRANCH_WORDS } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import {
  PROOF_MESSAGE_LIMIT,
  dropClosedProofs,
  newestProof,
  planBaseOf,
  proofBranchOf,
  proofMessageOf,
  publishProof,
  readProof,
} from '../src/plan-proof-ref.ts';

const CLONE = '/main';
const RUN = 'octo/mbp/w-1@20261201T100000Z';
const BRANCH = 'zf-plan/issue-7/octo-mbp-w-1@20261201T100000Z';
const BASE = 'b'.repeat(40);
const SHA = 'c'.repeat(40);
const PATCH = 'diff --git a/src/a.ts b/src/a.ts\n+one\n';
const MADE = { kind: 'made', sha: SHA, ours: BASE, theirs: undefined } as const;

async function valueOf<A, E>(work: Op<A, E>): Promise<A> {
  const out = await run(work);
  return out.kind === 'ok' ? out.value : panic(out.kind);
}

function published(seed: GitSeed = {}): GitSeed {
  return {
    remote: { [BRANCH]: SHA, [`origin/${BRANCH}`]: SHA },
    commitFacts: { [SHA]: { sha: SHA, tree: BASE, parents: [BASE], message: '# The proof' } },
    diff: PATCH,
    ...seed,
  };
}

async function publish(git: FakeGit, plan = `# plan\nBase: ${BASE}\n`) {
  const proof = { patch: PATCH, text: 'ran on /Users/ann/work' };
  return valueOf(publishProof({ git, mainClone: CLONE, issue: 7, runId: RUN, plan, proof }));
}

describe('the published proof of a plan: unit tests generated from this BDD description: Given the best proof patch of a plan run, When the runner publishes it, Then the branch name is one that the ref rules take (PPR-01), the commit stands on the base of the plan and its message holds no home path and no more than the limit (PPR-02, PPR-03), a patch that does not apply on the base is tried on main, and one that fits neither is not published (PPR-04), a patch that changes a workflow is never pushed (PPR-05), a branch that moved is made again once and any other push error is told (PPR-06), a reader gets the patch and the text back, and nothing for an absent ref, a merge commit or an empty diff (PPR-07, PPR-08), the newest proof of an issue wins by its time (PPR-09), and the proofs of closed issues are deleted (PPR-10)', () => {
  it('[PPR-01] the branch of a run id fits the ref rules, also for an id with a strange first sign (valid, exceptional)', () => {
    const form = new RegExp(`^(?:${PROOF_BRANCH_WORDS})$`, 'u');
    expect(proofBranchOf(7, RUN)).toBe(BRANCH);
    expect(proofBranchOf(7, RUN)).toMatch(form);
    expect(proofBranchOf(7, '.a b')).toMatch(form);
    expect(proofBranchOf(7, '')).toMatch(form);
  });

  it('[PPR-02] the patch is committed on the base of the plan and pushed (valid)', async () => {
    const git = fakeGit({ treeCommit: MADE, diff: 'src/a.ts\n' });
    expect(await publish(git)).toStrictEqual({ kind: 'published', branch: BRANCH, sha: SHA });
    expect(git.shaPushes).toStrictEqual([{ sha: SHA, branch: BRANCH }]);
    expect(git.calls.find((call) => call.method === 'treeCommit')?.args).toStrictEqual([
      { ours: BASE, patch: PATCH, message: 'ran on ~/work' },
    ]);
    expect(planBaseOf('**Base:** `7566a135`')).toBe('7566a135');
    expect(planBaseOf('Base: soon')).toBeUndefined();
  });

  it('[PPR-03] the message is cut at the limit and holds no NUL sign (exceptional)', () => {
    const long = proofMessageOf(`a\0b /home/ann/x ${'y'.repeat(PROOF_MESSAGE_LIMIT)}`);
    expect(long).toContain('ab ~/x');
    expect(long).toContain('is cut');
    expect(long.length).toBeLessThan(PROOF_MESSAGE_LIMIT + 100);
  });

  it('[PPR-04] a patch that fits neither the base nor main is not published, and a plan with no base tries main alone (invalid)', async () => {
    const git = fakeGit({ treeCommit: { kind: 'refused', why: 'patch failed' } });
    const both = await publish(git);
    expect(both).toStrictEqual({
      kind: 'not-published',
      why: 'the patch cannot be committed: patch failed',
    });
    expect(git.calls.filter((call) => call.method === 'treeCommit')).toHaveLength(2);
    const bare = fakeGit({ treeCommit: { kind: 'refused', why: 'patch failed' } });
    await publish(bare, '# plan');
    expect(bare.calls.filter((call) => call.method === 'treeCommit')).toHaveLength(1);
    expect(git.shaPushes).toStrictEqual([]);
  });

  it('[PPR-05] a patch that changes a file under .github, and a diff that cannot be read, start no push (invalid, exceptional)', async () => {
    const git = fakeGit({ treeCommit: MADE, diff: 'src/a.ts\n.github/workflows/ci.yml\n' });
    expect(await publish(git)).toStrictEqual({
      kind: 'not-published',
      why: 'the patch changes a file under .github/',
    });
    const broken = fakeGit({ treeCommit: MADE });
    broken.failNext('diff', 'fatal: x', 'diff-failed');
    expect(await publish(broken)).toMatchObject({ kind: 'not-published' });
    expect([...git.shaPushes, ...broken.shaPushes]).toStrictEqual([]);
  });

  it('[PPR-06] a branch that moved is deleted and pushed again, and another push error is told and never thrown (exceptional)', async () => {
    const moved = fakeGit({ treeCommit: MADE, remote: { [BRANCH]: BASE } });
    moved.failNext('pushSha', '', 'remote-moved');
    expect(await publish(moved)).toMatchObject({ kind: 'published' });
    expect(moved.calls.some((call) => call.method === 'deleteRemoteRef')).toBe(true);
    const refused = fakeGit({ treeCommit: MADE });
    refused.failNext('pushSha', '', 'push-auth');
    expect(await publish(refused)).toStrictEqual({
      kind: 'not-published',
      why: 'the push: push-auth',
    });
  });

  it('[PPR-07] a reader gets the patch and the text of the commit (valid)', async () => {
    const git = fakeGit(published());
    const found = await valueOf(readProof({ git, mainClone: CLONE }, BRANCH));
    expect(found).toStrictEqual({ patch: PATCH, text: '# The proof' });
    expect(git.calls.find((call) => call.method === 'diff')?.args).toStrictEqual([
      CLONE,
      `${BASE}..${SHA}`,
      false,
    ]);
  });

  it('[PPR-08] an absent ref, a failed fetch, a merge commit and an empty diff give nothing (invalid, exceptional)', async () => {
    const read = async (git: FakeGit) => valueOf(readProof({ git, mainClone: CLONE }, BRANCH));
    expect(await read(fakeGit())).toBeUndefined();
    const offline = fakeGit(published());
    offline.failNext('fetch', 'fatal: no ref');
    expect(await read(offline)).toBeUndefined();
    const facts = { sha: SHA, tree: BASE, parents: [BASE, SHA], message: '' };
    expect(await read(fakeGit(published({ commitFacts: { [SHA]: facts } })))).toBeUndefined();
    expect(await read(fakeGit(published({ diff: '\n' })))).toBeUndefined();
  });

  it('[PPR-09] the newest proof wins by its time and not by its name, and an issue with none gives nothing (valid, invalid)', async () => {
    const old = 'zf-plan/issue-7/z-old@20261101T100000Z';
    const git = fakeGit(
      published({ remote: { [BRANCH]: SHA, [old]: BASE, [`origin/${BRANCH}`]: SHA } }),
    );
    const site = { git, mainClone: CLONE };
    expect(await valueOf(newestProof(site, 7))).toMatchObject({ patch: PATCH });
    expect(git.calls.find((call) => call.method === 'fetch')?.args).toStrictEqual([BRANCH]);
    expect(await valueOf(newestProof(site, 70))).toBeUndefined();
    git.failNext('remoteRefs', 'fatal: x');
    expect(await valueOf(newestProof(site, 7))).toBeUndefined();
  });

  it('[PPR-10] the proofs of closed issues are deleted, the others stay, and a failed list deletes nothing (valid, exceptional)', async () => {
    const other = 'zf-plan/issue-8/a@20261101T100000Z';
    const git = fakeGit({ remote: { [BRANCH]: SHA, [other]: SHA, main: SHA } });
    const closed =
      (issue: number): Op<boolean> =>
      async () =>
        Promise.resolve({ kind: 'ok', value: issue === 7 });
    expect(await valueOf(dropClosedProofs(git, closed))).toStrictEqual([`refs/heads/${BRANCH}`]);
    expect(await valueOf(git.remoteHead(other))).toBe(SHA);
    git.failNext('remoteRefs', 'fatal: x');
    expect(await valueOf(dropClosedProofs(git, closed))).toStrictEqual([]);
  });
});
