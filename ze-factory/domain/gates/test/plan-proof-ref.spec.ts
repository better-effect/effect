import { op, panic, run } from '@better-effect/kernel';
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
  privateWordsOf,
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
const REF = `refs/heads/${BRANCH}`;
const PLAN = `# plan\nBase: ${BASE}\n\n## How\n\n### src/a.ts\n`;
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

type Publish = Parameters<typeof publishProof>[0];

function yes(value = true): Op<boolean> {
  return op('yes')(async () => Promise.resolve(value));
}

async function publish(git: FakeGit, patch: Partial<Publish> = {}) {
  const input: Publish = {
    git,
    mainClone: CLONE,
    issue: 7,
    runId: RUN,
    plan: PLAN,
    proof: { patch: PATCH, text: 'ran on /Users/ann/work', report: 'whole' },
    hidden: privateWordsOf(RUN, ['/Users/ann/work']),
    isTest: (file) => file.endsWith('.spec.ts'),
    made: [],
    remember: () => yes(),
    holdsClaim: () => yes(),
    ...patch,
  };
  return valueOf(publishProof(input));
}

async function whyOf(git: FakeGit, patch: Partial<Publish> = {}): Promise<string> {
  const done = await publish(git, patch);
  return done.kind === 'published' ? 'published' : done.why;
}

function made(seed: GitSeed = {}): FakeGit {
  return fakeGit({ treeCommit: MADE, diff: PATCH, ...seed });
}

function writesOf(git: FakeGit): readonly string[] {
  const names = ['createRemoteRef', 'deleteRemoteRef', 'pushSha'];
  return git.calls.map((call) => call.method).filter((name) => names.includes(name));
}

