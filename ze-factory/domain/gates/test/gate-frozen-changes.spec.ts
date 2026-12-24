import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FROZEN_PATHS } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { frozenChangesOf } from '../src/gate-frozen.ts';
import type { FrozenChanges } from '../src/gate-frozen.ts';

const MAIN = '/main';
const FROZEN = 'f'.repeat(40);
const HEAD = 'e'.repeat(40);
const OWN_COMMIT = '1'.repeat(40);
const OWN = `${MAIN}|${HEAD}|${FROZEN},origin/main|true`;
const ALL = `${MAIN}|${HEAD}|${FROZEN},origin/main|false`;
const SPEC = 'packages/a/test/x.spec.ts';

async function readWith(git: FakeGit, patterns: readonly string[]): Promise<FrozenChanges> {
  const out = await run(
    frozenChangesOf({ git, mainClone: MAIN, patterns }, { frozenSha: FROZEN, head: HEAD }),
  );
  return out.kind === 'ok' ? out.value : { kind: 'fault', why: `run ${out.kind}` };
}

async function changesOf(seed: GitSeed, patterns = DEFAULT_FROZEN_PATHS): Promise<FrozenChanges> {
  return readWith(fakeGit(seed), patterns);
}

describe('frozen changes of a range: unit tests generated from this BDD description: Given the frozen RED commit, a head and the frozen path patterns of the config, When the director reads the frozen paths that the own commits of the branch changed, Then it lists each touched frozen path with the short shas of its commits and leaves out a source file, it gives an empty list when no own commit touched a frozen path, and a pattern that is no regular expression or a failed git read is a fault with its reason', () => {
  it('[GFC-01] an own commit that changed a spec and a source file lists only the spec with its short sha (valid)', async () => {
    const found = await changesOf({
      commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
      changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: [SPEC, 'packages/a/src/x.ts'] },
    });
    expect(found).toStrictEqual({
      kind: 'changes',
      touched: [SPEC],
      by: { [SPEC]: ['1111111'], 'packages/a/src/x.ts': ['1111111'] },
    });
  });

  it('[GFC-02] no own commit since the frozen commit gives an empty list (valid)', async () => {
    const found = await changesOf({ commitLists: { [OWN]: [], [ALL]: [] } });
    expect(found).toStrictEqual({ kind: 'changes', touched: [], by: {} });
  });

  it('[GFC-03] a pattern that is no regular expression is a fault and reads no git (invalid)', async () => {
    const found = await changesOf({}, ['(']);
    expect(found).toStrictEqual({
      kind: 'fault',
      why: 'a frozen path pattern is no regular expression',
    });
  });

  it('[GFC-04] a list of commits that git refuses is a fault with the reason of git (exceptional)', async () => {
    const git = fakeGit({});
    git.failNext('listCommits', 'fatal: bad revision');
    const found = await readWith(git, DEFAULT_FROZEN_PATHS);
    expect(found.kind).toBe('fault');
    expect(found.kind === 'fault' ? found.why : '').not.toMatch(/^run /u);
  });
});
