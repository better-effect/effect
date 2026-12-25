import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, GitError } from '@better-effect/zf-model';
import type { Exec, ExecInput, GitPort } from '@better-effect/zf-ports';
import {
  HOOK_FILE,
  PREPARE_ATTEMPTS,
  PREPARE_STEPS,
  prepareEnv,
  prepareWorktree,
} from '../src/prepare.ts';
import { PREPARE_WAITS_MS, pauseOf, waitOf } from '../src/prepare-ran.ts';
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
  times: { stepMs: {}, attempts: 2, waitsMs: [] },
};
const HOOKED = { [`${WORKTREE}/${HOOK_FILE}`]: 'hook' };
const FOUR = [
  'pnpm install --frozen-lockfile --prefer-offline',
  'pnpm nx run-many -t build -p lint,core',
  'pnpm nx run website:sync',
  'pnpm run prepare',
];
const INSTALL = FOUR[0] ?? '';

function statusReads(
  answers: readonly (readonly string[] | string)[],
): Pick<GitPort, 'status'> & { readonly reads: string[] } {
  const reads: string[] = [];
  const queue = [...answers];
  const status = (cwd: string): Op<readonly string[], GitError> =>
    op<{ errors: GitError }>('status-reads')(async (ctx) => {
      reads.push(cwd);
      const next = queue.shift() ?? [];
      return Promise.resolve(
        typeof next === 'string'
          ? ctx.fail(new GitError({ message: next, args: [], stderr: '' }))
          : next,
      );
    });
  return { status, reads };
}

function timingOutExec(command: string): Exec & { readonly calls: ExecInput[] } {
  const calls: ExecInput[] = [];
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('timing-out-exec')(async (ctx) => {
      calls.push(input);
      if (`${input.command} ${input.args.join(' ')}` !== command) {
        return Promise.resolve({ code: 0, stdout: '', stderr: '' });
      }
      return ctx.fail(
        new ExecError({
          message: `${input.command}: no end after ${String(input.timeout)} ms`,
          command: [input.command],
          reason: 'timeout',
        }),
      );
    });
  return Object.assign(exec, { calls });
}

