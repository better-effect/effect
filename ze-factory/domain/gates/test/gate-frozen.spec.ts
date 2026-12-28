import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { MAIN_SHA, gate, setup, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const FROZEN = 'f'.repeat(40);
const SPEC = 'tools/test/x.spec.ts';
const CHANGED = [SPEC, 'tools/test/y.spec.ts', 'docs/login.feature.md', 'src/a.ts'];
const base = setup();
const OWN = `${SAMPLE_MAIN_CLONE}|${FAKE_SHA}|${FROZEN},origin/main|true`;
const ALL = `${SAMPLE_MAIN_CLONE}|${FAKE_SHA}|${FROZEN},origin/main|false`;
const OWN_COMMIT = '1'.repeat(40);
const MERGE = '2'.repeat(40);
const FIRST_PARENT = '3'.repeat(40);
const SECOND_PARENT = '4'.repeat(40);
const MERGED_TREE = '5'.repeat(40);
const HAND_TREE = '6'.repeat(40);

function frozenRun(git: NonNullable<Setup['git']>): Setup {
  return { input: { frozenSha: FROZEN }, git: { changed: CHANGED, ...git } };
}

function mergeGit(patch: NonNullable<Setup['git']>): NonNullable<Setup['git']> {
  return {
    commitLists: { [OWN]: [], [ALL]: [MERGE] },
    parents: { [MERGE]: [FIRST_PARENT, SECOND_PARENT] },
    ...patch,
  };
}

describe('the frozen-paths gate: unit tests generated from this BDD description: Given a GREEN head, the frozen RED commit and a merge of main in between, When the gate looks for a change of a frozen path, Then only the changes of the own commits of GREEN count (GFP-01), a clean merge of main that changed a frozen file which RED also changed is no violation (GFP-02), a merge that was resolved by hand outside its conflicts counts (GFP-06, GFP-07), the patterns come from the config and a feature file is frozen (GFP-04, GFP-09), no frozen sha means no git read (GFP-03), and a bad pattern or a failed git read is a fault of the runner (GFP-05, GFP-08), the parents of a merge come from the parents member and a merge of three parents is a fault (GFP-10, GFP-11), a change that GREEN undid is no violation (GFP-20), and the text of the RED commit is no undo when it drops a change of main (GFP-21)', () => {
  it('[GFP-01] a GREEN own commit that changes a spec is a follow-up that names the spec and keeps the lines of main (invalid)', async () => {
    const { result } = await gate(
      frozenRun({
        commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
        changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: [SPEC, 'src/a.ts'] },
      }),
    );
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'frozen-paths',
      findings: [
        {
          what: `GREEN changed frozen paths in commits since the RED commit fffffff: ${SPEC} (1111111). The short shas are the commits that changed each path. Undo each change that your own commits made to them, and keep every line that came from main: a file with the text of the RED commit plus the changes of main passes this gate, although old commits touched it. A commit that another person made is not yours to undo: dispute the file. When a test is wrong, dispute it (ai-sdlc/responsibilities/green/dispute-a-frozen-test.md) and do not edit it.`,
          logs: [],
          exit: undefined,
        },
      ],
    });
  });

  it('[GFP-02] RED changed line 1 of a spec, main changed line 8, GREEN merged main cleanly: the spec is in both diffs but GREEN changed nothing, so it passes (valid)', async () => {
    const { result } = await gate(
      frozenRun(
        mergeGit({
          changed: [SPEC],
          changedBy: { [`${MERGED_TREE}..${MERGE}`]: [] },
          mergeChecks: {
            [`${FIRST_PARENT}|${SECOND_PARENT}`]: { kind: 'clean', tree: MERGED_TREE },
          },
        }),
      ),
    );
    expect(result.kind).toBe('pass');
  });

  it('[GFP-03] no frozen sha means no check and no git read (exceptional)', async () => {
    const { result, s } = await gate({ git: { changed: [SPEC] } });
    expect(result.kind).toBe('pass');
    expect(s.git.calls.map((call) => call.method)).not.toContain('changedFiles');
    expect(s.git.calls.map((call) => call.method)).not.toContain('listCommits');
  });

  it('[GFP-04] the frozen patterns come from the config: a source file is no violation, and a pattern of the config is one (valid)', async () => {
    const git = {
      commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
      changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: ['src/a.ts'] },
    };
    const source = await gate(frozenRun(git));
    expect(source.result.kind).toBe('pass');
    const config = await gate({
      input: { frozenSha: FROZEN, commands: { ...base.input.commands, frozenPaths: ['^src/'] } },
      git: { changed: CHANGED, ...git },
    });
    expect(config.result).toMatchObject({ kind: 'follow-up', gate: 'frozen-paths' });
  });

  it('[GFP-05] a pattern that is no regular expression, and a failed git read, are runner faults (exceptional)', async () => {
    const pattern = await gate({
      input: { frozenSha: FROZEN, commands: { ...base.input.commands, frozenPaths: ['('] } },
    });
    expect(pattern.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: frozen-paths: a frozen path pattern is no regular expression',
    });
    const read = await gate({
      ...frozenRun({ commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] } }),
      tweak: (git) => {
        git.failNext('changedFiles', 'fatal: bad object', 'git diff failed');
        return git;
      },
    });
    expect(read.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: frozen-paths: git diff failed',
    });
  });

  it('[GFP-06] a merge of main that GREEN resolved by hand outside the conflicts, and that changed a spec, is a violation (invalid)', async () => {
    const { result } = await gate(
      frozenRun(
        mergeGit({
          mergeChecks: { [`${FIRST_PARENT}|${SECOND_PARENT}`]: { kind: 'clean', tree: HAND_TREE } },
          changedBy: { [`${HAND_TREE}..${MERGE}`]: [SPEC] },
        }),
      ),
    );
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'frozen-paths' });
    expect(whyOf(result)).toContain(SPEC);
  });

  it('[GFP-07] a merge whose conflict was in the spec is resolved in the spec without a violation, and a hand change of another frozen file is one (valid, invalid)', async () => {
    const conflict = {
      [`${FIRST_PARENT}|${SECOND_PARENT}`]: {
        kind: 'conflict' as const,
        tree: HAND_TREE,
        files: [SPEC],
      },
    };
    const resolved = await gate(
      frozenRun(
        mergeGit({ mergeChecks: conflict, changedBy: { [`${HAND_TREE}..${MERGE}`]: [SPEC] } }),
      ),
    );
    expect(resolved.result.kind).toBe('pass');
    const other = 'tools/test/y.spec.ts';
    const foreign = await gate(
      frozenRun(
        mergeGit({
          mergeChecks: conflict,
          changedBy: { [`${HAND_TREE}..${MERGE}`]: [SPEC, other] },
        }),
      ),
    );
    expect(whyOf(foreign.result)).toContain(other);
    expect(whyOf(foreign.result)).not.toContain(`${SPEC},`);
  });

  it('[GFP-10] the gate reads the parents of a merge through the parents member and never asks for a tree by name (valid)', async () => {
    const { result, s } = await gate(
      frozenRun(
        mergeGit({
          mergeChecks: {
            [`${FIRST_PARENT}|${SECOND_PARENT}`]: { kind: 'clean', tree: MERGED_TREE },
          },
          changedBy: { [`${MERGED_TREE}..${MERGE}`]: [] },
        }),
      ),
    );
    expect(result.kind).toBe('pass');
    const calls = s.git.calls;
    expect(
      calls.filter((call) => call.method === 'parentsOf').map((call) => call.args[1]),
    ).toStrictEqual([MERGE]);
    expect(calls.filter((call) => call.method === 'revParse')).toStrictEqual([]);
  });

  it('[GFP-11] a merge whose parents cannot be read, and a merge with more than two parents, are runner faults (exceptional)', async () => {
    const unread = await gate({
      ...frozenRun(mergeGit({})),
      tweak: (git) => {
        git.failNext('parentsOf', 'fatal: bad object', 'git rev-list failed');
        return git;
      },
    });
    expect(unread.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: frozen-paths: git rev-list failed',
    });
    const octopus = await gate(
      frozenRun(mergeGit({ parents: { [MERGE]: [FIRST_PARENT, SECOND_PARENT, HAND_TREE] } })),
    );
    expect(octopus.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: frozen-paths: the merge ${MERGE} has 3 parents; the frozen check reads merges of two parents`,
    });
  });

  it('[GFP-09] a feature file is a frozen path by the default patterns (invalid)', async () => {
    const { result } = await gate(
      frozenRun({
        commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
        changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: ['docs/login.feature.md'] },
      }),
    );
    expect(whyOf(result)).toContain('docs/login.feature.md');
  });

  it('[GFP-08] a list of own commits that cannot be read is a runner fault, and more than 200 commits is one too (exceptional)', async () => {
    const read = await gate({
      ...frozenRun({}),
      tweak: (git) => {
        git.failNext('listCommits', 'fatal: bad revision', 'git log failed');
        return git;
      },
    });
    expect(read.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: frozen-paths: git log failed',
    });
    const many = Array.from({ length: 201 }, (_, at) => String(at).padStart(40, '0'));
    const long = await gate(frozenRun({ commitLists: { [OWN]: many, [ALL]: many } }));
    expect(long.result.kind).toBe('failed');
    expect(long.result.kind === 'failed' ? long.result.cause : '').toContain('frozen-paths');
  });

  it('[GFP-12] the follow-up names the short sha of each commit that changed a frozen path, for own commits and for a merge resolved by hand, so a commit of another person is seen (invalid)', async () => {
    const second = '7'.repeat(40);
    const own = await gate(
      frozenRun({
        commitLists: { [OWN]: [OWN_COMMIT, second], [ALL]: [OWN_COMMIT, second] },
        changedBy: {
          [`${OWN_COMMIT}^..${OWN_COMMIT}`]: [SPEC],
          [`${second}^..${second}`]: [SPEC, 'src/a.ts'],
        },
      }),
    );
    expect(whyOf(own.result)).toContain(`${SPEC} (1111111, 7777777)`);
    const hand = await gate(
      frozenRun(
        mergeGit({
          mergeChecks: { [`${FIRST_PARENT}|${SECOND_PARENT}`]: { kind: 'clean', tree: HAND_TREE } },
          changedBy: { [`${HAND_TREE}..${MERGE}`]: [SPEC] },
        }),
      ),
    );
    expect(whyOf(hand.result)).toContain(`${SPEC} (2222222)`);
    expect(whyOf(hand.result)).toContain('A commit that another person made is not yours to undo');
  });

  it('[GFP-20] a spec that one commit changed and a later commit put back passes, also with main merged in between (valid)', async () => {
    const { result } = await gate(
      frozenRun({
        commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
        changed: ['src/a.ts'],
        changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: [SPEC] },
      }),
    );
    expect(result.kind).toBe('pass');
  });

  it('[GFP-21] a spec that differs from the RED commit plus main, or that both sides changed in one place, stays a violation, and so does a compare that git refuses (invalid, exceptional)', async () => {
    const own = {
      commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
      changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: [SPEC], [`${HAND_TREE}..${FAKE_SHA}`]: [] },
    };
    const conflict = { kind: 'conflict', tree: HAND_TREE, files: [SPEC] } as const;
    for (const setupOf of [
      frozenRun({ ...own, changed: [SPEC] }),
      frozenRun({ ...own, mergeChecks: { [`${FROZEN}|${MAIN_SHA}`]: conflict } }),
      {
        ...frozenRun({ ...own, changed: [] }),
        tweak: (git: FakeGit) => {
          git.failNext('mergeBase', 'fatal: bad object', 'no base');
          return git;
        },
      },
    ]) {
      expect((await gate(setupOf)).result).toMatchObject({
        kind: 'follow-up',
        gate: 'frozen-paths',
      });
    }
  });
});
