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
  times: { stepMs: {}, attempts: 3, waitsMs: [] },
};
const HOOKED = { [`${WORKTREE}/${HOOK_FILE}`]: 'hook' };
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const REPAIR = 'pnpm install --lockfile-only --offline --ignore-scripts';
const BUILD_LINT = 'pnpm nx run-many -t build -p lint,core';
const NO_IMPORTER =
  'Error: ERR_PNPM_PACKAGE_MANAGER_NO_IMPORTER\n  pnpm-lock.yaml has no importers["packages/tools/plan-shape"] entry.';
const OUTDATED =
  'Error: ERR_PNPM_OUTDATED_LOCKFILE\n  pnpm-lock.yaml is not up to date with package.json.';
const REPAIRED_LINE = ' M pnpm-lock.yaml';

function statusReads(answers: readonly (readonly string[])[]): Pick<GitPort, 'status'> {
  const queue = [...answers];
  const status = (): Op<readonly string[], GitError> =>
    op<{ errors: GitError }>('status-reads')(async () => Promise.resolve(queue.shift() ?? []));
  return { status };
}

function words(exec: { readonly calls: readonly { command: string; args: readonly string[] }[] }) {
  return exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

describe('prepare repair of the lockfile: unit tests generated from this BDD description: Given a worktree whose branch holds a manifest that the lockfile does not match, When prepareWorktree runs, Then an install that fails with ERR_PNPM_PACKAGE_MANAGER_NO_IMPORTER or ERR_PNPM_OUTDATED_LOCKFILE gets one lockfile-only offline run and one more install, and the later steps go on (ADPR-28, ADPR-29), the repaired lockfile is no change that fails the dirty check, while any other tracked change still fails it (ADPR-30, ADPR-31), a failed repair and a second failed install end the prepare as failed with no loop (ADPR-32, ADPR-33), another install error, the same text in another step and a plain failure are not repaired (ADPR-34, ADPR-35), a stop during the repair ends the run as stopped (ADPR-36), and the repair command runs in the worktree with the environment of the prepare steps and its own time limit (ADPR-37)', () => {
  it('[ADPR-28] install fails with no importer: the lockfile-only command runs once in the worktree, install runs again and passes, and the other three steps follow (valid)', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: NO_IMPORTER } });
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect(words(exec).slice(0, 3)).toStrictEqual([INSTALL, REPAIR, INSTALL]);
    expect(exec.calls).toHaveLength(6);
    expect(out.kind).toBe('ready');
    const log = files.texts.get(`${RUN_DIR}/logs/prepare-1.log`) ?? '';
    expect(log).toContain('=== install attempt 1 exit 1');
    expect(log).toContain('=== lockfile-only attempt 1 (lockfile repair) exit 0');
    expect(log).toContain('=== install attempt 2 (lockfile repair) exit 0');
  });

  it('[ADPR-29] an outdated lockfile gets the same repair (valid)', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: OUTDATED } });
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(words(exec).slice(0, 3)).toStrictEqual([INSTALL, REPAIR, INSTALL]);
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-30] the lockfile that the repair changed is no failure of the dirty check, also when the tree held other changes before (valid)', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: NO_IMPORTER } });
    const git = statusReads([[' M model.txt'], [' M model.txt', REPAIRED_LINE]]);
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, git, signal: stopper().signal }),
      ),
    );
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-31] after a repair another changed tracked file still fails the dirty check, and a lockfile change with no repair fails it too (invalid)', async () => {
    const repaired = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: NO_IMPORTER } });
    const other = valueOf(
      await run(
        prepareWorktree(repaired, memoryFolder(HOOKED), {
          ...ALL,
          git: statusReads([[], [REPAIRED_LINE, ' M a.txt']]),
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
          git: statusReads([[], [REPAIRED_LINE]]),
          signal: stopper().signal,
        }),
      ),
    );
    expect(plain).toMatchObject({
      kind: 'failed',
      cause: 'prepare-failed: prepare changed tracked files (pnpm-lock.yaml)',
    });
  });

  it('[ADPR-32] a repair that fails ends the prepare as failed with the install command named, and install is not run again (invalid)', async () => {
    const exec = scriptedExec(
      { [INSTALL]: [1], [REPAIR]: [1] },
      { stdout: { [INSTALL]: NO_IMPORTER } },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out).toStrictEqual({
      kind: 'failed',
      cause: `prepare-failed: ${INSTALL}`,
      log: `${RUN_DIR}/logs/prepare-1.log`,
    });
    expect(words(exec)).toStrictEqual([INSTALL, REPAIR]);
  });

  it('[ADPR-33] an install that fails again after the repair ends the prepare as failed and the repair runs once, not in a loop (invalid)', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 1, 1, 1] }, { stdout: { [INSTALL]: NO_IMPORTER } });
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out.kind).toBe('failed');
    expect(words(exec)).toStrictEqual([INSTALL, REPAIR, INSTALL]);
  });

  it('[ADPR-34] another install error is retried as before and never repaired (exceptional)', async () => {
    const exec = scriptedExec(
      { [INSTALL]: [1, 1, 1] },
      { stdout: { [INSTALL]: 'Error: ERR_PNPM_FETCH_404 no such package' } },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out.kind).toBe('failed');
    expect(words(exec)).toStrictEqual([INSTALL, INSTALL, INSTALL]);
  });

  it('[ADPR-35] the lockfile error text in another step is no reason for a repair, and an install that exits 0 with that text is no failure (exceptional)', async () => {
    const other = scriptedExec(
      { [BUILD_LINT]: [1, 1, 1] },
      { stdout: { [BUILD_LINT]: NO_IMPORTER } },
    );
    const failed = valueOf(
      await run(prepareWorktree(other, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(failed.kind).toBe('failed');
    expect(words(other).includes(REPAIR)).toBe(false);
    const quiet = scriptedExec({}, { stdout: { [INSTALL]: NO_IMPORTER } });
    const passed = valueOf(
      await run(prepareWorktree(quiet, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(passed.kind).toBe('ready');
    expect(words(quiet).includes(REPAIR)).toBe(false);
  });

  it('[ADPR-36] a stop during the repair ends the run as stopped and no install follows (exceptional)', async () => {
    const controller = stopper();
    const exec = scriptedExec(
      { [INSTALL]: [1] },
      {
        stdout: { [INSTALL]: NO_IMPORTER },
        onCall: (_input, index) => {
          if (index === 1) controller.abort();
        },
      },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: controller.signal })),
    );
    expect(out.kind).toBe('stopped');
    expect(words(exec)).toStrictEqual([INSTALL, REPAIR]);
  });

  it('[ADPR-37] the repair command has the worktree as folder, the prepare environment and its own limit, which the step times may change (valid)', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: NO_IMPORTER } });
    await run(
      prepareWorktree(exec, memoryFolder(HOOKED), {
        ...ALL,
        times: { stepMs: { 'lockfile-only': 1234 }, attempts: 3 },
        signal: stopper().signal,
      }),
    );
    const call = exec.calls[1];
    expect(call?.cwd).toBe(WORKTREE);
    expect(call?.env).toMatchObject({ NX_DAEMON: 'false', NX_CACHE_DIRECTORY: '/main/.nx/cache' });
    expect(call?.env?.['GH_TOKEN']).toBeUndefined();
    expect(call?.timeout).toBe(1234);
    const plain = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: NO_IMPORTER } });
    await run(prepareWorktree(plain, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }));
    expect(plain.calls[1]?.timeout).toBe(300_000);
  });
});
