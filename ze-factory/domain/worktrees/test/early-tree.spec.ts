import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { serialLock, valueOp } from '@better-effect/zf-model';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, scriptedExec } from '@better-effect/zf-testkit';
import { dropEarlyTree, earlyTreePathOf, makeEarlyTree } from '../src/early-tree.ts';
import type { EarlyTreeInput } from '../src/early-tree.ts';
import { CLONE_SCRIPT, CLONE_SHELL } from '../src/room-clone.ts';
import { MODULES_FILE } from '../src/room-reuse.ts';
import { scratchRootOf } from '../src/worktree-plan.ts';

const SHA = 'd'.repeat(40);
const FROM = '/main/.worktrees/green-7';
const RUN = 'octo/mbp/green-7@1';
const INSTANCE = 'inst-a';
const PLACE = { mainClone: '/main', worktreesFolder: '.worktrees', slot: 'octo/mbp/worker-1' };
const TO = earlyTreePathOf(PLACE, SHA);
const OLD = earlyTreePathOf(PLACE, 'b'.repeat(40));
const IGNORED = ['node_modules/', 'packages/core/node_modules/', 'packages/core/dist/', '.nx/'];
const INPUT: EarlyTreeInput = {
  ...PLACE,
  sha: SHA,
  from: FROM,
  runId: RUN,
  instance: INSTANCE,
  nxCacheFolder: '.nx/cache',
  runDir: '/main/runs/one/early',
  times: { stepMs: {}, attempts: 1 },
};
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function rigOf(
  patch: Parameters<typeof fakeGit>[0] = {},
  modules: { readonly own?: string; readonly from?: string } = {},
) {
  const git = fakeGit({ ignored: { [FROM]: IGNORED }, ...patch });
  const files = {
    ...memoryFolder({
      [`${FROM}/${MODULES_FILE}`]: modules.from ?? 'modules',
      [`${TO}/${MODULES_FILE}`]: modules.own ?? 'modules',
    }),
    list: () => valueOp([]),
  };
  return { git, files, exec: scriptedExec(), lock: serialLock() };
}

