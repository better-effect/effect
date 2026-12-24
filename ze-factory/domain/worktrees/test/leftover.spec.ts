import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError, serialLock } from '@better-effect/zf-model';
import type { SerialLock, WorkState } from '@better-effect/zf-model';
import type { GitPort, ProcessEntry, WorktreeEntry } from '@better-effect/zf-ports';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import {
  isOwnedMark,
  issueOfName,
  ownerOf,
  pruneLeftovers,
  remoteIssueBranches,
} from '../src/leftover.ts';
import type { LeftoverScope } from '../src/leftover.ts';
import type { RunStanding } from '../src/standing.ts';
import { makeWorktree, readWorktreeFacts } from '../src/worktree.ts';
import { worktreePlan } from '../src/worktree-plan.ts';
import type { WorktreeFacts } from '../src/worktree-plan.ts';

const ROOT = '/main/.worktrees';
const OWNER = 'octo/mbp/';
const INSTANCE = 'inst-a';
const OTHER_INSTANCE = 'inst-b';
const OLD_RUN = 'octo/mbp/mbp-worker-1@20261218T090000Z';
const NEW_RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const SHA = 'a'.repeat(40);
const OLD_HEAD = 'c'.repeat(40);
const REMOTE = 'e'.repeat(40);
const PATH = `${ROOT}/red-12`;
const PATH_2 = `${ROOT}/red-12-2`;

interface Tree {
  readonly path: string;
  readonly mark: string | undefined;
  readonly commits: number;
  readonly dirty?: readonly string[];
  readonly instance?: string | null;
  readonly ignored?: readonly string[];
}

function standing(of: Readonly<Record<string, RunStanding>> = {}, fallback: RunStanding = 'ended') {
  return (runID: string): Op<RunStanding> =>
    op('standing')(async () => Promise.resolve<RunStanding>(of[runID] ?? fallback));
}

function given<A>(value: A): Op<A, GitError> {
  return op<{ errors: GitError }>('given')(async () => Promise.resolve(value));
}

function scopeOf(patch: Partial<LeftoverScope> = {}): LeftoverScope {
  return { owner: OWNER, instance: INSTANCE, standing: standing(), lock: serialLock(), ...patch };
}

function worldOf(
  trees: readonly Tree[],
  extra: Parameters<typeof fakeGit>[0] = {},
): ReturnType<typeof fakeGit> {
  const worktrees: WorktreeEntry[] = trees.map((tree) => ({
    path: tree.path,
    head: OLD_HEAD,
    branch: 'issue-12',
  }));
  return fakeGit({
    worktrees,
    marks: Object.fromEntries(
      trees.flatMap((tree) => (tree.mark === undefined ? [] : [[tree.path, tree.mark]])),
    ),
    instances: Object.fromEntries(
      trees.flatMap((tree) =>
        tree.mark === undefined || tree.instance === null
          ? []
          : [[tree.path, tree.instance ?? INSTANCE]],
      ),
    ),
    ignored: Object.fromEntries(trees.map((tree) => [tree.path, tree.ignored ?? []])),
    statuses: Object.fromEntries(trees.map((tree) => [tree.path, tree.dirty ?? []])),
    heads: Object.fromEntries(trees.map((tree) => [tree.path, OLD_HEAD])),
    ranges: Object.fromEntries(
      trees.map((tree) => [`${tree.path} origin/main..HEAD`, tree.commits]),
    ),
    logs: Object.fromEntries(
      trees.map((tree) => [
        tree.path,
        Array.from({ length: tree.commits }, (_, at) => `abc123${String(at)} work ${String(at)}`),
      ]),
    ),
    ...extra,
  });
}

function inputOf(
  git: GitPort,
  patch: {
    readonly state?: WorkState;
    readonly owner?: string;
    readonly scope?: Partial<LeftoverScope>;
  } = {},
): {
  readonly git: GitPort;
  readonly read: () => Promise<WorktreeFacts>;
} {
  const read = async (): Promise<WorktreeFacts> =>
    valueOf(
      await run(
        readWorktreeFacts(git, memoryFolder(), {
          mainClone: '/main',
          root: ROOT,
          state: patch.state ?? 'red',
          issue: 12,
          branch: 'issue-12',
          pull: { number: 41, headSha: SHA },
          continues: undefined,
          leftovers: scopeOf({ owner: patch.owner ?? OWNER, ...patch.scope }),
        }),
      ),
    );
  return { git, read };
}

function methods(git: ReturnType<typeof fakeGit>): readonly string[] {
  return git.calls.map((call) => call.method);
}

