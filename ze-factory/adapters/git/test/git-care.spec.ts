import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
import { MAINTAIN_LIMIT_MS } from '../src/git-care.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const LATER = Date.UTC(2100, 0, 1);

interface World {
  readonly main: string;
  readonly seen: ExecInput[];
  readonly portOf: (over?: { readonly exec?: Exec }) => ReturnType<typeof gitPort>;
  readonly branches: () => readonly string[];
}

function worldOf(lab: Lab): World {
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'base\n', 'first');
  const seen: ExecInput[] = [];
  return {
    main,
    seen,
    portOf: (over = {}) =>
      gitPort({
        mainClone: main,
        exec: realExec(lab.env, seen),
        env: lab.env,
        defaultBranch: 'trunk',
        ...over,
      }),
    branches: () =>
      sh(lab, main, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n'),
  };
}

async function removed(
  port: ReturnType<typeof gitPort>,
  patterns: readonly string[],
  over: {
    readonly before?: number;
    readonly mergedInto?: string;
    readonly keep?: readonly string[];
  } = {},
) {
  const done = await run(
    port.removeMergedBranches({ patterns, mergedInto: 'main', before: LATER, keep: [], ...over }),
  );
  return done.kind === 'ok' ? done.value.map(({ branch }) => branch) : done.kind;
}

