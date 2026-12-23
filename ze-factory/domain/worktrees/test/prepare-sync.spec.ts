import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { scriptedExec, stopper } from '@better-effect/zf-testkit';
import { HOOK_FILE, prepareWorktree } from '../src/prepare.ts';

const WORKTREE = '/main/.worktrees/red-3124';
const RUN_DIR = '/main/scratch/run';
const ALL = {
  worktree: WORKTREE,
  mainClone: '/main',
  nxCacheFolder: '.nx/cache',
  runDir: RUN_DIR,
  times: { stepMs: {}, attempts: 3 },
};
const HOOKED = { [`${WORKTREE}/${HOOK_FILE}`]: 'hook' };
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const LOCK_ONLY = 'pnpm install --lockfile-only --offline --ignore-scripts';
const BUILD_LINT = 'pnpm nx run-many -t build -p lint';
const BUILD_CORE = 'pnpm nx run-many -t build -p core';
const SYNC = 'pnpm nx sync';
const NO_IMPORTER = 'Error: ERR_PNPM_PACKAGE_MANAGER_NO_IMPORTER';
const OUT_OF_SYNC =
  ' NX   The workspace is out of sync\n\n[@nx/js:typescript-sync]: Some TypeScript configuration files are missing project references\nTo sync the workspace: - Run `nx sync`';
const TSCONFIG_LINES = [' M tsconfig.json', ' M packages/tools/plan-shape/tsconfig.lib.json'];

function statusReads(answers: readonly (readonly string[])[]): Pick<GitPort, 'status'> {
  const queue = [...answers];
  const status = (): Op<readonly string[], GitError> =>
    op<{ errors: GitError }>('status-reads')(async () => Promise.resolve(queue.shift() ?? []));
  return { status };
}