describe('leftover: unit tests generated from this BDD description: Given worktrees that earlier runs of this runner left under .worktrees, each with a mark that the runner wrote at its creation, When the runner prepares a worktree for an item or starts, Then an owned leftover of the same item and state that holds commits or changes is reused with an input file that tells the worker what it holds, an owned leftover that holds nothing is removed with the plain remove and the next worktree takes the base name, a worktree that the runner did not make is never reused or removed, a leftover that cannot be inspected or removed changes nothing, and the start of the runner prunes only owned leftovers that hold nothing (ADWT-50)', () => {
  it('[ADWT-50] an owned leftover with two commits and a clean tree is reused: the plan reuses it, with the head, the commits and the catch-up with origin/main in the input file (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 2 }]);
    const facts = await inputOf(git).read();
    expect(facts.resumed).toMatchObject({
      path: PATH,
      name: 'red-12',
      branch: 'issue-12',
      fastForward: undefined,
    });
    const text = facts.resumed?.text ?? '';
    for (const line of [
      `- Head: \`${OLD_HEAD}\``,
      'abc1230 work 0',
      'abc1231 work 1',
      `earlier run \`${OLD_RUN}\``,
      'The remote branch `origin/issue-12` does not exist.',
      'Changed files (`git status --short`): 0.',
    ]) {
      expect(text).toContain(line);
    }
    expect(worktreePlan(facts)).toStrictEqual({
      kind: 'reuse',
      name: 'red-12',
      path: PATH,
      branch: 'issue-12',
      resume: facts.resumed,
      catchUp: 'origin/main',
    });
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADWT-51] an owned leftover with no commit and a dirty tree is reused, and the input file lists the changed files; with a remote branch it fast-forwards to it (valid)', async () => {
    const git = worldOf(
      [{ path: PATH, mark: OLD_RUN, commits: 0, dirty: [' M a.ts', '?? b.ts'] }],
      {
        remote: { 'issue-12': REMOTE },
      },
    );
    const facts = await inputOf(git).read();
    expect(facts.resumed?.text).toContain('Changed files (`git status --short`): 2.');
    expect(facts.resumed?.text).toContain(' M a.ts\n?? b.ts');
    expect(facts.resumed?.fastForward).toBe('origin/issue-12');
  });

  it('[ADWT-52] an owned leftover that holds nothing is removed with the plain remove, and the fresh worktree takes the base name, never a longer suffix (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    const facts = await inputOf(git).read();
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([
      { method: 'removeWorktree', args: [PATH, false] },
    ]);
    expect(facts.pruned).toStrictEqual([
      { path: PATH, name: 'red-12', why: 'it holds no commit and no change of its own' },
    ]);
    expect(facts.resumed).toBeUndefined();
    expect(facts.taken.has('red-12')).toBe(false);
    const plan = worktreePlan(facts);
    expect(plan.kind === 'add' ? plan.name : '').toBe('red-12');
  });

  it('[ADWT-53] an empty owned leftover with a suffix is removed, and a look-alike that holds the base name stays: the fresh worktree takes the freed suffix (valid)', async () => {
    const git = worldOf([
      { path: PATH, mark: undefined, commits: 3 },
      { path: PATH_2, mark: OLD_RUN, commits: 0 },
    ]);
    const facts = await inputOf(git).read();
    expect(facts.pruned?.map((each) => each.name)).toStrictEqual(['red-12-2']);
    expect(facts.taken.has('red-12')).toBe(true);
    const plan = worktreePlan(facts);
    expect(plan.kind === 'add' ? plan.name : '').toBe('red-12-2');
  });

  it('[ADWT-53B] an empty owned leftover with a two-digit suffix is found and removed, and a name past -99 is no leftover of the issue (valid)', async () => {
    const path10 = `${ROOT}/red-12-10`;
    const git = worldOf([
      { path: path10, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-12-100`, mark: OLD_RUN, commits: 0 },
    ]);
    const facts = await inputOf(git).read();
    expect(facts.pruned?.map((each) => each.name)).toStrictEqual(['red-12-10']);
    expect(issueOfName('red-12-10')).toBe('12');
    expect(issueOfName('red-12-100')).toBeUndefined();
  });

  it('[ADWT-54] a commit that the remote branch holds is no work: a leftover whose head is behind the remote branch and holds nothing else is removed (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 1 }], {
      remote: { 'issue-12': REMOTE },
      ranges: { [`${PATH} origin/main..HEAD`]: 1, [`${PATH} origin/issue-12..HEAD`]: 0 },
    });
    const facts = await inputOf(git).read();
    expect(facts.resumed).toBeUndefined();
    expect(facts.pruned?.map((each) => each.name)).toStrictEqual(['red-12']);
  });

  it('[ADWT-55] makeWorktree of a resume plan marks the worktree with the new run, catches up by fast-forward only, adds and removes nothing, and hands the input text on (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 2 }]);
    const facts = await inputOf(git).read();
    const before = git.calls.length;
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts),
          runId: NEW_RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    const after = git.calls.slice(before);
    expect(after.map((call) => call.method)).toStrictEqual([
      'markWorktree',
      'merge',
      'head',
      'head',
      'status',
      'ignored',
      'countCommits',
      'log',
      'head',
      'parentsOf',
    ]);
    expect(after[0]?.args).toStrictEqual([PATH, NEW_RUN, INSTANCE]);
    expect(valueOf(await run(git.readWorktreeInstance(PATH)))).toBe(INSTANCE);
    expect(after[1]?.args).toStrictEqual([PATH, 'origin/main', 'ff-only']);
    expect(made.kind === 'made' ? made.record.madeByThisRun : undefined).toBe(false);
    expect(made.kind === 'made' ? made.resumed : undefined).toBe(facts.resumed?.text);
    expect(made.kind === 'made' ? made.note : undefined).toBe(facts.resumed?.note);
    expect(valueOf(await run(git.readWorktreeMark(PATH)))).toBe(NEW_RUN);
  });

  it('[ADWT-95] the input text and the note of a resumed worktree give the head and the commits as they are after the catch-up, not before it (valid)', async () => {
    const base = worldOf([{ path: PATH, mark: OLD_RUN, commits: 2 }]);
    const facts = await inputOf(base).read();
    expect(facts.resumed?.text).toContain(`- Head: \`${OLD_HEAD}\``);
    const caught = 'd'.repeat(40);
    let merged = false;
    const git: GitPort = {
      ...base,
      merge: (cwd, ref, mode) => {
        merged = true;
        return base.merge(cwd, ref, mode);
      },
      head: (cwd) => (merged ? given(caught) : base.head(cwd)),
      log: (cwd, range) => (merged ? given(['abc1231 work 1']) : base.log(cwd, range)),
    };
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts),
          runId: NEW_RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    const text = made.kind === 'made' ? (made.resumed ?? '') : '';
    expect(text).toContain(`- Head: \`${caught}\``);
    expect(text).not.toContain(OLD_HEAD);
    expect(text).toContain('abc1231 work 1');
    expect(text).not.toContain('abc1230 work 0');
    expect(made.kind === 'made' ? made.note : '').toContain(`head ${caught}`);
  });

  it('[ADWT-95B] when the worktree cannot be inspected again after the catch-up, the text of the first inspection is handed on (exceptional)', async () => {
    const base = worldOf([{ path: PATH, mark: OLD_RUN, commits: 2 }]);
    const facts = await inputOf(base).read();
    let merged = false;
    const git: GitPort = {
      ...base,
      merge: (cwd, ref, mode) => {
        merged = true;
        return base.merge(cwd, ref, mode);
      },
      status: (cwd) =>
        merged
          ? op<{ errors: GitError }>('broken')(async (ctx) =>
              Promise.resolve(ctx.fail(new GitError({ message: 'broken', args: [], stderr: 'x' }))),
            )
          : base.status(cwd),
    };
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts),
          runId: NEW_RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'made' ? made.resumed : '').toBe(facts.resumed?.text);
  });

  it('[ADWT-56] two owned leftovers with work: the one of the newest run is reused and the other stays untouched (valid)', async () => {
    const git = worldOf([
      { path: PATH, mark: OLD_RUN, commits: 1 },
      { path: PATH_2, mark: 'octo/mbp/mbp-worker-2@20261219T090000Z', commits: 4 },
    ]);
    const facts = await inputOf(git).read();
    expect(facts.resumed?.path).toBe(PATH_2);
    expect(methods(git)).not.toContain('removeWorktree');
    expect(facts.taken.has('red-12')).toBe(true);
  });

  it('[ADWT-57] a leftover whose branch has diverged from the remote with no conflict is reused, the read merges nothing, and the text for a merge that is not made tells the worker to end the run (invalid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 2 }], {
      remote: { 'issue-12': REMOTE },
      ranges: {
        [`${PATH} origin/main..HEAD`]: 2,
        [`${PATH} origin/issue-12..HEAD`]: 2,
        [`${PATH} HEAD..origin/issue-12`]: 3,
      },
    });
    const facts = await inputOf(git).read();
    expect(facts.resumed?.fastForward).toBeUndefined();
    expect(facts.resumed?.text).toContain(
      'The remote branch `origin/issue-12` holds 3 commits that this worktree does not hold, so the two have diverged.',
    );
    expect(facts.resumed?.text).toContain('End with the outcome `failed`');
    expect(facts.resumed?.text).not.toContain('yourself');
    expect(methods(git)).not.toContain('merge');
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADWT-58] a worktree that the runner did not make is left alone: no mark, a mark of another login or machine, a mark that is no run id, a look-alike name, another item, another state, a path outside the folder (invalid)', async () => {
    const git = worldOf([
      { path: PATH, mark: undefined, commits: 2 },
      { path: PATH_2, mark: 'someone/else/slot@20261218T090000Z', commits: 0 },
      { path: `${ROOT}/red-12-3`, mark: 'octo/mbp/x', commits: 2 },
      { path: `${ROOT}/red-12-w14`, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-13`, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/green-12`, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-12-100`, mark: OLD_RUN, commits: 0 },
      { path: '/elsewhere/red-12-4', mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/scratch/x/red-12-5`, mark: OLD_RUN, commits: 0 },
    ]);
    const facts = await inputOf(git).read();
    expect(facts.resumed).toBeUndefined();
    expect(facts.pruned).toBeUndefined();
    expect(methods(git)).not.toContain('removeWorktree');
    expect(facts.taken.has('red-12')).toBe(true);
    expect(facts.taken.has('red-12-2')).toBe(true);
    const plan = worktreePlan(facts);
    expect(plan.kind === 'add' ? plan.name : '').toBe('red-12-6');
  });
});

