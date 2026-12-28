import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { StateError, valueOp } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { RunFiles } from '@better-effect/zf-state';
import { scriptedExec, stopper } from '@better-effect/zf-testkit';
import { dropEmptyStubs } from '../src/hook-stubs.ts';
import { prepareWorktree } from '../src/prepare.ts';

const TREE = '/main/.worktrees/red-1';
const SCRIPTS = ['pre-commit', 'pre-push'];
const STUBS = ['h', 'husky.sh', 'pre-commit', 'pre-push', 'commit-msg', 'post-commit'];

function filesOf(scripts: readonly string[], stubs: readonly string[] = STUBS) {
  return memoryFolder(
    Object.fromEntries<string>([
      ...scripts.map((name) => [`${TREE}/.husky/${name}`, 'node hooks'] as const),
      ...stubs.map((name) => [`${TREE}/.husky/_/${name}`, 'stub'] as const),
    ]),
  );
}

async function stubsIn(files: RunFiles): Promise<readonly string[]> {
  return valueOf(await run(files.list(`${TREE}/.husky/_`)));
}

function failed(): StateError {
  return new StateError({ message: 'busy', file: TREE, problems: ['busy'] });
}

describe('hook stubs: unit tests generated from this BDD description: Given a worktree in which husky wrote a stub for each git hook, When the runner drops the empty stubs, Then each stub with no script of the repository goes, the stubs with a script and the helper files stay, a tree with no hook script or no stub loses nothing, a file that cannot be listed or removed stops nothing, and the prepare drops them only when the switch is on (ZHS-01 to ZHS-04)', () => {
  it('[ZHS-01] the stubs with no script go, and the stubs with a script and the helpers stay (valid)', async () => {
    const files = filesOf(SCRIPTS);
    const dropped = valueOf(await run(dropEmptyStubs(files, TREE)));
    expect(dropped).toStrictEqual(['commit-msg', 'post-commit']);
    expect(await stubsIn(files)).toStrictEqual(['h', 'husky.sh', 'pre-commit', 'pre-push']);
  });

  it('[ZHS-02] a tree with no hook script, and a tree with no stub, loses nothing (invalid)', async () => {
    const bare = filesOf([]);
    expect(valueOf(await run(dropEmptyStubs(bare, TREE)))).toStrictEqual([]);
    expect(await stubsIn(bare)).toStrictEqual(STUBS);
    expect(valueOf(await run(dropEmptyStubs(filesOf(SCRIPTS, []), TREE)))).toStrictEqual([]);
  });

  it('[ZHS-03] a folder that cannot be listed drops nothing, and a stub that cannot be removed does not stop the next one (exceptional)', async () => {
    const files = filesOf(SCRIPTS);
    const blind: RunFiles = {
      ...files,
      list: () =>
        op<{ errors: StateError }>('no-list')(async (ctx) => Promise.resolve(ctx.fail(failed()))),
    };
    expect(valueOf(await run(dropEmptyStubs(blind, TREE)))).toStrictEqual([]);
    const stuck: RunFiles = {
      ...files,
      remove: (path) =>
        path.endsWith('commit-msg')
          ? op<{ errors: StateError }>('no-remove')(async (ctx) =>
              Promise.resolve(ctx.fail(failed())),
            )
          : files.remove(path),
    };
    expect(valueOf(await run(dropEmptyStubs(stuck, TREE)))).toStrictEqual(['post-commit']);
  });

  it('[ZHS-04] the prepare drops the empty stubs when the switch is on, and keeps them when it is off (valid, invalid)', async () => {
    for (const [dropEmptyHooks, left] of [
      [true, 4],
      [false, 6],
      [undefined, 6],
    ] as const) {
      const files = filesOf(SCRIPTS);
      const done = await run(
        prepareWorktree(scriptedExec(), files, {
          git: { status: () => valueOp([]) },
          worktree: TREE,
          mainClone: '/main',
          nxCacheFolder: '.nx/cache',
          runDir: '/main/runs/r1',
          signal: stopper().signal,
          times: { stepMs: {}, attempts: 1, dropEmptyHooks },
        }),
      );
      expect(valueOf(done).kind).toBe('ready');
      expect(await stubsIn(files)).toHaveLength(left);
    }
  });
});
