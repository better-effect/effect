import { isDeepStrictEqual } from 'node:util';
import type { Op } from '@better-effect/kernel';
import type { GitError, JSONValue } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import type { ContractKind, ContractOutcome } from './tracker-contract-types.ts';

export interface GitContractWorld {
  readonly cwd: string;
  readonly base: string;
  readonly own: string;
  readonly mainTip: string;
  readonly merge: string;
  readonly mergeTree: string;
}

export interface GitContractRig {
  readonly git: GitPort;
  readonly world: GitContractWorld;
}

export interface GitContractCase {
  readonly id: string;
  readonly title: string;
  readonly kind: ContractKind;
  readonly run: (rig: GitContractRig) => Promise<ContractOutcome>;
}

export const FAILED = 'failed';
const UNKNOWN_SHA = 'dddddddddddddddddddddddddddddddddddddddd';
export const OWN_BLOB = '4414025192f28e1f710bf02cf3c55a0cf05b3f2a';
const OWN_FILE = 'own.txt';
const MAIN_FILE = 'main.txt';

async function settled<A extends JSONValue | undefined>(
  operation: Op<A, GitError>,
): Promise<JSONValue> {
  const result = await operation({});
  if (result.kind === 'ok') return { ok: result.value ?? null };
  return FAILED;
}

function outcome(actual: JSONValue, expected: JSONValue): ContractOutcome {
  return { actual, expected };
}

function revCases(): readonly GitContractCase[] {
  return [
    {
      id: 'GCT-01',
      title:
        'revParse resolves a branch, a first parent and a second parent of the merge to commits',
      kind: 'valid',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.revParse('issue')),
            await settled(git.revParse(`${world.merge}^1`)),
            await settled(git.revParse(`${world.merge}^2`)),
          ],
          [{ ok: world.merge }, { ok: world.own }, { ok: world.mainTip }],
        ),
    },
    {
      id: 'GCT-02',
      title: 'revParse gives nothing for the tree of a commit, because it asks for a commit',
      kind: 'invalid',
      run: async ({ git, world }) =>
        outcome(await settled(git.revParse(`${world.merge}^{tree}`)), { ok: null }),
    },
    {
      id: 'GCT-03',
      title: 'revParse gives nothing for an unknown name and for an unknown sha',
      kind: 'exceptional',
      run: async ({ git }) =>
        outcome(
          [await settled(git.revParse('no-such-branch')), await settled(git.revParse(UNKNOWN_SHA))],
          [{ ok: null }, { ok: null }],
        ),
    },
    {
      id: 'GCT-17',
      title: 'revParse gives the object of a path at a commit, which is no commit itself',
      kind: 'valid',
      run: async ({ git, world }) =>
        outcome(await settled(git.revParse(`${world.merge}:${OWN_FILE}`)), { ok: OWN_BLOB }),
    },
    {
      id: 'GCT-18',
      title: 'revParse gives nothing for a path that the commit does not hold',
      kind: 'invalid',
      run: async ({ git, world }) =>
        outcome(await settled(git.revParse(`${world.merge}:no-such-folder`)), { ok: null }),
    },
    {
      id: 'GCT-19',
      title: 'mergeBase gives the commit where the branch left main, not the later tip of main',
      kind: 'valid',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.mergeBase(world.cwd, 'main')),
            isDeepStrictEqual(await settled(git.revParse('main')), { ok: world.mainTip }),
          ],
          [{ ok: world.mainTip }, false],
        ),
    },
    {
      id: 'GCT-20',
      title: 'mergeBase fails for an unknown name',
      kind: 'exceptional',
      run: async ({ git, world }) =>
        outcome(await settled(git.mergeBase(world.cwd, 'no-such-branch')), FAILED),
    },
  ];
}

