import { fakeGit } from './fake-git.ts';
import { OWN_BLOB } from './git-contract.ts';
import type { GitContractRig, GitContractWorld } from './git-contract.ts';

const CWD = '/fake/contract/main';

function shaOf(letter: string): string {
  return letter.repeat(40);
}

export function fakeGitContractWorld(): GitContractWorld {
  return {
    cwd: CWD,
    base: shaOf('1'),
    own: shaOf('2'),
    mainTip: shaOf('3'),
    merge: shaOf('4'),
    mergeTree: shaOf('5'),
  };
}

export function fakeGitContractRig(): GitContractRig {
  const world = fakeGitContractWorld();
  const { base, own, mainTip, merge, mergeTree, cwd } = world;
  const git = fakeGit({
    head: merge,
    heads: { [cwd]: merge },
    status: [],
    branches: { issue: { sha: merge, ownCommits: 2, checkedOutAt: undefined } },
    known: [base, own, mainTip, merge, mergeTree],
    parents: { [merge]: [own, mainTip], [own]: [base], [mainTip]: [base], [base]: [] },
    changedBy: {
      [`${base}..${own}`]: ['own.txt'],
      [`${own}..${merge}`]: ['main.txt'],
      [`${mergeTree}..${merge}`]: [],
    },
    mergeChecks: { [`${own}|${mainTip}`]: { kind: 'clean', tree: mergeTree } },
    commitLists: {
      [`${cwd}|${merge}|${base}|true`]: [own, mainTip],
      [`${cwd}|${merge}|${base}|false`]: [merge, mainTip, own],
    },
    ranges: { [`${cwd} ${base}..${merge}`]: 3 },
    files: { [`${merge}:own.txt`]: 'own\n' },
    mergeBases: { [`${cwd}|main`]: mainTip },
    remote: {
      [`${merge}:own.txt`]: OWN_BLOB,
      main: base,
      'claim/red-2': base,
      'claim/plan-1': base,
      'issue-1': own,
    },
  });
  return { git, world };
}
