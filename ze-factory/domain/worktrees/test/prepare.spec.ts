import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE, prepareEnv, prepareWorktree } from '../src/prepare.ts';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { scriptedExec, stopper } from '@better-effect/zf-testkit';

const WORKTREE = '/main/.worktrees/red-12';
const RUN_DIR = '/main/scratch/run';
const ALL = {
  worktree: WORKTREE,
  mainClone: '/main',
  nxCacheFolder: '.nx/cache',
  runDir: RUN_DIR,
};
const HOOKED = { [`${WORKTREE}/${HOOK_FILE}`]: 'hook' };
const FIVE = [
  'pnpm install --frozen-lockfile --prefer-offline',
  'pnpm nx run-many -t build -p lint',
  'pnpm nx run-many -t build -p core',
  'pnpm nx run website:sync',
  'pnpm run prepare',
];
const INSTALL = FIVE[0] ?? '';

describe('prepare: unit tests generated from this BDD description: Given a new worktree and a scripted exec, When prepareWorktree runs, Then five commands run in order in the worktree with the shared cache and no daemon, one failure is retried, two failures end with the command named, a missing hook file fails, and an abort stops', () => {
  it('[ADPR-01] five calls in order, in the worktree, with the shared cache and no daemon, and no short time limit', async () => {
    const exec = scriptedExec();
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), {
          ...ALL,
          signal: stopper().signal,
        }),
      ),
    );
    expect(exec.calls.map((call) => [call.command, ...call.args].join(' '))).toStrictEqual(FIVE);
    expect(exec.calls.every((call) => call.cwd === WORKTREE)).toBe(true);
    expect(exec.calls[0]?.env).toMatchObject({
      NX_CACHE_DIRECTORY: '/main/.nx/cache',
      NX_DAEMON: 'false',
    });
    expect(exec.calls[0]?.timeout).toBeGreaterThanOrEqual(3_600_000);
    expect(out.kind).toBe('ready');
    expect(prepareEnv('/m', 'c')).toStrictEqual({
      GH_CONFIG_DIR: '/m/c/gh-empty',
      GH_PROMPT_DISABLED: '1',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'remote.origin.pushurl',
      GIT_CONFIG_VALUE_0: 'no-push://agent-director',
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      NX_CACHE_DIRECTORY: '/m/c',
      NX_DAEMON: 'false',
      NX_NO_CLOUD: 'true',
    });
  });

  it('[ADPR-02] install fails once: six calls and the log holds both attempts', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 0] });
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect(exec.calls).toHaveLength(6);
    const log = files.texts.get(`${RUN_DIR}/logs/prepare-1.log`) ?? '';
    expect(log).toContain('=== install attempt 1 exit 1');
    expect(log).toContain('=== install attempt 2 exit 0');
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-03] no hook file after the fifth step: failed and the cause names it', async () => {
    const out = valueOf(
      await run(
        prepareWorktree(scriptedExec(), memoryFolder(), {
          ...ALL,
          signal: stopper().signal,
        }),
      ),
    );
    expect(out.kind === 'failed' ? out.cause : '').toBe(
      'prepare-failed: pnpm run prepare (no .husky/_/pre-push)',
    );
  });

  it('[ADPR-04] install fails twice: the cause names the command and no later command runs', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 1] });
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), {
          ...ALL,
          signal: stopper().signal,
        }),
      ),
    );
    expect(out.kind === 'failed' ? out.cause : '').toBe(
      'prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
    );
    expect(exec.calls).toHaveLength(2);
  });

  it('[ADPR-05] an abort during the second step: stopped and no third step', async () => {
    const controller = stopper();
    const exec = scriptedExec(
      {},
      {
        onCall: (_input, index) => {
          if (index === 1) controller.abort();
        },
      },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: controller.signal })),
    );
    expect(out.kind).toBe('stopped');
    expect(exec.calls).toHaveLength(2);
  });

  it('[ADPR-06] an exec error twice: failed, and the log names the error', async () => {
    const exec = scriptedExec({}, { errors: { [INSTALL]: ['not-installed', 'not-installed'] } });
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect(out.kind).toBe('failed');
    expect(files.texts.get(`${RUN_DIR}/logs/prepare-1.log`)).toContain(
      'not run: fake not-installed',
    );
  });

  it('[ADPR-07] a log that cannot be written does not stop the run', async () => {
    const files = memoryFolder(HOOKED);
    files.failNext('appendText');
    const out = valueOf(
      await run(prepareWorktree(scriptedExec(), files, { ...ALL, signal: stopper().signal })),
    );
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-08] an abort before the first step: stopped with no call', async () => {
    const controller = stopper();
    controller.abort();
    const exec = scriptedExec();
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: controller.signal })),
    );
    expect([out.kind, exec.calls.length]).toStrictEqual(['stopped', 0]);
  });
});