function words(exec: { readonly calls: readonly { command: string; args: readonly string[] }[] }) {
  return exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

describe('prepare repair of the workspace sync: unit tests generated from this BDD description: Given a worktree whose branch adds a package so that the tsconfig files miss a project reference, When prepareWorktree runs, Then an nx step that fails with the text that the workspace is out of sync gets one pnpm nx sync and one more run of the step, and the later steps go on (PSR-01), the tsconfig files that the sync changed are no change that fails the dirty check, also next to a repaired lockfile (PSR-02, PSR-10), a sync that fails and a step that fails again after the sync end the prepare as failed with the step named and no loop (PSR-03, PSR-04), the same text in a step that is no nx command is no repair (PSR-05), a second out-of-sync step of the same prepare gets no second sync (PSR-06), any other changed tracked file still fails the dirty check, and so do tsconfig files when no sync ran (PSR-07), a stop during the sync ends the run as stopped (PSR-08), and the sync command runs in the worktree as an argument array with the environment of the prepare steps and its own time limit (PSR-09)', () => {
  it('[PSR-01] build-lint fails as out of sync: pnpm nx sync runs once, build-lint runs again and passes, and the other steps follow (valid)', async () => {
    const exec = scriptedExec({ [BUILD_LINT]: [1, 0] }, { stdout: { [BUILD_LINT]: OUT_OF_SYNC } });
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect(words(exec).slice(0, 4)).toStrictEqual([INSTALL, BUILD_LINT, SYNC, BUILD_LINT]);
    expect(exec.calls).toHaveLength(7);
    expect(out.kind).toBe('ready');
    const log = files.texts.get(`${RUN_DIR}/logs/prepare-2.log`) ?? '';
    expect(log).toContain('=== build-lint attempt 1 exit 1');
    expect(log).toContain('=== nx-sync attempt 1 (sync repair) exit 0');
    expect(log).toContain('=== build-lint attempt 2 (sync repair) exit 0');
  });

  it('[PSR-02] the tsconfig files that the sync changed are no failure of the dirty check, also when the tree held another change before (valid)', async () => {
    const exec = scriptedExec({ [BUILD_LINT]: [1, 0] }, { stdout: { [BUILD_LINT]: OUT_OF_SYNC } });
    const git = statusReads([[' M model.txt'], [' M model.txt', ...TSCONFIG_LINES]]);
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, git, signal: stopper().signal }),
      ),
    );
    expect(out.kind).toBe('ready');
  });

  it('[PSR-03] a sync that fails ends the prepare as failed with the step named, and the step is not run again (invalid)', async () => {
    const exec = scriptedExec(
      { [BUILD_LINT]: [1], [SYNC]: [1] },
      { stdout: { [BUILD_LINT]: OUT_OF_SYNC } },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out).toStrictEqual({
      kind: 'failed',
      cause: `prepare-failed: ${BUILD_LINT}`,
      log: `${RUN_DIR}/logs/prepare-2.log`,
    });
    expect(words(exec)).toStrictEqual([INSTALL, BUILD_LINT, SYNC]);
  });

  it('[PSR-04] a step that fails again after the sync ends the prepare as failed and the sync runs once, not in a loop (invalid)', async () => {
    const exec = scriptedExec(
      { [BUILD_LINT]: [1, 1, 1, 1] },
      { stdout: { [BUILD_LINT]: OUT_OF_SYNC } },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out).toMatchObject({ kind: 'failed', cause: `prepare-failed: ${BUILD_LINT}` });
    expect(words(exec)).toStrictEqual([INSTALL, BUILD_LINT, SYNC, BUILD_LINT]);
  });

  it('[PSR-05] the out-of-sync text in a step that is no nx command is no reason for a sync, and a step that exits 0 with the text is no failure (exceptional)', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 1, 1] }, { stdout: { [INSTALL]: OUT_OF_SYNC } });
    const failed = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(failed.kind).toBe('failed');
    expect(words(exec)).toStrictEqual([INSTALL, INSTALL, INSTALL]);
    const quiet = scriptedExec({}, { stdout: { [BUILD_LINT]: OUT_OF_SYNC } });
    const passed = valueOf(
      await run(prepareWorktree(quiet, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(passed.kind).toBe('ready');
    expect(words(quiet).includes(SYNC)).toBe(false);
  });

  it('[PSR-06] a second out-of-sync step of the same prepare gets no second sync and is retried as before (exceptional)', async () => {
    const exec = scriptedExec(
      { [BUILD_LINT]: [1, 0], [BUILD_CORE]: [1, 1, 1] },
      { stdout: { [BUILD_LINT]: OUT_OF_SYNC, [BUILD_CORE]: OUT_OF_SYNC } },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out).toMatchObject({ kind: 'failed', cause: `prepare-failed: ${BUILD_CORE}` });
    expect(words(exec)).toStrictEqual([
      INSTALL,
      BUILD_LINT,
      SYNC,
      BUILD_LINT,
      BUILD_CORE,
      BUILD_CORE,
      BUILD_CORE,
    ]);
  });

  it('[PSR-07] after a sync another changed tracked file still fails the dirty check, and tsconfig files that changed with no sync fail it too (invalid)', async () => {
    const synced = scriptedExec(
      { [BUILD_LINT]: [1, 0] },
      { stdout: { [BUILD_LINT]: OUT_OF_SYNC } },
    );
    const other = valueOf(
      await run(
        prepareWorktree(synced, memoryFolder(HOOKED), {
          ...ALL,
          git: statusReads([[], [...TSCONFIG_LINES, ' M a.txt']]),
          signal: stopper().signal,
        }),
      ),
    );
    expect(other).toMatchObject({
      kind: 'failed',
      cause: 'prepare-failed: prepare changed tracked files (a.txt)',
    });
    const plain = valueOf(
      await run(
        prepareWorktree(scriptedExec(), memoryFolder(HOOKED), {
          ...ALL,
          git: statusReads([[], TSCONFIG_LINES]),
          signal: stopper().signal,
        }),
      ),
    );
    expect(plain).toMatchObject({
      kind: 'failed',
      cause:
        'prepare-failed: prepare changed tracked files (tsconfig.json, packages/tools/plan-shape/tsconfig.lib.json)',
    });
  });

  it('[PSR-08] a stop during the sync ends the run as stopped and the step does not run again (exceptional)', async () => {
    const controller = stopper();
    const exec = scriptedExec(
      { [BUILD_LINT]: [1] },
      {
        stdout: { [BUILD_LINT]: OUT_OF_SYNC },
        onCall: (_input, index) => {
          if (index === 2) controller.abort();
        },
      },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: controller.signal })),
    );
    expect(out.kind).toBe('stopped');
    expect(words(exec)).toStrictEqual([INSTALL, BUILD_LINT, SYNC]);
  });

  it('[PSR-09] the sync command is an argument array with the worktree as folder, the prepare environment and its own limit, which the step times may change (valid)', async () => {
    const exec = scriptedExec({ [BUILD_LINT]: [1, 0] }, { stdout: { [BUILD_LINT]: OUT_OF_SYNC } });
    await run(
      prepareWorktree(exec, memoryFolder(HOOKED), {
        ...ALL,
        times: { stepMs: { 'nx-sync': 4321 }, attempts: 3 },
        signal: stopper().signal,
      }),
    );
    const call = exec.calls[2];
    expect(call?.command).toBe('pnpm');
    expect(call?.args).toStrictEqual(['nx', 'sync']);
    expect(call?.cwd).toBe(WORKTREE);
    expect(call?.env).toMatchObject({ NX_DAEMON: 'false', NX_CACHE_DIRECTORY: '/main/.nx/cache' });
    expect(call?.env?.['GH_TOKEN']).toBeUndefined();
    expect(call?.timeout).toBe(4321);
    const plain = scriptedExec({ [BUILD_LINT]: [1, 0] }, { stdout: { [BUILD_LINT]: OUT_OF_SYNC } });
    await run(prepareWorktree(plain, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }));
    expect(plain.calls[2]?.timeout).toBe(300_000);
  });

  it('[PSR-10] a lockfile repair and a sync repair in one prepare both leave their files uncommitted and exempt, and each repair runs once (valid)', async () => {
    const exec = scriptedExec(
      { [INSTALL]: [1, 0], [BUILD_LINT]: [1, 0] },
      { stdout: { [INSTALL]: NO_IMPORTER, [BUILD_LINT]: OUT_OF_SYNC } },
    );
    const git = statusReads([[], [' M pnpm-lock.yaml', ...TSCONFIG_LINES]]);
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, git, signal: stopper().signal }),
      ),
    );
    expect(out.kind).toBe('ready');
    expect(words(exec).slice(0, 6)).toStrictEqual([
      INSTALL,
      LOCK_ONLY,
      INSTALL,
      BUILD_LINT,
      SYNC,
      BUILD_LINT,
    ]);
  });
});