describe('prepare: unit tests generated from this BDD description: Given a new worktree and a scripted exec, When prepareWorktree runs, Then four commands run in order, the builds of lint and core in one of them, in the worktree with the shared cache and no daemon, a failure with a transient text or a kill by a signal is retried after a wait while a failure with any other text is not retried, two failures end with the command named, a missing hook file fails, an abort stops, and a step that fails twice with a graph error of the build tool gets one more attempt and no other failure does, and a website step that the build tool refuses three times because the branch has no website project is skipped with a line in the log', () => {
  it('[ADPR-01] four calls in order, in the worktree, with the shared cache and no daemon, and each step has its own time limit', async () => {
    const exec = scriptedExec();
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), {
          ...ALL,
          signal: stopper().signal,
        }),
      ),
    );
    expect(exec.calls.map((call) => [call.command, ...call.args].join(' '))).toStrictEqual(FOUR);
    expect(exec.calls.every((call) => call.cwd === WORKTREE)).toBe(true);
    expect(exec.calls[0]?.env).toMatchObject({
      NX_CACHE_DIRECTORY: '/main/.nx/cache',
      NX_DAEMON: 'false',
    });
    expect(exec.calls.map((call) => call.timeout)).toStrictEqual([
      1_200_000, 1_800_000, 600_000, 300_000,
    ]);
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

  it('[ADPR-50] a list of steps runs only those steps in their usual order, keeps their log numbers and asks for no hook file (valid)', async () => {
    const exec = scriptedExec();
    const steps = ['build-lint', 'install'];
    const input = { ...ALL, signal: stopper().signal, steps };
    const out = valueOf(await run(prepareWorktree(exec, memoryFolder(), input)));
    expect(exec.calls.map((call) => [call.command, ...call.args].join(' '))).toStrictEqual(
      FOUR.slice(0, 2),
    );
    expect(out).toStrictEqual({
      kind: 'ready',
      logs: [`${RUN_DIR}/logs/prepare-1.log`, `${RUN_DIR}/logs/prepare-2.log`],
    });
  });

  it('[ADPR-51] an empty list runs nothing and reads no git status (valid)', async () => {
    const exec = scriptedExec();
    const git = statusReads([]);
    const input = { ...ALL, signal: stopper().signal, steps: [], git };
    expect(valueOf(await run(prepareWorktree(exec, memoryFolder(), input)))).toStrictEqual({
      kind: 'ready',
      logs: [],
    });
    expect(exec.calls).toStrictEqual([]);
    expect(git.reads).toStrictEqual([]);
  });

  it('[ADPR-52] a list with the hooks step still fails with no hook file, and a listed step that fails stops the prepare (invalid, exceptional)', async () => {
    const input = { ...ALL, signal: stopper().signal, steps: ['install', 'hooks'] };
    const hookless = valueOf(await run(prepareWorktree(scriptedExec(), memoryFolder(), input)));
    expect(hookless.kind === 'failed' ? hookless.cause : '').toContain('no .husky/_/pre-push');
    const exec = scriptedExec({ [INSTALL]: [1, 1] });
    const failed = valueOf(await run(prepareWorktree(exec, memoryFolder(HOOKED), input)));
    expect(failed.kind).toBe('failed');
    expect(exec.calls.map((call) => call.args[0])).not.toContain('run');
  });

  it('[ADPR-02] install fails once with a transient text: five calls and the log holds both attempts', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: 'read ECONNRESET' } });
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect(exec.calls).toHaveLength(5);
    const log = files.texts.get(`${RUN_DIR}/logs/prepare-1.log`) ?? '';
    expect(log).toContain('=== install attempt 1 exit 1');
    expect(log).toContain('=== install attempt 2 exit 0');
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-03] no hook file after the last step: failed and the cause names it', async () => {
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

  it('[ADPR-04] install fails twice with a transient text: the cause names the command and no later command runs', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 1] }, { stdout: { [INSTALL]: 'read ECONNRESET' } });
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

  it('[ADPR-09] a step that fails twice with a graph error of the build tool gets a third attempt that the log names, and the later steps run (valid)', async () => {
    const lint = FOUR[1] ?? '';
    const exec = scriptedExec(
      { [lint]: [1, 1, 0] },
      { stdout: { [lint]: " NX   Cannot find project 'website'" } },
    );
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect(exec.calls.map((call) => [call.command, ...call.args].join(' '))).toStrictEqual([
      INSTALL,
      lint,
      lint,
      lint,
      ...FOUR.slice(2),
    ]);
    const log = files.texts.get(`${RUN_DIR}/logs/prepare-2.log`) ?? '';
    expect(log).toContain('=== build-lint attempt 2 exit 1');
    expect(log).toContain('=== build-lint attempt 3 (nx graph) exit 0');
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-10] each of the three graph texts of the build tool starts the third attempt (valid)', async () => {
    const lint = FOUR[1] ?? '';
    for (const text of [
      " NX   Cannot find project 'website'",
      "NX Cannot find project 'website'",
      'Failed to process the project graph',
      'Unable to create nodes for plugin',
    ]) {
      const exec = scriptedExec({ [lint]: [1, 1, 0] }, { stdout: { [lint]: `x\n${text}\ny` } });
      const out = valueOf(
        await run(
          prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
        ),
      );
      expect([text, exec.calls.length, out.kind]).toStrictEqual([text, 6, 'ready']);
    }
  });

  it('[ADPR-15] the text Cannot find project of another tool, or one that is not at the start of an Nx line, gets no third attempt (invalid)', async () => {
    const lint = FOUR[1] ?? '';
    for (const text of [
      "error TS2307: Cannot find project 'website'",
      "eslint: Cannot find project 'website'",
      "see NX   Cannot find project 'website'",
      "Cannot find project 'website'",
    ]) {
      const exec = scriptedExec({ [lint]: [1, 1, 0] }, { stdout: { [lint]: `x\n${text}\ny` } });
      const out = valueOf(
        await run(
          prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
        ),
      );
      expect([text, out.kind, exec.calls.length]).toStrictEqual([text, 'failed', 2]);
    }
  });

  it('[ADPR-11] a step that fails with an error that no transient text names is not tried again (invalid)', async () => {
    const lint = FOUR[1] ?? '';
    for (const [key, calls] of [
      [INSTALL, 1],
      [lint, 2],
    ] as const) {
      const exec = scriptedExec(
        { [key]: [1, 1, 0] },
        { stdout: { [key]: 'ERR_PNPM_NO_MATCHING_VERSION' } },
      );
      const out = valueOf(
        await run(
          prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
        ),
      );
      expect([key, out.kind, exec.calls.length]).toStrictEqual([key, 'failed', calls]);
    }
  });

  it('[ADPR-12] a graph error in the third attempt ends the step as failed with the command named and no fourth attempt (invalid)', async () => {
    const lint = FOUR[1] ?? '';
    const exec = scriptedExec(
      { [lint]: [1, 1, 1] },
      { stdout: { [lint]: 'Failed to process the project graph' } },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out.kind === 'failed' ? out.cause : out.kind).toBe(
      'prepare-failed: pnpm nx run-many -t build -p lint,core',
    );
    expect(exec.calls).toHaveLength(4);
  });

  it('[ADPR-13] an abort during the third attempt ends the run as stopped and no later step runs (exceptional)', async () => {
    const lint = FOUR[1] ?? '';
    const controller = stopper();
    const exec = scriptedExec(
      { [lint]: [1, 1, 0] },
      {
        stdout: { [lint]: " NX   Cannot find project 'website'" },
        onCall: (_input, index) => {
          if (index === 3) controller.abort();
        },
      },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: controller.signal })),
    );
    expect([out.kind, exec.calls.length]).toStrictEqual(['stopped', 4]);
  });

  it('[ADPR-14] an exec error of a command that never ran gets no third attempt (exceptional)', async () => {
    const exec = scriptedExec({}, { errors: { [INSTALL]: ['timeout', 'timeout'] } });
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect([out.kind, exec.calls.length]).toStrictEqual(['failed', 2]);
  });

  it('[ADPR-16] the website step fails three times because the branch has no project website: the step is skipped, the log says so, the hooks step runs and the worktree is ready (valid)', async () => {
    const site = FOUR[2] ?? '';
    const exec = scriptedExec(
      { [site]: [1, 1, 1] },
      { stdout: { [site]: " NX   Cannot find project 'website'" } },
    );
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect([out.kind, exec.calls.length]).toStrictEqual(['ready', 6]);
    expect(valueOf(await run(files.readText(`${RUN_DIR}/logs/prepare-3.log`)))).toContain(
      '=== sync-website skipped: the branch has no project website',
    );
  });

  it('[ADPR-17] the website step fails three times with another graph error, or a step with no project of its own fails with the missing project: failed with the command named (invalid)', async () => {
    const site = FOUR[2] ?? '';
    const lint = FOUR[1] ?? '';
    const cases: readonly (readonly [string, string])[] = [
      [site, 'Failed to process the project graph'],
      [site, " NX   Cannot find project 'core'"],
      [lint, " NX   Cannot find project 'website'"],
    ];
    for (const [line, text] of cases) {
      const exec = scriptedExec({ [line]: [1, 1, 1] }, { stdout: { [line]: text } });
      const out = valueOf(
        await run(
          prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
        ),
      );
      expect(out.kind === 'failed' ? out.cause : out.kind).toBe(`prepare-failed: ${line}`);
    }
  });

  it('[ADPR-18] an abort during the third attempt of the website step ends the run as stopped, not as skipped (exceptional)', async () => {
    const site = FOUR[2] ?? '';
    const controller = stopper();
    const exec = scriptedExec(
      { [site]: [1, 1, 1] },
      {
        stdout: { [site]: " NX   Cannot find project 'website'" },
        onCall: (_input, index) => {
          if (index === 4) controller.abort();
        },
      },
    );
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: controller.signal })),
    );
    expect([out.kind, exec.calls.length]).toStrictEqual(['stopped', 5]);
  });

  it('[ADPR-19] an install that hits its time limit ends with the limit in the cause and is not retried (exceptional)', async () => {
    const exec = timingOutExec(INSTALL);
    const out = valueOf(
      await run(prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out).toStrictEqual({
      kind: 'failed',
      cause: 'prepare-failed: pnpm install --frozen-lockfile --prefer-offline (time limit 20 min)',
      log: `${RUN_DIR}/logs/prepare-1.log`,
    });
    expect(exec.calls).toHaveLength(1);
  });

  it('[ADPR-20] each step passes its own limit to the exec, and the table holds the four limits of limits.md (valid)', async () => {
    expect(PREPARE_STEPS.map((step) => [step.key, step.limitMs])).toStrictEqual([
      ['install', 1_200_000],
      ['build-lint', 1_800_000],
      ['sync-website', 600_000],
      ['hooks', 300_000],
    ]);
    const hooks = timingOutExec(FOUR[3] ?? '');
    const out = valueOf(
      await run(prepareWorktree(hooks, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal })),
    );
    expect(out.kind === 'failed' ? out.cause : out.kind).toBe(
      'prepare-failed: pnpm run prepare (time limit 5 min)',
    );
  });

  it('[ADPR-21] a step that changes a tracked file fails the prepare and names the files, untracked files are no change (invalid)', async () => {
    const git = statusReads([[], [' M a.txt', '?? new.txt', 'M  b.txt']]);
    const out = valueOf(
      await run(
        prepareWorktree(scriptedExec(), memoryFolder(HOOKED), {
          ...ALL,
          git,
          signal: stopper().signal,
        }),
      ),
    );
    expect(out).toStrictEqual({
      kind: 'failed',
      cause: 'prepare-failed: prepare changed tracked files (a.txt, b.txt)',
      log: `${RUN_DIR}/logs/prepare-4.log`,
    });
    expect(git.reads).toStrictEqual([WORKTREE, WORKTREE]);
  });

  it('[ADPR-22] a resumed worktree that a model changed before prepare passes when prepare changes nothing more (valid)', async () => {
    const git = statusReads([[' M model.txt'], [' M model.txt']]);
    const out = valueOf(
      await run(
        prepareWorktree(scriptedExec(), memoryFolder(HOOKED), {
          ...ALL,
          git,
          signal: stopper().signal,
        }),
      ),
    );
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-23] a status read that fails before or after the steps fails the prepare with the read text (exceptional)', async () => {
    const after = valueOf(
      await run(
        prepareWorktree(scriptedExec(), memoryFolder(HOOKED), {
          ...ALL,
          git: statusReads([[], 'status: no git folder']),
          signal: stopper().signal,
        }),
      ),
    );
    expect(after.kind === 'failed' ? after.cause : after.kind).toBe(
      'prepare-failed: the status after prepare cannot be read: status: no git folder',
    );
    const exec = scriptedExec();
    const before = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), {
          ...ALL,
          git: statusReads(['status: no git folder']),
          signal: stopper().signal,
        }),
      ),
    );
    expect(before.kind === 'failed' ? before.cause : before.kind).toBe(
      'prepare-failed: the status before prepare cannot be read: status: no git folder',
    );
    expect(exec.calls).toHaveLength(0);
  });

  it('[ADPR-24] a prepare with no git keeps today behaviour and reads no status (valid)', async () => {
    const out = valueOf(
      await run(
        prepareWorktree(scriptedExec(), memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
      ),
    );
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-25] with three attempts a step that fails twice with a transient text gets a third attempt, and the third passes (valid)', async () => {
    const exec = scriptedExec(
      { [INSTALL]: [1, 1, 0] },
      { stdout: { [INSTALL]: 'read ECONNRESET' } },
    );
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(
        prepareWorktree(exec, files, {
          ...ALL,
          times: { stepMs: {}, attempts: PREPARE_ATTEMPTS, waitsMs: [] },
          signal: stopper().signal,
        }),
      ),
    );
    expect(exec.calls).toHaveLength(6);
    expect(files.texts.get(`${RUN_DIR}/logs/prepare-1.log`) ?? '').toContain(
      '=== install attempt 3 exit 0',
    );
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-26] the step times and the attempts of the input reach the exec, and a step that the table does not name keeps its default time (valid)', async () => {
    const exec = scriptedExec({ [INSTALL]: [1, 1] });
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), {
          ...ALL,
          times: { stepMs: { install: 60_000, hooks: 120_000 }, attempts: 1 },
          signal: stopper().signal,
        }),
      ),
    );
    expect(exec.calls).toHaveLength(1);
    expect(exec.calls[0]?.timeout).toBe(60_000);
    expect(out.kind === 'failed' ? out.cause : out.kind).toBe(
      'prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
    );
    const all = scriptedExec();
    await run(
      prepareWorktree(all, memoryFolder(HOOKED), {
        ...ALL,
        times: { stepMs: { install: 60_000, hooks: 120_000 }, attempts: 1 },
        signal: stopper().signal,
      }),
    );
    expect(all.calls.map((call) => call.timeout)).toStrictEqual([
      60_000, 1_800_000, 600_000, 120_000,
    ]);
  });

  it('[ADPR-27] with four attempts a graph error gets the fifth attempt, and the log names it (exceptional)', async () => {
    const lint = FOUR[1] ?? '';
    const exec = scriptedExec(
      { [lint]: [1, 1, 1, 1, 0] },
      { stdout: { [lint]: ' NX   Failed to process the project graph' } },
    );
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(
        prepareWorktree(exec, files, {
          ...ALL,
          times: { stepMs: {}, attempts: 4, waitsMs: [] },
          signal: stopper().signal,
        }),
      ),
    );
    expect(exec.calls.filter((call) => call.args.includes('lint,core'))).toHaveLength(5);
    expect(files.texts.get(`${RUN_DIR}/logs/prepare-2.log`) ?? '').toContain(
      '=== build-lint attempt 5 (nx graph) exit 0',
    );
    expect(out.kind).toBe('ready');
  });

  it('[ADPR-38] a step whose output is a compile error is not tried again, and the log holds one attempt (invalid)', async () => {
    const lint = FOUR[1] ?? '';
    const exec = scriptedExec(
      { [lint]: [1, 0] },
      { stdout: { [lint]: "src/a.ts(3,1): error TS2322: Type 'string' is not assignable" } },
    );
    const files = memoryFolder(HOOKED);
    const out = valueOf(
      await run(prepareWorktree(exec, files, { ...ALL, signal: stopper().signal })),
    );
    expect(out.kind === 'failed' ? out.cause : out.kind).toBe(`prepare-failed: ${lint}`);
    expect(exec.calls.filter((call) => call.args.includes('lint,core'))).toHaveLength(1);
    expect(files.texts.get(`${RUN_DIR}/logs/prepare-2.log`) ?? '').not.toContain('attempt 2');
  });

  it('[ADPR-39] each transient text and a kill by a signal start another attempt, and an empty output does not (valid)', async () => {
    for (const text of [
      'read ECONNRESET',
      'connect ETIMEDOUT 1.2.3.4:443',
      'getaddrinfo EAI_AGAIN registry.npmjs.org',
      'ERR_PNPM_FETCH_503 GET https://registry',
      'ERR_PNPM_META_FETCH_FAIL',
      'fatal: cannot lock ref',
      'socket hang up',
    ]) {
      const exec = scriptedExec({ [INSTALL]: [1, 0] }, { stdout: { [INSTALL]: text } });
      const out = valueOf(
        await run(
          prepareWorktree(exec, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
        ),
      );
      expect([text, out.kind, exec.calls.length]).toStrictEqual([text, 'ready', 5]);
    }
    const killed = scriptedExec({ [INSTALL]: [137, 0] }, { stdout: { [INSTALL]: 'Killed' } });
    const ended = valueOf(
      await run(
        prepareWorktree(killed, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
      ),
    );
    expect([ended.kind, killed.calls.length]).toStrictEqual(['ready', 5]);
    const silent = scriptedExec({ [INSTALL]: [1, 0] });
    const quiet = valueOf(
      await run(
        prepareWorktree(silent, memoryFolder(HOOKED), { ...ALL, signal: stopper().signal }),
      ),
    );
    expect([quiet.kind, silent.calls.length]).toStrictEqual(['failed', 1]);
  });

  it('[ADPR-40] a transient failure waits before the next attempt, with the waits of the input, and the last wait repeats (valid)', async () => {
    const exec = scriptedExec(
      { [INSTALL]: [1, 1, 1, 0] },
      { stdout: { [INSTALL]: 'read ECONNRESET' } },
    );
    const started = Date.now();
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), {
          ...ALL,
          times: { stepMs: {}, attempts: 4, waitsMs: [30, 40] },
          signal: stopper().signal,
        }),
      ),
    );
    expect(out.kind).toBe('ready');
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);
  });

  it('[ADPR-41] a wait with a signal that is already aborted ends at once, and an abort during the call that fails ends the run as stopped (exceptional)', async () => {
    const aborted = stopper();
    aborted.abort();
    const started = Date.now();
    await run(pauseOf(aborted.signal, 60_000));
    expect(Date.now() - started).toBeLessThan(1000);
    const controller = stopper();
    const exec = scriptedExec(
      { [INSTALL]: [1, 0] },
      {
        stdout: { [INSTALL]: 'read ECONNRESET' },
        onCall: () => {
          controller.abort();
        },
      },
    );
    const out = valueOf(
      await run(
        prepareWorktree(exec, memoryFolder(HOOKED), {
          ...ALL,
          times: { stepMs: {}, attempts: 2, waitsMs: [60_000] },
          signal: controller.signal,
        }),
      ),
    );
    expect(out.kind).toBe('stopped');
    expect(exec.calls).toHaveLength(1);
  });

  it('[ADPR-42] the default waits are 5 s and 20 s and the wait list may be empty (valid)', () => {
    expect(PREPARE_WAITS_MS).toStrictEqual([5000, 20_000]);
    expect(waitOf([], 1)).toBe(0);
    expect(waitOf([5, 9], 1)).toBe(5);
    expect(waitOf([5, 9], 7)).toBe(9);
  });
});