function parentCases(): readonly GitContractCase[] {
  return [
    {
      id: 'GCT-04',
      title: 'parentsOf lists the parents of a merge, of an own commit and of the root commit',
      kind: 'valid',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.parentsOf(world.cwd, world.merge)),
            await settled(git.parentsOf(world.cwd, world.own)),
            await settled(git.parentsOf(world.cwd, world.base)),
          ],
          [{ ok: [world.own, world.mainTip] }, { ok: [world.base] }, { ok: [] }],
        ),
    },
    {
      id: 'GCT-05',
      title: 'parentsOf fails for a sha that is not in the repository',
      kind: 'invalid',
      run: async ({ git, world }) =>
        outcome(await settled(git.parentsOf(world.cwd, UNKNOWN_SHA)), FAILED),
    },
    {
      id: 'GCT-06',
      title: 'parentsOf refuses a name that starts with a dash and an empty name',
      kind: 'exceptional',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.parentsOf(world.cwd, '--help')),
            await settled(git.parentsOf(world.cwd, '')),
          ],
          [FAILED, FAILED],
        ),
    },
  ];
}

function diffCases(): readonly GitContractCase[] {
  return [
    {
      id: 'GCT-07',
      title:
        'changedFiles names the files of a commit, and no file between a merge and its own check tree',
      kind: 'valid',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.changedFiles(world.base, world.own, [])),
            await settled(git.changedFiles(world.own, world.merge, [])),
            await settled(git.changedFiles(world.mergeTree, world.merge, [])),
          ],
          [{ ok: [OWN_FILE] }, { ok: [MAIN_FILE] }, { ok: [] }],
        ),
    },
    {
      id: 'GCT-08',
      title: 'changedFiles fails for a sha that is not in the repository',
      kind: 'invalid',
      run: async ({ git, world }) =>
        outcome(await settled(git.changedFiles(UNKNOWN_SHA, world.own, [])), FAILED),
    },
  ];
}

function mergeCases(): readonly GitContractCase[] {
  return [
    {
      id: 'GCT-09',
      title: 'mergeCheck of the two parents is clean and its tree is the tree of the merge commit',
      kind: 'valid',
      run: async ({ git, world }) => {
        const checked = await git.mergeCheck(world.own, world.mainTip)({});
        const clean = checked.kind === 'ok' ? checked.value.kind : checked.kind;
        const tree = checked.kind === 'ok' ? checked.value.tree : '';
        return outcome([clean, tree], ['clean', world.mergeTree]);
      },
    },
    {
      id: 'GCT-10',
      title: 'mergeCheck fails for a ref that starts with a dash',
      kind: 'exceptional',
      run: async ({ git, world }) =>
        outcome(await settled(git.mergeCheck(world.own, '--help')), FAILED),
    },
  ];
}

function listCases(): readonly GitContractCase[] {
  return [
    {
      id: 'GCT-11',
      title: 'listCommits lists the commits after the base, with and without the merge commits',
      kind: 'valid',
      run: async ({ git, world }) => {
        const range = { include: world.merge, exclude: [world.base] };
        const own = await git.listCommits(world.cwd, { ...range, noMerges: true })({});
        const all = await git.listCommits(world.cwd, { ...range, noMerges: false })({});
        const sorted = (found: typeof own): readonly string[] =>
          found.kind === 'ok' ? found.value.toSorted() : [];
        return outcome(
          [sorted(own), sorted(all)],
          [
            [world.own, world.mainTip].toSorted(),
            [world.own, world.mainTip, world.merge].toSorted(),
          ],
        );
      },
    },
    {
      id: 'GCT-12',
      title: 'countCommits counts a range, and listCommits refuses a name that starts with a dash',
      kind: 'exceptional',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.countCommits(world.cwd, `${world.base}..${world.merge}`)),
            await settled(
              git.listCommits(world.cwd, { include: '--all', exclude: [], noMerges: true }),
            ),
          ],
          [{ ok: 3 }, FAILED],
        ),
    },
  ];
}