describe('git care of the main clone: unit tests generated from this BDD description: Given a main clone with local branches, When the runner removes the merged branches of its patterns, Then only a branch that matches, has no commit of its own, is older than the time and is not checked out goes (ZGK-01), main, master, the default branch and a young branch stay (ZGK-02), no pattern, a pattern or a ref with a dash and an unknown ref delete nothing (ZGK-03), a branch that moves between the read and the delete keeps all branches (ZGK-04), and the maintenance writes the commit graph, keeps a commit that no ref names and has a limit of its own (ZGK-05), and a branch of the keep list stays and a deleted one can be restored from its tip (ZGK-06)', () => {
  const held: { lab: Lab | undefined } = { lab: undefined };
  const labNow = (): Lab => {
    held.lab ??= makeLab();
    return held.lab;
  };
  it(
    '[ZGK-5313] history reports a removal and surviving test at the pinned tree only (valid)',
    async () => {
      const lab = labNow();
      const { main, portOf } = worldOf(lab);
      mkdirSync(path.join(main, 'lib/src'), { recursive: true });
      commit(lab, main, 'lib/src/api.ts', 'export const priorName = 1;\n', 'original');
      commit(lab, main, 'api.spec.ts', "it('priorName', () => {});\n", 'test');
      const removal = commit(lab, main, 'lib/src/api.ts', 'export const nextName = 1;\n', 'rename');
      commit(lab, main, 'api.spec.ts', "it('nextName', () => {});\n", 'fix');
      const git = portOf();
      const since = '2020-01-01T00:00:00Z';
      const result = await run(git.testHistory(removal, since));
      expect(result.kind).toBe('ok');
      if (result.kind === 'ok') {
        expect(result.value.patch).toContain(`commit ${removal}`);
        expect(result.value.patch).toContain('-export const priorName');
        expect(result.value.lines).toContain("api.spec.ts:1:it('priorName'");
        expect(result.value.lines).not.toContain("it('nextName'");
      }
      expect((await run(git.testHistory('--all', since))).kind).toBe('failure');
      expect(sh(lab, main, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  beforeEach(() => {
    held.lab = makeLab();
  });
  afterEach(() => {
    dropLab(labNow());
  });

  it(
    '[ZGK-01] a merged branch of a pattern goes; one with a commit, one that a worktree has and one of another name stay (valid)',
    async () => {
      const lab = labNow();
      const world = worldOf(lab);
      for (const name of ['issue-1', 'issue-2', 'issue-3', 'other', 'agent-x']) {
        sh(lab, world.main, 'branch', name);
      }
      sh(lab, world.main, 'checkout', '-q', 'issue-2');
      commit(lab, world.main, 'o.txt', 'o\n', 'own work');
      sh(lab, world.main, 'checkout', '-q', 'main');
      sh(lab, world.main, 'worktree', 'add', '-q', path.join(lab.root, 'a tree'), 'issue-3');
      expect(await removed(world.portOf(), ['issue-*', 'agent-*'])).toStrictEqual([
        'agent-x',
        'issue-1',
      ]);
      expect(world.branches()).toStrictEqual(['issue-2', 'issue-3', 'main', 'other']);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGK-02] main, master, the default branch and a branch whose last commit is not old enough stay (invalid)',
    async () => {
      const lab = labNow();
      const world = worldOf(lab);
      for (const name of ['master', 'trunk', 'issue-1']) sh(lab, world.main, 'branch', name);
      sh(lab, world.main, 'checkout', '-q', '--detach');
      const port = world.portOf();
      expect(await removed(port, ['*'], { before: Date.UTC(2001, 0, 1) })).toStrictEqual([]);
      expect(await removed(port, ['*'])).toStrictEqual(['issue-1']);
      expect(world.branches()).toStrictEqual(['main', 'master', 'trunk']);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGK-03] no pattern gives nothing, and a word with a dash or an unknown ref fails; no branch goes (invalid)',
    async () => {
      const lab = labNow();
      const world = worldOf(lab);
      sh(lab, world.main, 'branch', 'issue-1');
      const port = world.portOf();
      expect(await removed(port, [])).toStrictEqual([]);
      expect(world.seen).toStrictEqual([]);
      expect(await removed(port, ['--all'])).toBe('failure');
      expect(await removed(port, ['issue-*'], { mergedInto: '--all' })).toBe('failure');
      expect(await removed(port, ['issue-*'], { mergedInto: 'no-such-ref' })).toBe('failure');
      expect(world.branches()).toStrictEqual(['issue-1', 'main']);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGK-04] a branch that gets a commit after the read makes the delete fail, and every branch stays (exceptional)',
    async () => {
      const lab = labNow();
      const world = worldOf(lab);
      sh(lab, world.main, 'branch', 'issue-1');
      sh(lab, world.main, 'branch', 'issue-2');
      const real = realExec(lab.env);
      const exec: Exec = (input) =>
        op<{ errors: ExecError }>('moving-exec')(async (ctx) => {
          if (input.args.includes('update-ref')) {
            sh(lab, world.main, 'checkout', '-q', 'issue-2');
            commit(lab, world.main, 'late.txt', 'late\n', 'late work');
            sh(lab, world.main, 'checkout', '-q', 'main');
          }
          return ctx.use(real(input));
        });
      expect(await removed(world.portOf({ exec }), ['issue-*'])).toBe('failure');
      expect(world.branches()).toStrictEqual(['issue-1', 'issue-2', 'main']);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGK-05] the maintenance writes the commit graph, keeps a commit that no ref names, and asks for its own limit (valid)',
    async () => {
      const lab = labNow();
      const world = worldOf(lab);
      sh(lab, world.main, 'checkout', '-q', '--detach');
      const lost = commit(lab, world.main, 'l.txt', 'l\n', 'no ref names this');
      sh(lab, world.main, 'checkout', '-q', 'main');
      const done = await run(world.portOf().maintain());
      expect(done.kind).toBe('ok');
      expect(sh(lab, world.main, 'commit-graph', 'verify')).toBe('');
      expect(sh(lab, world.main, 'cat-file', '-t', lost)).toBe('commit');
      const call = world.seen.find((each) => each.args.includes('maintenance'));
      expect(call?.timeout).toBe(MAINTAIN_LIMIT_MS);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGK-06] a branch of the keep list stays, and each deleted branch comes back with the tip that restores it (valid)',
    async () => {
      const lab = labNow();
      const world = worldOf(lab);
      sh(lab, world.main, 'branch', 'issue-1');
      sh(lab, world.main, 'branch', 'issue-2');
      const sha = sh(lab, world.main, 'rev-parse', 'issue-2');
      const done = await run(
        world.portOf().removeMergedBranches({
          patterns: ['issue-*'],
          mergedInto: 'main',
          before: LATER,
          keep: ['issue-1'],
        }),
      );
      expect(done).toMatchObject({ kind: 'ok', value: [{ branch: 'issue-2', sha }] });
      expect(world.branches()).toStrictEqual(['issue-1', 'main']);
      sh(lab, world.main, 'branch', 'issue-2', sha);
      expect(world.branches()).toStrictEqual(['issue-1', 'issue-2', 'main']);
    },
    LAB_TEST_MS,
  );
});