describe('the published proof of a plan: unit tests generated from this BDD description: Given the best proof patch of a plan run, When the runner publishes it, Then the branch name is one that the ref rules take (PPR-01), the commit stands on the base of the plan and its message holds no home path and no more than the limit (PPR-02, PPR-03), a patch that does not apply on the base is tried on main, and one that fits neither is not published (PPR-04), a patch that changes a workflow is never pushed (PPR-05), a branch of this run is made again, a branch that this run did not make stays, and any push error is told (PPR-06), a reader gets the patch and the text back, and nothing for an absent ref, a merge commit or an empty diff (PPR-07, PPR-08), the newest proof of an issue wins by its time (PPR-09), the proofs of closed issues are deleted (PPR-10), a secret in the patch or the report, a base that is not on main and a commit that changes more than the patch names are never pushed (PPR-11, PPR-12), a run that does not hold its claim or cannot keep its sha pushes nothing (PPR-13), a file that the plan does not name is left out and named (PPR-14), and the message holds no home path, name, machine or mail address (PPR-15)', () => {
  it('[PPR-01] the branch of a run id fits the ref rules, also for an id with a strange first sign (valid, exceptional)', () => {
    const form = new RegExp(`^(?:${PROOF_BRANCH_WORDS})$`, 'u');
    expect(proofBranchOf(7, RUN)).toBe(BRANCH);
    expect(proofBranchOf(7, RUN)).toMatch(form);
    expect(proofBranchOf(7, '.a b')).toMatch(form);
    expect(proofBranchOf(7, '')).toMatch(form);
  });

  it('[PPR-02] the patch is committed on the base of the plan and its new branch is made with no force (valid)', async () => {
    const git = made();
    expect(await publish(git)).toStrictEqual({ kind: 'published', branch: BRANCH, sha: SHA });
    expect(writesOf(git)).toStrictEqual(['createRemoteRef']);
    expect(git.calls.find((call) => call.method === 'createRemoteRef')?.args).toStrictEqual([
      { ref: REF, sha: SHA },
    ]);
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
    const seed: GitSeed = { treeCommit: { kind: 'refused', why: 'patch failed' } };
    const git = made(seed);
    expect(await whyOf(git)).toBe('the patch cannot be committed: patch failed');
    expect(git.calls.filter((call) => call.method === 'treeCommit')).toHaveLength(2);
    const bare = made(seed);
    await publish(bare, { plan: PLAN.replace('Base:', 'From:') });
    expect(bare.calls.filter((call) => call.method === 'treeCommit')).toHaveLength(1);
    expect(writesOf(git)).toStrictEqual([]);
  });

  it('[PPR-05] a patch that changes a file under .github, and a diff that cannot be read, start no push (invalid, exceptional)', async () => {
    const flow = PATCH.replaceAll('src/a.ts', '.github/workflows/ci.yml');
    const git = made({ diff: flow });
    const plan = PLAN.replace('src/a.ts', '.github/workflows/ci.yml');
    const proof = { patch: flow, text: '', report: '' };
    expect(await whyOf(git, { plan, proof })).toBe('the patch changes a file under .github/');
    const broken = made();
    broken.failNext('diff', 'fatal: x', 'diff-failed');
    expect(await whyOf(broken)).toContain('the diff: ');
    expect([...writesOf(git), ...writesOf(broken)]).toStrictEqual([]);
  });

  it('[PPR-06] a branch that this run made is made again, any other branch stays, and a push error is told and never thrown (valid, invalid, exceptional)', async () => {
    const own = made({ remote: { [BRANCH]: BASE } });
    expect(await publish(own, { made: [BASE] })).toMatchObject({ kind: 'published' });
    expect(own.calls.find((call) => call.method === 'deleteRemoteRef')?.args).toStrictEqual([
      { ref: REF, sha: BASE },
    ]);
    const other = made({ remote: { [BRANCH]: BASE } });
    expect(await whyOf(other)).toBe('the push: the branch exists and this run did not make it');
    expect(writesOf(other)).toStrictEqual(['createRemoteRef']);
    expect(await valueOf(other.remoteHead(BRANCH))).toBe(BASE);
    const refused = made();
    refused.failNext('createRemoteRef', '', 'push-auth');
    expect(await whyOf(refused)).toBe('the push: push-auth');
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

  it('[PPR-11] a secret in the patch, in the text or in the whole report is never committed, and the reason holds no value (invalid)', async () => {
    const token = `ghp_${'a1'.repeat(18)}`;
    const proof = { patch: PATCH, text: 'ran', report: 'whole' };
    for (const patch of [
      { proof: { ...proof, report: `GH=${token}` } },
      { proof: { ...proof, text: token } },
      { proof: { ...proof, patch: `${PATCH}+${token}\n` } },
    ]) {
      const git = made();
      const why = await whyOf(git, patch);
      expect(why).toContain('holds a GitHub token');
      expect(why).not.toContain(token);
      expect(git.calls).toStrictEqual([]);
    }
  });

  it('[PPR-12] a base with a commit that main does not have, and a commit that changes another file, are never pushed (invalid, exceptional)', async () => {
    const ranges = { [`${CLONE} origin/main..${BASE}`]: 1 };
    const local = made({ ranges });
    await publish(local);
    const asks = local.calls.filter((call) => call.method === 'treeCommit');
    expect(asks.map((call) => call.args[0])).toMatchObject([{ ours: 'origin/main' }]);
    const more = made({ diff: PATCH.replaceAll('src/a.ts', 'src/b.ts') });
    expect(await whyOf(more)).toBe('the commit changes a file that the patch does not name');
    const lost = made();
    lost.failNext('countCommits', 'fatal: x');
    lost.failNext('countCommits', 'fatal: x');
    expect(await whyOf(lost, { plan: PLAN.replace('Base:', 'From:') })).toContain(
      'no commit of main',
    );
    expect([...writesOf(more), ...writesOf(lost)]).toStrictEqual([]);
  });

  it('[PPR-13] a run that does not hold its claim, or cannot keep its sha, writes no ref (invalid, exceptional)', async () => {
    const git = made();
    expect(await whyOf(git, { holdsClaim: () => yes(false) })).toContain('does not hold the claim');
    expect(await whyOf(git, { remember: () => yes(false) })).toContain('cannot keep the sha');
    expect(writesOf(git)).toStrictEqual([]);
  });

  it('[PPR-14] a file that the plan does not name is left out and named in the message, and a test file stays (valid)', async () => {
    const spec = PATCH.replaceAll('src/a.ts', 'test/a.spec.ts');
    const proof = {
      patch: `${PATCH}${PATCH.replaceAll('src/a.ts', 'notes.md')}${spec}`,
      text: 'ran',
      report: '',
    };
    const git = made();
    expect(await whyOf(git, { proof })).toBe('published');
    const ask = git.calls.find((call) => call.method === 'treeCommit')?.args[0];
    expect(ask).toMatchObject({ patch: `${PATCH}${spec}` });
    expect(JSON.stringify(ask)).toContain('left these files out');
    expect(JSON.stringify(ask)).toContain('notes.md');
  });

  it('[PPR-15] home paths, the login, the machine, the user and mail addresses are replaced, and a part of a longer word stays (valid, exceptional)', () => {
    const { homes, words } = privateWordsOf('octo/mbp-14/w-1@20261201T100000Z', [
      '/Users/ann.b/work',
      '/work/x',
    ]);
    expect(homes).toStrictEqual(['/Users/ann.b']);
    const text = String.raw`octo/mbp-14/w-1 MBP-14.local -Users-ann.b-work C:\Users\ann\x /private/var/folders/ab/cd12/T/x a.b@example.com @rstest/core@2.1.0 octopus`;
    expect(proofMessageOf(text, words)).toBe(
      String.raw`<name>/<name>/w-1 <name> -Users-<name>-work ~\x <tmp>/T/x <mail> @rstest/core@2.1.0 octopus`,
    );
    expect(privateWordsOf('', [])).toStrictEqual({ homes: [], words: [] });
  });
});