function readCases(): readonly GitContractCase[] {
  return [
    {
      id: 'GCT-13',
      title: 'head and status read the clean worktree, and showFile reads a file of the merge',
      kind: 'valid',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.head(world.cwd)),
            await settled(git.status(world.cwd)),
            await settled(git.showFile(world.merge, OWN_FILE)),
          ],
          [{ ok: world.merge }, { ok: [] }, { ok: 'own\n' }],
        ),
    },
    {
      id: 'GCT-14',
      title: 'showFile gives nothing for a file that the commit does not have',
      kind: 'invalid',
      run: async ({ git, world }) =>
        outcome(await settled(git.showFile(world.base, OWN_FILE)), { ok: null }),
    },
  ];
}

function remoteCases(): readonly GitContractCase[] {
  return [
    {
      id: 'GCT-15',
      title:
        'remoteRefs lists the refs of a pattern in sorted order, and nothing for a pattern that no ref matches',
      kind: 'valid',
      run: async ({ git }) =>
        outcome(
          [
            await settled(git.remoteRefs('refs/heads/claim/*')),
            await settled(git.remoteRefs('refs/heads/no-such/*')),
          ],
          [{ ok: ['refs/heads/claim/plan-1', 'refs/heads/claim/red-2'] }, { ok: [] }],
        ),
    },
    {
      id: 'GCT-16',
      title: 'remoteRefs refuses a pattern that is no ref pattern, before any git runs',
      kind: 'invalid',
      run: async ({ git }) =>
        outcome(
          [
            await settled(git.remoteRefs('--upload-pack=x')),
            await settled(git.remoteRefs('')),
            await settled(git.remoteRefs('main')),
          ],
          [FAILED, FAILED, FAILED],
        ),
    },
    {
      id: 'GCT-21',
      title:
        'createRemoteRef makes a claim ref once and answers exists the second time, and deleteRemoteRef drops it only at the expected sha',
      kind: 'valid',
      run: async ({ git, world }) => {
        const ref = 'refs/heads/claim/green-9';
        return outcome(
          [
            await settled(git.createRemoteRef({ ref, sha: world.base })),
            await settled(git.createRemoteRef({ ref, sha: world.base })),
            await settled(git.createRemoteRef({ ref, sha: world.own })),
            await settled(git.deleteRemoteRef({ ref, sha: world.own })),
            await settled(git.deleteRemoteRef({ ref, sha: world.base })),
            await settled(git.deleteRemoteRef({ ref, sha: undefined })),
          ],
          [
            { ok: 'created' },
            { ok: 'exists' },
            { ok: 'exists' },
            { ok: 'moved' },
            { ok: 'deleted' },
            { ok: 'gone' },
          ],
        );
      },
    },
    {
      id: 'GCT-22',
      title: 'createRemoteRef and deleteRemoteRef refuse a ref that is no claim ref and a bad sha',
      kind: 'invalid',
      run: async ({ git, world }) =>
        outcome(
          [
            await settled(git.createRemoteRef({ ref: 'refs/heads/main', sha: world.base })),
            await settled(git.createRemoteRef({ ref: 'refs/heads/claim/red-9', sha: 'abc' })),
            await settled(git.deleteRemoteRef({ ref: 'refs/heads/issue-1', sha: undefined })),
          ],
          [FAILED, FAILED, FAILED],
        ),
    },
    {
      id: 'GCT-23',
      title:
        'createRemoteRef and deleteRemoteRef take the branch of a plan proof, and refuse one with a second folder',
      kind: 'valid',
      run: async ({ git, world }) => {
        const ref = 'refs/heads/zf-plan/issue-9/octo-w-1@20261201T100000Z';
        return outcome(
          [
            await settled(git.createRemoteRef({ ref, sha: world.base })),
            await settled(git.remoteRefs('refs/heads/zf-plan/*')),
            await settled(git.deleteRemoteRef({ ref, sha: undefined })),
            await settled(git.createRemoteRef({ ref: `${ref}/x`, sha: world.base })),
          ],
          [{ ok: 'created' }, { ok: [ref] }, { ok: 'deleted' }, FAILED],
        );
      },
    },
  ];
}

export function gitContractCases(): readonly GitContractCase[] {
  return [
    ...revCases(),
    ...parentCases(),
    ...diffCases(),
    ...mergeCases(),
    ...listCases(),
    ...readCases(),
    ...remoteCases(),
  ];
}