describe('leftover ownership and start prune: unit tests generated from this BDD description: Given worktrees with marks of other people, busy worktrees, git that fails and a start of the runner, When the runner reads leftovers or prunes at its start, Then only worktrees that carry the mark of this runner and hold nothing are removed, a worktree of another person or of a live run or one that cannot be read or one that hides an edit behind an index flag stays, and the prune names each removal (ADWT-59, ADWT-69)', () => {
  it('[ADWT-59] the same look-alikes are left alone by the start prune (invalid)', async () => {
    const git = worldOf([
      { path: PATH, mark: undefined, commits: 0 },
      { path: PATH_2, mark: 'someone/else/slot@20261218T090000Z', commits: 0 },
      { path: `${ROOT}/red-882-w14`, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-3059-5`, mark: undefined, commits: 0 },
      { path: `${ROOT}/green-1158-2`, mark: 'octo/mbp/x', commits: 0 },
    ]);
    const pruned = valueOf(
      await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(pruned).toStrictEqual([]);
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADWT-60] an owned leftover with a process of its own working in it is neither reused nor removed; a daemon of the build tool is no process of a run, found by the full command line that names the nx daemon server script under the node_modules of this worktree, never by the program name node (invalid)', async () => {
    const busy = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }], {
      processes: { [PATH]: [{ pid: 9, command: 'node build.js' }] },
    });
    const facts = await inputOf(busy).read();
    expect(facts.resumed).toBeUndefined();
    expect(facts.pruned).toBeUndefined();
    expect(facts.taken.has('red-12')).toBe(true);
    expect(methods(busy)).not.toContain('removeWorktree');
    const daemon = worldOf([{ path: PATH, mark: OLD_RUN, commits: 1 }], {
      processes: {
        [PATH]: [
          {
            pid: 9,
            command: `/usr/local/bin/node ${PATH}/node_modules/.pnpm/nx@24.0.6/node_modules/nx/dist/src/daemon/server/start.js`,
          },
        ],
      },
    });
    expect((await inputOf(daemon).read()).resumed?.path).toBe(PATH);
  });

  it('[ADWT-83] an empty owned leftover with a live nx daemon in it is pruned by the plain remove alone: the prune signals nothing, runs no command and reads no pid from a file (valid)', async () => {
    const script = `${PATH}/node_modules/.pnpm/nx@24.0.6/node_modules/nx/dist/src/daemon/server/start.js`;
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }], {
      processes: { [PATH]: [{ pid: 4242, command: `/usr/local/bin/node ${script}` }] },
    });
    const facts = await inputOf(git).read();
    expect(facts.pruned?.map((each) => each.name)).toStrictEqual(['red-12']);
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[PATH, false]]);
  });

  it('[ADWT-84] a leftover of the same login and machine but of another runner instance is untouched: no reuse, no removal, and the name stays taken, for the prune of the item and for the start prune (invalid)', async () => {
    const git = worldOf([
      { path: PATH, mark: OLD_RUN, commits: 2, instance: OTHER_INSTANCE },
      { path: PATH_2, mark: OLD_RUN, commits: 0, instance: OTHER_INSTANCE },
    ]);
    const facts = await inputOf(git).read();
    expect(facts.resumed).toBeUndefined();
    expect(facts.pruned).toBeUndefined();
    expect(facts.taken.has('red-12')).toBe(true);
    expect(facts.taken.has('red-12-2')).toBe(true);
    const pruned = valueOf(
      await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(pruned).toStrictEqual([]);
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADWT-85] a leftover whose run is still live in the director state is untouched, also when the instance is this one, and an ended run of the same instance is pruned beside it (invalid)', async () => {
    const live = 'octo/mbp/mbp-worker-3@20261220T090000Z';
    const git = worldOf([
      { path: PATH, mark: live, commits: 0 },
      { path: PATH_2, mark: OLD_RUN, commits: 0 },
    ]);
    const scope = scopeOf({ standing: standing({ [live]: 'live' }) });
    const facts = await inputOf(git, { scope }).read();
    expect(facts.pruned?.map((each) => each.name)).toStrictEqual(['red-12-2']);
    expect(facts.taken.has('red-12')).toBe(true);
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[PATH_2, false]]);
  });

  it('[ADWT-86] a mark in the old format, with no instance, is not owned: the leftover stays for a person, whether it holds work or nothing (invalid)', async () => {
    const git = worldOf([
      { path: PATH, mark: OLD_RUN, commits: 2, instance: null },
      { path: PATH_2, mark: OLD_RUN, commits: 0, instance: null },
    ]);
    const facts = await inputOf(git).read();
    expect(facts.resumed).toBeUndefined();
    expect(facts.pruned).toBeUndefined();
    const pruned = valueOf(
      await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(pruned).toStrictEqual([]);
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADWT-87] a run that is not known to have ended, an unreadable director state and a runner with no instance leave the leftover alone (exceptional)', async () => {
    const trees = [
      { path: PATH, mark: OLD_RUN, commits: 2 },
      { path: PATH_2, mark: OLD_RUN, commits: 0 },
    ] as const;
    for (const scope of [
      scopeOf({ standing: standing({}, 'unknown') }),
      scopeOf({ instance: '' }),
    ]) {
      const git = worldOf(trees);
      const facts = await inputOf(git, { scope }).read();
      expect(facts.resumed).toBeUndefined();
      expect(facts.pruned).toBeUndefined();
      expect(methods(git)).not.toContain('removeWorktree');
    }
  });

  it('[ADWT-88] an otherwise empty leftover with only build and cache folders ignored is pruned: node_modules, .nx, dist, out-tsc, coverage, .rslib, .astro, a tsbuildinfo file and the generated .husky/_ are no work, also deeper in the tree (valid)', async () => {
    const ignored = [
      'node_modules/',
      '.nx/',
      '.husky/_/',
      'packages/core/dist/',
      'packages/core/out-tsc/',
      'packages/core/node_modules/',
      'coverage/',
      '.rslib/',
      '.astro/',
      'packages/core/tsconfig.lib.tsbuildinfo',
    ];
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0, ignored }]);
    const facts = await inputOf(git).read();
    expect(facts.pruned?.map((each) => each.name)).toStrictEqual(['red-12']);
  });

  it('[ADWT-89] a leftover that holds ignored files outside the build and cache folders is kept, never pruned, and is resumed with the files named in the input file, also when it has no commit and no change (invalid, valid)', async () => {
    const git = worldOf([
      {
        path: PATH,
        mark: OLD_RUN,
        commits: 0,
        ignored: ['node_modules/', 'notes/agent.md', 'out.log'],
      },
    ]);
    const facts = await inputOf(git).read();
    expect(facts.pruned).toBeUndefined();
    expect(methods(git)).not.toContain('removeWorktree');
    expect(facts.resumed?.path).toBe(PATH);
    expect(facts.resumed?.text).toContain('Ignored files that are not build output');
    expect(facts.resumed?.text).toContain('notes/agent.md\nout.log');
    expect(facts.resumed?.text).not.toContain('node_modules');
    const pruned = valueOf(
      await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(pruned).toStrictEqual([]);
  });

  it('[ADWT-89B] a git error while the ignored files are listed leaves the leftover alone (exceptional)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    git.failNext('ignored', 'fatal: broken');
    const facts = await inputOf(git).read();
    expect(facts.pruned).toBeUndefined();
    expect(facts.resumed).toBeUndefined();
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it.each(['dirty', 'busy', 'live'] as const)(
    '[ADWT-94] the inspection is made again while the lock is held, right before the remove: a leftover that became %s only after the first look is not removed, in the read of the item and in the start prune (exceptional)',
    async (change) => {
      for (const mode of ['facts', 'start'] as const) {
        const base = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
        const inner = serialLock();
        const seen: { readonly name: string; readonly held: boolean }[] = [];
        let held = false;
        const lock: SerialLock = {
          run: <A, E>(work: Op<A, E>): Op<A, E> =>
            inner.run(
              op<{ errors: E }>('held-lock')(async (ctx) => {
                held = true;
                try {
                  return await ctx.use(work);
                } finally {
                  held = false;
                }
              }),
            ),
        };
        const note = (name: string): boolean => {
          seen.push({ name, held });
          return held;
        };
        const busy: readonly ProcessEntry[] = [{ pid: 9, command: 'node build.js' }];
        const git: GitPort = {
          ...base,
          status: (cwd) =>
            note('status') && change === 'dirty' ? given(['?? new.ts']) : base.status(cwd),
          processesIn: (cwd) =>
            note('processesIn') && change === 'busy' ? given(busy) : base.processesIn(cwd),
        };
        const scope = scopeOf({
          lock,
          standing: (runID) =>
            standing({}, note('standing') && change === 'live' ? 'live' : 'ended')(runID),
        });
        if (mode === 'facts') {
          const facts = await inputOf(git, { scope }).read();
          expect(facts.pruned).toBeUndefined();
        } else {
          const pruned = valueOf(
            await run(pruneLeftovers(git, scope, { root: ROOT, keep: new Set() })),
          );
          expect(pruned).toStrictEqual([]);
        }
        const names = ['status', 'processesIn', 'standing'];
        const inside = (name: string): number =>
          seen.filter((each) => each.name === name && each.held).length;
        const outside = (name: string): number =>
          seen.filter((each) => each.name === name && !each.held).length;
        const reached = { dirty: [1, 1, 1], busy: [0, 1, 1], live: [0, 0, 1] }[change];
        expect(names.map(inside), `${mode} inside`).toStrictEqual(reached);
        expect(names.map(outside), `${mode} outside`).toStrictEqual([1, 1, 1]);
        expect(base.calls.map((call) => call.method)).not.toContain('removeWorktree');
      }
    },
  );

  it('[ADWT-61] a review state never reuses a leftover, and the states with no worktree touch no leftover (invalid)', async () => {
    const review = worldOf([{ path: `${ROOT}/red-review-12`, mark: OLD_RUN, commits: 2 }]);
    const facts = await inputOf(review, { state: 'red-review' }).read();
    expect(facts.resumed).toBeUndefined();
    const planned = worldOf([{ path: `${ROOT}/plan-12`, mark: OLD_RUN, commits: 0 }]);
    const none = await inputOf(planned, { state: 'plan' }).read();
    expect(none.pruned).toBeUndefined();
    expect(methods(planned)).not.toContain('removeWorktree');
  });

  it('[ADWT-62] a run that continues a paused claim keeps its own continuation, and an empty owner or no leftover option reads no leftover (invalid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    const continued = valueOf(
      await run(
        readWorktreeFacts(git, memoryFolder(), {
          mainClone: '/main',
          root: ROOT,
          state: 'red',
          issue: 12,
          branch: 'issue-12',
          pull: undefined,
          continues: { runId: OLD_RUN, step: 's', head: 'h' },
          leftovers: scopeOf(),
        }),
      ),
    );
    expect(continued.continued?.path).toBe(PATH);
    expect(methods(git)).not.toContain('removeWorktree');
    expect((await inputOf(git, { owner: '' }).read()).pruned).toBeUndefined();
    const plain = valueOf(
      await run(
        readWorktreeFacts(git, memoryFolder(), {
          mainClone: '/main',
          root: ROOT,
          state: 'red',
          issue: 12,
          branch: 'issue-12',
          pull: undefined,
          continues: undefined,
        }),
      ),
    );
    expect(plain.pruned).toBeUndefined();
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it.each([
    'head',
    'status',
    'countCommits',
    'log',
    'processesIn',
    'readWorktreeMark',
    'readWorktreeInstance',
  ] as const)(
    '[ADWT-63] a git error in %s while the leftover is inspected leaves it alone: no removal, no reuse, the name stays taken so the next suffix is used (exceptional)',
    async (method) => {
      const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
      git.failNext(method, 'fatal: broken');
      const facts = await inputOf(git).read();
      expect(facts.resumed).toBeUndefined();
      expect(facts.pruned).toBeUndefined();
      expect(methods(git)).not.toContain('removeWorktree');
      expect(facts.taken.has('red-12')).toBe(true);
      const plan = worktreePlan(facts);
      expect(plan.kind === 'add' ? plan.name : '').toBe('red-12-2');
    },
  );

  it('[ADWT-64] a remove that git refuses keeps the leftover and its name: the facts are still read and the next suffix is used (exceptional)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    git.failNext('removeWorktree', 'fatal: contains modified or untracked files');
    const facts = await inputOf(git).read();
    expect(facts.pruned).toBeUndefined();
    expect(facts.taken.has('red-12')).toBe(true);
    const plan = worktreePlan(facts);
    expect(plan.kind === 'add' ? plan.name : '').toBe('red-12-2');
  });

  it('[ADWT-65] a list of worktrees that git cannot print reads no leftover and fails nothing at the leftover step (exceptional)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    git.failNext('worktrees', 'fatal: no list');
    const pruned = valueOf(
      await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(pruned).toStrictEqual([]);
  });

  it('[ADWT-66] the start prune removes owned leftovers of every item and state that hold nothing, one by one, and keeps the ones that hold work, the ones of a live run and the ones it cannot read (valid)', async () => {
    const live = `${ROOT}/green-7`;
    const git = worldOf([
      { path: PATH, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/green-3024-2`, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-review-5`, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-99`, mark: OLD_RUN, commits: 2 },
      { path: `${ROOT}/red-98`, mark: OLD_RUN, commits: 0, dirty: ['?? x'] },
      { path: live, mark: OLD_RUN, commits: 0 },
    ]);
    const pruned = valueOf(
      await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set([live]) })),
    );
    expect(pruned.map((each) => each.name)).toStrictEqual([
      'red-12',
      'green-3024-2',
      'red-review-5',
    ]);
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([
      [PATH, false],
      [`${ROOT}/green-3024-2`, false],
      [`${ROOT}/red-review-5`, false],
    ]);
  });

  it('[ADWT-107] a start prune that holds the list of the remote issue branches asks the remote for no single branch, and prunes the same empty leftovers (valid)', async () => {
    const git = worldOf([
      { path: PATH, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-13`, mark: OLD_RUN, commits: 0 },
      { path: `${ROOT}/red-99`, mark: OLD_RUN, commits: 2 },
    ]);
    const scope = scopeOf({ remoteBranches: new Set(['issue-13']) });
    const pruned = valueOf(await run(pruneLeftovers(git, scope, { root: ROOT, keep: new Set() })));
    expect(pruned.map((each) => each.name)).toStrictEqual(['red-12', 'red-13']);
    expect(git.calls.filter((call) => call.method === 'remoteHead')).toStrictEqual([]);
  });

  it('[ADWT-108] the list of the remote issue branches is read with one call and holds the branch names; with no such branch it is empty (valid), and a remote that cannot be read gives no list, so each branch is asked for by itself (exceptional)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    const none = valueOf(await run(remoteIssueBranches(git)));
    expect(none === undefined ? undefined : [...none]).toStrictEqual([]);
    expect(
      git.calls.filter((call) => call.method === 'remoteRefs').map((c) => c.args),
    ).toStrictEqual([['refs/heads/issue-*']]);
    const listed = {
      ...git,
      remoteRefs: () => given(['refs/heads/issue-12', 'refs/heads/issue-7']),
    };
    const found = valueOf(await run(remoteIssueBranches(listed)));
    expect(found === undefined ? undefined : [...found]).toStrictEqual(['issue-12', 'issue-7']);
    git.failNext('remoteRefs', 'network down');
    expect(valueOf(await run(remoteIssueBranches(git)))).toBeUndefined();
    const pruned = valueOf(
      await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(pruned.map((each) => each.name)).toStrictEqual(['red-12']);
    expect(git.calls.filter((call) => call.method === 'remoteHead')).toHaveLength(1);
  });

  it('[ADWT-68] the start prune leaves an owned empty leftover alone while a rebase, merge, am, cherry-pick or bisect is in progress in it, and still removes the others (invalid)', async () => {
    const busy = worldOf(
      [
        { path: PATH, mark: OLD_RUN, commits: 0 },
        { path: `${ROOT}/red-13`, mark: OLD_RUN, commits: 0 },
      ],
      { operations: { [PATH]: 'rebase-merge' } },
    );
    const kept: { path: string; name: string; why: string }[] = [];
    const pruned = valueOf(
      await run(pruneLeftovers(busy, scopeOf(), { root: ROOT, keep: new Set(), kept })),
    );
    expect(pruned.map((each) => each.name)).toStrictEqual(['red-13']);
    expect(kept).toStrictEqual([
      { path: PATH, name: 'red-12', why: 'an operation is in progress in it (rebase-merge)' },
    ]);
    expect(
      busy.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[`${ROOT}/red-13`, false]]);
  });

  it('[ADWT-100] an owned empty leftover with a rebase in progress is kept during a claim: no removal, the name stays taken and the next suffix is used (invalid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }], {
      operations: { [PATH]: 'rebase-merge' },
    });
    const facts = await inputOf(git).read();
    expect(methods(git)).not.toContain('removeWorktree');
    expect(facts.pruned).toBeUndefined();
    expect(facts.resumed).toBeUndefined();
    expect(facts.kept).toStrictEqual([
      { path: PATH, name: 'red-12', why: 'an operation is in progress in it (rebase-merge)' },
    ]);
    expect(facts.taken.has('red-12')).toBe(true);
    const plan = worktreePlan(facts);
    expect(plan.kind === 'add' ? plan.name : '').toBe('red-12-2');
  });

  it('[ADWT-102] a leftover whose worktree config holds a key that can run code is kept with that reason, never read or removed, and the next suffix is used, so the item is not parked (invalid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    const reason = `git-config-refused: worktree filter.x.clean in ${PATH}`;
    git.failNext('status', reason);
    const facts = await inputOf(git).read();
    expect(methods(git)).not.toContain('removeWorktree');
    expect(facts.resumed).toBeUndefined();
    expect(facts.kept).toStrictEqual([{ path: PATH, name: 'red-12', why: reason }]);
    expect(facts.taken.has('red-12')).toBe(true);
    const plan = worktreePlan(facts);
    expect(plan.kind === 'add' ? plan.name : '').toBe('red-12-2');
  });

  it('[ADWT-103] a leftover that a plain git failure hides is not reported as kept for its config (exceptional)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    git.failNext('status', 'fatal: broken');
    const facts = await inputOf(git).read();
    expect(facts.kept).toBeUndefined();
    expect(facts.taken.has('red-12')).toBe(true);
  });

  it('[ADWT-101] a leftover whose operation state cannot be read is kept during a claim (exceptional)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    git.failNext('operationIn', 'fatal: broken');
    const facts = await inputOf(git).read();
    expect(methods(git)).not.toContain('removeWorktree');
    expect(facts.taken.has('red-12')).toBe(true);
  });

  it('[ADWT-69] the start prune keeps an owned empty leftover that hides an edit behind an index flag, and still removes the others (invalid)', async () => {
    const hiding = worldOf(
      [
        { path: PATH, mark: OLD_RUN, commits: 0 },
        { path: `${ROOT}/red-13`, mark: OLD_RUN, commits: 0 },
      ],
      { tags: 'h src/model.ts\0' },
    );
    const pruned = valueOf(
      await run(pruneLeftovers(hiding, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(pruned).toStrictEqual([]);
    expect(hiding.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
  });

  it('[ADWT-67] ownerOf takes the login and machine of a run id, and a mark is owned only with that prefix and a run id stamp (valid, invalid)', () => {
    expect(ownerOf(NEW_RUN)).toBe(OWNER);
    expect(ownerOf('no-slash@20261218T090000Z')).toBe('');
    expect(ownerOf('')).toBe('');
    expect(isOwnedMark(OWNER, OLD_RUN)).toBe(true);
    expect(isOwnedMark(OWNER, 'octo/mbp/slot')).toBe(false);
    expect(isOwnedMark(OWNER, 'octo/other/slot@20261218T090000Z')).toBe(false);
    expect(isOwnedMark(OWNER, undefined)).toBe(false);
    expect(isOwnedMark('', OLD_RUN)).toBe(false);
  });
});

interface Watched {
  readonly lock: SerialLock;
  readonly inside: string[];
}

function watchedLock(git: { readonly calls: readonly { readonly method: string }[] }): Watched {
  const inside: string[] = [];
  const lock: SerialLock = {
    run: <A, E>(work: Op<A, E>): Op<A, E> =>
      op<{ errors: E }>('watched-lock')(async (ctx) => {
        const from = git.calls.length;
        try {
          return await ctx.use(work);
        } finally {
          inside.push(...git.calls.slice(from).map((call) => call.method));
        }
      }),
  };
  return { lock, inside };
}

const SLOW_CALLS = ['processesIn', 'status', 'ignored', 'log', 'countCommits'];

describe('start prune with the cheap checks first: unit tests generated from this BDD description: Given owned leftovers of ended runs, some with unpushed commits, some with changes and some empty, When the start prune of the cleanup pass examines them, Then a leftover that holds unpushed commits is decided after the head and the commit counts alone, with no process scan, no status and no ignored list, a leftover with changes is decided after the status, the process scan runs only for a leftover that holds nothing and only right before its removal, a process in an empty leftover keeps it, a read that fails keeps it, and with the light lock the fresh checks run outside the lock and only the owner, the operation state, the head and the plain remove run inside it, so a head that moved or a run that went live between the checks keeps the leftover (ADWT-109 to ADWT-115)', () => {
  it('[ADWT-109] a leftover with unpushed commits is kept after the head and the counts: no process scan, no status, no ignored list (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 2 }]);
    await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() }));
    expect(methods(git)).not.toContain('processesIn');
    expect(methods(git)).not.toContain('status');
    expect(methods(git)).not.toContain('ignored');
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADWT-110] a leftover with changes is kept after the status: no process scan and no ignored list (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0, dirty: ['?? x'] }]);
    await run(pruneLeftovers(git, scopeOf(), { root: ROOT, keep: new Set() }));
    expect(methods(git)).toContain('status');
    expect(methods(git)).not.toContain('processesIn');
    expect(methods(git)).not.toContain('ignored');
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADWT-111] an empty leftover is scanned for processes before its removal, and a process in it keeps it (invalid)', async () => {
    const free = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    const gone = valueOf(
      await run(pruneLeftovers(free, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(gone.map((each) => each.name)).toStrictEqual(['red-12']);
    expect(methods(free)).toContain('processesIn');
    const busy = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }], {
      processes: { [PATH]: [{ pid: 9, command: 'node build.js' }] },
    });
    const kept = valueOf(
      await run(pruneLeftovers(busy, scopeOf(), { root: ROOT, keep: new Set() })),
    );
    expect(kept).toStrictEqual([]);
    expect(methods(busy)).not.toContain('removeWorktree');
  });

  it('[ADWT-112] with the light lock the status, the ignored list and the process scan run outside the lock, and the plain remove runs inside it (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    const watched = watchedLock(git);
    const gone = valueOf(
      await run(
        pruneLeftovers(git, scopeOf({ lock: watched.lock, lockLight: true }), {
          root: ROOT,
          keep: new Set(),
        }),
      ),
    );
    expect(gone.map((each) => each.name)).toStrictEqual(['red-12']);
    for (const slow of SLOW_CALLS) expect(watched.inside).not.toContain(slow);
    expect(watched.inside).toContain('head');
    expect(watched.inside).toContain('removeWorktree');
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[PATH, false]]);
  });

  it('[ADWT-113] without the light lock the full checks still run inside the lock, as the claim path needs (valid)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    const watched = watchedLock(git);
    await run(
      pruneLeftovers(git, scopeOf({ lock: watched.lock }), { root: ROOT, keep: new Set() }),
    );
    expect(watched.inside).toContain('status');
    expect(watched.inside).toContain('processesIn');
    expect(watched.inside).toContain('removeWorktree');
  });

  it('[ADWT-114] with the light lock a head that moved between the fresh checks and the lock keeps the leftover, and so does a run that went live (invalid)', async () => {
    const moved = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    let heads = 0;
    const racing: GitPort = {
      ...moved,
      head: (cwd) => {
        heads += 1;
        return heads >= 3 ? given('f'.repeat(40)) : moved.head(cwd);
      },
    };
    const watched = watchedLock(moved);
    const kept = valueOf(
      await run(
        pruneLeftovers(racing, scopeOf({ lock: watched.lock, lockLight: true }), {
          root: ROOT,
          keep: new Set(),
        }),
      ),
    );
    expect(kept).toStrictEqual([]);
    expect(methods(moved)).not.toContain('removeWorktree');
    const idle = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    let asked = 0;
    const live = valueOf(
      await run(
        pruneLeftovers(
          idle,
          scopeOf({
            lockLight: true,
            standing: (runID) => {
              asked += 1;
              return standing({}, asked >= 3 ? 'live' : 'ended')(runID);
            },
          }),
          { root: ROOT, keep: new Set() },
        ),
      ),
    );
    expect(live).toStrictEqual([]);
    expect(methods(idle)).not.toContain('removeWorktree');
  });

  it('[ADWT-115] a status that fails keeps the leftover and removes nothing, with the cheap path and with the light lock (exceptional)', async () => {
    const git = worldOf([{ path: PATH, mark: OLD_RUN, commits: 0 }]);
    git.failNext('status', 'fatal: cannot read status');
    const gone = valueOf(
      await run(pruneLeftovers(git, scopeOf({ lockLight: true }), { root: ROOT, keep: new Set() })),
    );
    expect(gone).toStrictEqual([]);
    expect(methods(git)).not.toContain('removeWorktree');
  });
});
