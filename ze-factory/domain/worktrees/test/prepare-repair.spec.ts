import { err, ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError } from '@better-effect/zf-model';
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

const FILL = 'pnpm install --lockfile-only --ignore-scripts';
const HEAD_SHA = 'a'.repeat(40);
const LOCK_PATH = `${WORKTREE}/pnpm-lock.yaml`;
const NO_META = 'Error: ERR_PNPM_NO_OFFLINE_META  no metadata';
const FAILED_INSTALL = {
  kind: 'failed',
  cause: `prepare-failed: ${INSTALL}`,
  log: `${RUN_DIR}/logs/prepare-1.log`,
};

function lockOf(name: string): string {
  return `---\nlockfileVersion: '9.0'\n\npackages:\n\n  ${name}:\n    resolution: {integrity: sha512-x}\n`;
}

const OLD_LOCK = lockOf('pako@2.1.0');
const REPAIRED_LOCK = `${OLD_LOCK}\n`;

interface LockScript {
  readonly head?: string;
  readonly main?: string;
  readonly repaired?: string;
  readonly repairCodes?: readonly number[];
  readonly fillCodes?: readonly number[];
  readonly stopAt?: string;
  readonly fails?: string;
  readonly noTree?: boolean;
  readonly noPrivate?: boolean;
  readonly failWrite?: boolean;
}

function answered<A>(fails: boolean, value: A): Op<A, GitError> {
  return async () =>
    Promise.resolve(
      fails ? err(new GitError({ message: 'boom', args: [], stderr: '' })) : ok(value),
    );
}

function lockGit(script: LockScript): Pick<GitPort, 'status' | 'head' | 'showFile'> {
  return {
    ...statusReads([]),
    head: () => answered(script.fails === 'head', HEAD_SHA),
    showFile: (ref) =>
      answered<string | undefined>(
        script.fails === ref,
        ref === 'origin/main' ? (script.main ?? OLD_LOCK) : (script.head ?? OLD_LOCK),
      ),
  };
}