function commandsOf(rig: ReturnType<typeof rigOf>): readonly string[] {
  return rig.exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

function removedOf(rig: ReturnType<typeof rigOf>): readonly unknown[] {
  return rig.git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

const CLONED = `${CLONE_SHELL} ${CLONE_SCRIPT} ${FROM} ${TO} node_modules packages/core/node_modules`;
const BUILT = 'pnpm nx run-many -t build -p lint,core';

function removal(tree: string): string {
  return `/bin/rm -rf ${tree}/node_modules ${tree}.clone`;
}

describe('early tree: unit tests generated from this BDD description: Given a snapshot commit and the worktree of the session, When the runner makes a tree for the early gates, Then the tree is detached at the snapshot, marked, holds only a copy of the installed modules and the build of lint and core (ZEY-01), it lies outside the worktree and the scratch folder of the run, so no session can write to it (ZEY-02), a tree that an earlier start left is removed first and a tree of another runner is never touched (ZEY-03), no modules, other modules, a failed copy and a failed build give no tree (ZEY-04), a git that refuses gives no tree (ZEY-05), the removal takes the modules first and says when the tree stays (ZEY-06), and a real copy leaves the source as it was (ZEY-07)', () => {
  it('[ZEY-01] the tree is made at the snapshot and gets the modules and the build, with no install (valid)', async () => {
    const rig = rigOf();
    expect(valueOf(await run(makeEarlyTree(rig, INPUT)))).toBe(TO);
    const added = rig.git.calls.find((call) => call.method === 'addWorktree');
    expect(added?.args).toStrictEqual([{ kind: 'detached', path: TO, commitish: SHA }]);
    const marked = rig.git.calls.find((call) => call.method === 'markWorktree');
    expect(marked?.args).toStrictEqual([TO, RUN, INSTANCE]);
    expect(commandsOf(rig)).toStrictEqual([CLONED, BUILT]);
    expect(rig.exec.calls[0]).toMatchObject({ cwd: TO, heavy: true });
    expect(rig.exec.calls[1]).toMatchObject({ cwd: TO, env: { GH_TOKEN: undefined } });
  });

  it('[ZEY-02] the path is not in the worktree, not in the scratch folder of the run and not under a folder that the slot name could choose (valid, invalid)', () => {
    expect(TO.startsWith(`${FROM}/`)).toBe(false);
    expect(TO.startsWith(`${scratchRootOf('/main', '.worktrees', RUN)}/`)).toBe(false);
    const odd = earlyTreePathOf({ ...PLACE, slot: '../../green-7' }, SHA);
    expect(path.dirname(path.dirname(odd))).toBe('/main/.worktrees/scratch');
    expect(path.normalize(odd)).toBe(odd);
  });

  it('[ZEY-03] a left tree of this runner goes first, also one with no mark, and a tree of another runner stays and stops the start (valid, invalid)', async () => {
    const worktrees = [{ path: OLD, head: SHA, branch: undefined }];
    for (const instances of [{ [OLD]: INSTANCE }, {}]) {
      const rig = rigOf({ worktrees, instances });
      expect(valueOf(await run(makeEarlyTree(rig, INPUT)))).toBe(TO);
      expect(removedOf(rig)).toStrictEqual([[OLD, true]]);
      expect(commandsOf(rig)).toStrictEqual([removal(OLD), CLONED, BUILT]);
    }
    const foreign = rigOf({ worktrees, instances: { [OLD]: 'inst-b' } });
    expect(valueOf(await run(makeEarlyTree(foreign, INPUT)))).toBeUndefined();
    expect(removedOf(foreign)).toStrictEqual([]);
    expect(commandsOf(foreign)).toStrictEqual([]);
  });

  it('[ZEY-04] a source with no modules, other modules after the copy, a failed copy and a failed build give no tree (invalid)', async () => {
    const bare = rigOf({ ignored: { [FROM]: ['dist/', 'packages/core/node_modules/'] } });
    expect(valueOf(await run(makeEarlyTree(bare, INPUT)))).toBeUndefined();
    expect(commandsOf(bare)).toStrictEqual([]);
    const other = rigOf({}, { own: 'other' });
    expect(valueOf(await run(makeEarlyTree(other, INPUT)))).toBeUndefined();
    expect(commandsOf(other)).toStrictEqual([CLONED]);
    for (const failing of [CLONE_SHELL, 'pnpm']) {
      const rig = rigOf();
      const exec: Exec = (input) =>
        op<{ errors: ExecError }>('failing-exec')(async (ctx): Promise<ExecOutput> => {
          const output = await ctx.use(rig.exec(input));
          return input.command === failing ? { ...output, code: 1 } : output;
        });
      expect(valueOf(await run(makeEarlyTree({ ...rig, exec }, INPUT)))).toBeUndefined();
    }
  });

  it('[ZEY-05] a worktree list, an add and a mark that git refuses give no tree and no copy (exceptional)', async () => {
    for (const method of ['worktrees', 'addWorktree', 'markWorktree', 'ignored'] as const) {
      const rig = rigOf();
      rig.git.failNext(method, 'boom');
      expect(valueOf(await run(makeEarlyTree(rig, INPUT)))).toBeUndefined();
      expect(commandsOf(rig)).toStrictEqual([]);
    }
  });

  it('[ZEY-06] the removal takes the modules outside the git lock and then the tree, and a refused removal is told (valid, exceptional)', async () => {
    const rig = rigOf({ worktrees: [{ path: TO, head: SHA, branch: undefined }] });
    expect(valueOf(await run(dropEarlyTree(rig, TO)))).toBe(true);
    expect(commandsOf(rig)).toStrictEqual([removal(TO)]);
    expect(removedOf(rig)).toStrictEqual([[TO, true]]);
    rig.git.failNext('removeWorktree', 'busy');
    expect(valueOf(await run(dropEarlyTree(rig, TO)))).toBe(false);
  });

  it.runIf(process.platform === 'darwin')(
    '[ZEY-07] the real copy brings the modules of the root and of a package, brings no build output and leaves the source as it was (valid)',
    () => {
      const folder = mkdtempSync(path.join(tmpdir(), 'zf-early-tree-'));
      folders.push(folder);
      const from = path.join(folder, 'from');
      const to = path.join(folder, 'to');
      mkdirSync(path.join(from, 'node_modules/.bin'), { recursive: true });
      mkdirSync(path.join(from, 'packages/core/node_modules'), { recursive: true });
      mkdirSync(path.join(from, 'packages/core/dist'), { recursive: true });
      mkdirSync(path.join(to, 'packages/core'), { recursive: true });
      writeFileSync(path.join(from, 'node_modules/.bin/nx'), 'nx');
      writeFileSync(path.join(from, 'packages/core/node_modules/link'), 'link');
      writeFileSync(path.join(from, 'packages/core/dist/index.js'), 'built');
      execFileSync(CLONE_SHELL, [
        CLONE_SCRIPT,
        from,
        to,
        'node_modules',
        'packages/core/node_modules',
      ]);
      expect(readFileSync(path.join(to, 'node_modules/.bin/nx'), 'utf8')).toBe('nx');
      expect(readFileSync(path.join(to, 'packages/core/node_modules/link'), 'utf8')).toBe('link');
      expect(existsSync(path.join(to, 'packages/core/dist'))).toBe(false);
      writeFileSync(path.join(to, 'node_modules/.bin/nx'), 'changed');
      expect(readFileSync(path.join(from, 'node_modules/.bin/nx'), 'utf8')).toBe('nx');
    },
  );
});
