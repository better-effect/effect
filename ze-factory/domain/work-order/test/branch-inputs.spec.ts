import { err, fakeClock, ok, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { describe, expect, it } from '@rstest/core';
import { GitError } from '@better-effect/zf-model';
import type { GitPort, TrackerPort } from '@better-effect/zf-ports';
import { fakeGit, fakeTracker, SAMPLE_REPOSITORY, SAMPLE_TIME } from '@better-effect/zf-testkit';
import {
  itemOf,
  MARKER_TEXTS,
  markersFor,
  pullOf,
  valueOf,
} from '@better-effect/zf-process-rules/testkit';
import { settled } from '@better-effect/zf-state/testkit';
import { collectInputs } from '../src/inputs-collect.ts';
import {
  BRANCH_FILE,
  BRANCH_LIMIT,
  PULL_FILE,
  branchText,
  pullText,
  readBranch,
} from '../src/branch-inputs.ts';
import type { BranchFacts } from '../src/branch-inputs.ts';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
function recordOf(text: string): Record<string, unknown> {
  const parsed = parseJson(text);
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
}

const RANGE = '/main origin/main..origin/issue-12';
const BACK = '/main origin/issue-12..origin/main';

function tracker(): TrackerPort {
  return {
    ...fakeTracker(
      { repository: SAMPLE_REPOSITORY, login: 'octo', newestQuestion: 7 },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    ),
    failedLog: () => settled(ok('')),
  };
}

function gitWith(overrides: Partial<GitPort> = {}): GitPort {
  return {
    ...fakeGit({
      remote: { 'issue-12': HEAD },
      heads: { 'origin/main': BASE },
      ranges: { [RANGE]: 2, [BACK]: 5 },
      logs: { '/main': ['c2 second change', 'c1 first change'] },
    }),
    diff: (_cwd, _range, namesOnly) => settled(ok(namesOnly ? 'a.ts\nb.ts\n' : 'PATCH')),
    ...overrides,
  };
}

const FACTS: BranchFacts = {
  branch: 'issue-12',
  head: HEAD,
  base: BASE,
  ahead: 2,
  behind: 5,
  commits: ['c2 second change', 'c1 first change'],
  files: ['a.ts', 'b.ts'],
};

async function collect(state: 'plan' | 'decide' | 'green', git: GitPort, snapshot = itemOf()) {
  return await run(
    collectInputs(tracker(), git, {
      state,
      snapshot,
      queue: undefined,
      markers: markersFor(snapshot),
      rows: [],
      markerTexts: MARKER_TEXTS,
      mainClone: '/main',
      branch: 'issue-12',
      questionQueue: 730,
    }),
  );
}

describe('branch inputs: unit tests generated from this BDD description: Given the snapshot of an item and the remote branch of its issue, When the input files are made, Then pull.json tells the PR of the branch or that none was found and when the search was made (BRI-01, BRI-02, BRI-03), and branch.md tells the pushed head, how far the branch is ahead of and behind main, its commits and its changed files, or that nothing is pushed, or why it could not be read (BRI-04 to BRI-08), a decide run gets neither file, and a failed git read never stops the order (BRI-09, BRI-10, BRI-11)', () => {
  it('[BRI-01] an item with a PR gets pull.json with found true and the number, state, draft flag, branch and head (valid)', () => {
    const text = pullText(itemOf({ pull: pullOf() }), 'issue-12');
    expect(recordOf(text)).toStrictEqual({
      found: true,
      number: 41,
      url: 'https://example.test/pull/41',
      state: 'open',
      draft: false,
      branch: 'issue-12',
      headSha: 'c'.repeat(40),
      headRepository: 'octo/repo',
    });
  });

  it('[BRI-02] an item with no PR gets found false, the branch that was searched and the time of the read (valid)', () => {
    const snapshot = itemOf();
    const parsed = recordOf(pullText(snapshot, 'issue-12'));
    expect(parsed['found']).toBe(false);
    expect(parsed['branch']).toBe('issue-12');
    expect(parsed['note']).toBe(`none, searched at ${new Date(snapshot.readAt).toISOString()}`);
    expect(parsed['searchedAt']).toBe(new Date(snapshot.readAt).toISOString());
  });

  it('[BRI-03] an item whose PR ended says so in endedPull, and found stays false (exceptional)', () => {
    const snapshot = itemOf({
      endedPull: {
        number: 40,
        state: 'closed',
        closedAt: '2026-12-18T08:00:50.000Z',
        headRepository: SAMPLE_REPOSITORY,
        crossRepository: false,
      },
    });
    const parsed = recordOf(pullText(snapshot, 'issue-12'));
    expect(parsed['found']).toBe(false);
    expect(parsed['endedPull']).toMatchObject({ number: 40, state: 'closed' });
  });

  it('[BRI-04] branch.md names the pushed head, the base, ahead and behind, the commits and the changed files (valid)', () => {
    const text = branchText(FACTS);
    expect(text).toContain('# Branch issue-12');
    expect(text).toContain(`Pushed head: ${HEAD}`);
    expect(text).toContain(`origin/main: ${BASE}`);
    expect(text).toContain('Ahead of origin/main: 2 commits. Behind: 5 commits.');
    expect(text).toContain('- c2 second change\n- c1 first change');
    expect(text).toContain('- a.ts\n- b.ts');
  });

  it('[BRI-05] a branch with no remote head says that nothing is pushed and lists no commit (invalid)', () => {
    const text = branchText({
      ...FACTS,
      head: undefined,
      ahead: 0,
      behind: 0,
      commits: [],
      files: [],
    });
    expect(text).toContain('No remote branch `issue-12`: nothing is pushed.');
    expect(text).toContain(`origin/main: ${BASE}`);
    expect(text).not.toContain('Ahead of');
  });

  it('[BRI-06] one commit is written in the singular (exceptional)', () => {
    const text = branchText({ ...FACTS, ahead: 1, behind: 0, commits: ['c1 first'] });
    expect(text).toContain('Ahead of origin/main: 1 commit. Behind: 0 commits.');
  });

  it('[BRI-07] more commits than the limit are cut with a line that counts the rest (exceptional)', () => {
    const commits = Array.from({ length: BRANCH_LIMIT + 3 }, (_, at) => `c${String(at)} change`);
    const text = branchText({ ...FACTS, ahead: commits.length, commits });
    expect(text).toContain(`- c${String(BRANCH_LIMIT - 1)} change`);
    expect(text).not.toContain(`- c${String(BRANCH_LIMIT)} change`);
    expect(text).toContain('and 3 more commits: read them with `git log` in a scratch worktree');
  });

  it('[BRI-08] a read that failed puts its reason into branch.md (invalid)', () => {
    const text = branchText({ ...FACTS, error: 'fatal: bad object' });
    expect(text).toContain('not readable: fatal: bad object');
    expect(text).toContain(`origin/main: ${BASE}`);
  });

  it('[BRI-09] a plan run through the real collect path gets pull.json and branch.md with the counts of the git port (valid)', async () => {
    const list = valueOf(await collect('plan', gitWith()));
    const names = list.map((item) => item.name);
    expect(names).toContain(PULL_FILE);
    expect(names).toContain(BRANCH_FILE);
    const branch = list.find((item) => item.name === BRANCH_FILE)?.text ?? '';
    expect(branch).toContain('Ahead of origin/main: 2 commits. Behind: 5 commits.');
    expect(branch).toContain('- c2 second change');
    expect(branch).toContain('- a.ts');
  });

  it('[BRI-10] a decide run gets neither file, and a plan run with no remote branch gets the none text (invalid)', async () => {
    const decide = valueOf(await collect('decide', gitWith()));
    expect(decide.map((item) => item.name)).not.toContain(PULL_FILE);
    expect(decide.map((item) => item.name)).not.toContain(BRANCH_FILE);
    const bare = valueOf(await collect('plan', fakeGit()));
    expect(bare.find((item) => item.name === BRANCH_FILE)?.text).toContain('nothing is pushed');
  });

  it('[BRI-15] a code run with no remote branch still gets the sha of origin/main, and a sha that cannot be read is written as unknown (valid, exceptional)', async () => {
    const seen = valueOf(await collect('green', fakeGit({ remote: { 'origin/main': BASE } })));
    const text = seen.find((item) => item.name === BRANCH_FILE)?.text ?? '';
    expect(text).toContain('nothing is pushed');
    expect(text).toContain(`origin/main: ${BASE}`);
    const lost = fakeGit();
    lost.failNext('revParse', 'fatal: bad ref');
    const unknown = valueOf(await collect('green', lost));
    expect(unknown.find((item) => item.name === BRANCH_FILE)?.text).toContain(
      'origin/main: unknown',
    );
  });

  it('[BRI-11] a git port that fails on the commit count still gives an order, with the reason in branch.md (exceptional)', async () => {
    const git = gitWith({
      countCommits: () =>
        settled(
          err(
            new GitError({
              message: 'fatal: bad revision',
              args: [],
              stderr: 'fatal: bad revision',
            }),
          ),
        ),
    });
    const list = valueOf(await collect('green', git));
    const branch = list.find((item) => item.name === BRANCH_FILE)?.text ?? '';
    expect(branch).toContain('not readable:');
    expect(list.map((item) => item.name)).toContain(PULL_FILE);
    const read = await run(readBranch(git, { mainClone: '/main', branch: 'issue-12' }, []));
    expect(valueOf(read).error).toContain('fatal: bad revision');
  });

  it('[BRI-12] a plan run reads the remote head once and the diff and the branch facts share it (valid)', async () => {
    const git = fakeGit({
      remote: { 'issue-12': HEAD },
      heads: { 'origin/main': BASE },
      ranges: { [RANGE]: 2, [BACK]: 5 },
      logs: { '/main': ['c2 second change', 'c1 first change'] },
    });
    const list = valueOf(await collect('green', { ...git, diff: gitWith().diff }));
    expect(git.calls.filter((call) => call.method === 'remoteHead')).toHaveLength(1);
    expect(list.find((item) => item.name === BRANCH_FILE)?.text).toContain('Ahead of origin/main');
  });

  it('[BRI-13] a remote head that is given is used with no git call, and a failed one is the error of the branch (valid, invalid)', async () => {
    const git = fakeGit({ heads: { 'origin/main': BASE }, ranges: { [RANGE]: 2, [BACK]: 5 } });
    const given = await run(
      readBranch(
        git,
        { mainClone: '/main', branch: 'issue-12', remote: { ok: true, value: HEAD } },
        [],
      ),
    );
    expect(valueOf(given).head).toBe(HEAD);
    expect(git.calls.filter((call) => call.method === 'remoteHead')).toHaveLength(0);
    const failed = await run(
      readBranch(
        git,
        { mainClone: '/main', branch: 'issue-12', remote: { ok: false, detail: 'network down' } },
        [],
      ),
    );
    expect(valueOf(failed).error).toBe('network down');
    expect(git.calls.filter((call) => call.method === 'remoteHead')).toHaveLength(0);
  });

  it('[BRI-14] a remote branch that does not exist, given as undefined, gives the none facts with the local read of origin/main as the only git call (exceptional)', async () => {
    const git = fakeGit();
    const none = await run(
      readBranch(
        git,
        { mainClone: '/main', branch: 'issue-12', remote: { ok: true, value: undefined } },
        [],
      ),
    );
    expect(valueOf(none).head).toBeUndefined();
    expect(git.calls.map((call) => [call.method, call.args[0]])).toStrictEqual([
      ['revParse', 'origin/main'],
    ]);
  });
});