async function repairOf(script: LockScript) {
  const controller = stopper();
  const files = memoryFolder({
    ...HOOKED,
    ...(script.noTree === true ? {} : { [LOCK_PATH]: OLD_LOCK }),
  });
  const stdout = { [INSTALL]: NO_IMPORTER };
  const exec = scriptedExec(
    { [INSTALL]: [1, 0], [REPAIR]: script.repairCodes ?? [0], [FILL]: script.fillCodes ?? [0] },
    {
      stdout: script.repairCodes === undefined ? stdout : { ...stdout, [REPAIR]: NO_META },
      onCall: (input) => {
        const word = [input.command, ...input.args].join(' ');
        if (word === REPAIR) files.texts.set(LOCK_PATH, script.repaired ?? REPAIRED_LOCK);
        if (word === script.stopAt) controller.abort();
      },
    },
  );
  const guarded = {
    ...files,
    readText: (path: string) => {
      if (script.fails === 'tree' && path === LOCK_PATH) files.failNext('readText');
      return files.readText(path);
    },
    writeText: (path: string, text: string) => {
      if (script.failWrite === true && path === LOCK_PATH) files.failNext('writeText');
      return files.writeText(path, text);
    },
  };
  const outcome = valueOf(
    await run(
      prepareWorktree(exec, guarded, {
        ...ALL,
        ...(script.noPrivate === true ? {} : { privateDir: '/private' }),
        git: lockGit(script),
        signal: controller.signal,
      }),
    ),
  );
  return {
    exec,
    outcome,
    kind: outcome.kind,
    words: words(exec),
    lock: files.texts.get(LOCK_PATH),
    log: files.texts.get(`${RUN_DIR}/logs/prepare-1.log`) ?? '',
  };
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

  it('[ADPR-43] missing metadata gets one fill, one more repair and the install, with no GitHub token', async () => {
    const out = await repairOf({ repairCodes: [1, 0] });
    expect(out.words.slice(0, 5)).toStrictEqual([INSTALL, REPAIR, FILL, REPAIR, INSTALL]);
    expect(out.words.filter((word) => word === FILL)).toHaveLength(1);
    expect(out.kind).toBe('ready');
    const fill = out.exec.calls[2];
    expect(fill?.cwd).toBe('/private/metadata-fill');
    expect(fill?.env).toMatchObject({ NX_DAEMON: 'false' });
    expect(fill?.env?.['GH_TOKEN']).toBeUndefined();
    expect(fill?.env?.['GITHUB_TOKEN']).toBeUndefined();
    expect(fill?.timeout).toBe(300_000);
    expect(out.log).toContain('=== metadata-fill attempt 1');
    expect(out.lock).toBe(REPAIRED_LOCK);
  });

  it('[ADPR-44] a failed fill ends the prepare as failed with no second repair', async () => {
    const out = await repairOf({ repairCodes: [1, 0], fillCodes: [1] });
    expect(out.words).toStrictEqual([INSTALL, REPAIR, FILL]);
    expect(out.outcome).toStrictEqual(FAILED_INSTALL);
    expect(out.lock).toBe(OLD_LOCK);
  });

  it('[ADPR-45] a stop during the fill ends the prepare as stopped', async () => {
    const out = await repairOf({ repairCodes: [1, 0], stopAt: FILL });
    expect(out.words).toStrictEqual([INSTALL, REPAIR, FILL]);
    expect(out.outcome).toStrictEqual({ kind: 'stopped' });
    expect(out.lock).toBe(OLD_LOCK);
  });

  it('[ADPR-46] an unlisted version after a fill gets no second install, and the old lockfile is back', async () => {
    const out = await repairOf({ repairCodes: [1, 0], repaired: lockOf('evil@1.0.0') });
    expect(out.words).toStrictEqual([INSTALL, REPAIR, FILL, REPAIR]);
    expect(out.outcome).toStrictEqual(FAILED_INSTALL);
    expect(out.lock).toBe(OLD_LOCK);
    expect(out.log).toContain('=== lockfile-only refused: evil@1.0.0');
  });

  it('[ADPR-47] an unlisted version or an unfit form after a first repair gets no second install', async () => {
    const unlisted = await repairOf({ repaired: lockOf('evil@1.0.0') });
    expect(unlisted.words).toStrictEqual([INSTALL, REPAIR]);
    expect(unlisted.outcome).toStrictEqual(FAILED_INSTALL);
    expect(unlisted.lock).toBe(OLD_LOCK);
    expect(unlisted.log).toContain('=== lockfile-only refused: evil@1.0.0');
    const unfit = await repairOf({ repaired: '  packages:\n' });
    expect(unfit.words).toStrictEqual([INSTALL, REPAIR]);
    expect(unfit.outcome).toStrictEqual(FAILED_INSTALL);
    expect(unfit.lock).toBe(OLD_LOCK);
    expect(unfit.log).toContain('=== lockfile-only refused: line 1 of pnpm-lock.yaml');
  });

  it('[ADPR-48] a failed read of the head or of a lockfile gets no second install', async () => {
    for (const fails of ['head', HEAD_SHA, 'origin/main']) {
      const out = await repairOf({ fails });
      expect(out.words).toStrictEqual([INSTALL, REPAIR]);
      expect(out.outcome).toStrictEqual(FAILED_INSTALL);
      expect(out.lock).toBe(OLD_LOCK);
    }
    const unread = await repairOf({ fails: 'tree' });
    expect(unread.words).toStrictEqual([INSTALL]);
    expect(unread.outcome).toStrictEqual(FAILED_INSTALL);
  });

  it('[ADPR-49] [regression] a package that only the head or only main holds still gets its install', async () => {
    for (const known of [
      { head: lockOf('next@2.0.0'), main: OLD_LOCK },
      { head: OLD_LOCK, main: lockOf('next@2.0.0') },
    ]) {
      const out = await repairOf({ ...known, repaired: lockOf('next@2.0.0') });
      expect(out.words.slice(0, 3)).toStrictEqual([INSTALL, REPAIR, INSTALL]);
      expect(out.kind).toBe('ready');
    }
  });

  it('[ADPR-53] a stop during the repair puts the old lockfile back, or removes a new one', async () => {
    const held = await repairOf({ stopAt: REPAIR });
    expect(held.outcome).toStrictEqual({ kind: 'stopped' });
    expect(held.lock).toBe(OLD_LOCK);
    const fresh = await repairOf({ stopAt: REPAIR, noTree: true });
    expect(fresh.outcome).toStrictEqual({ kind: 'stopped' });
    expect(fresh.lock).toBeUndefined();
  });

  it('[ADPR-54] [regression] with no private folder there is no fill', async () => {
    const out = await repairOf({ repairCodes: [1, 0], noPrivate: true });
    expect(out.words).toStrictEqual([INSTALL, REPAIR]);
    expect(out.outcome).toStrictEqual(FAILED_INSTALL);
  });

  it('[ADPR-55] a lockfile that cannot be put back still gets no install, and the log says so', async () => {
    const out = await repairOf({ repaired: lockOf('evil@1.0.0'), failWrite: true });
    expect(out.words).toStrictEqual([INSTALL, REPAIR]);
    expect(out.outcome).toStrictEqual(FAILED_INSTALL);
    expect(out.log).toContain('stays in the tree');
  });
});
