import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { SessionCheckAsk } from '@better-effect/zf-model';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { answeringExec, scriptedExec } from '@better-effect/zf-testkit';
import type { ScriptedExec } from '@better-effect/zf-testkit';
import { SESSION_CHECK_LIMIT_MS, runSessionCheck, steeringFilesOf } from '../src/session-check.ts';
import type { SessionCheckContext, SessionCheckRun } from '../src/session-check.ts';

const TREE = '/main/.worktrees/x';
const LINT: SessionCheckAsk = { target: 'lint', project: 'cache' };
const LIST = 'pnpm nx show projects';

async function checked(
  exec: ScriptedExec,
  ask: SessionCheckAsk,
  over: Partial<SessionCheckContext> = {},
): Promise<SessionCheckRun> {
  const context: SessionCheckContext = {
    exec,
    files: memoryFolder(),
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    signal: { aborted: false },
    droppedText: 'dropped',
    changes: () => async () => Promise.resolve(ok('')),
    ...over,
  };
  const result = await run(runSessionCheck(context, TREE, ask));
  return result.kind === 'ok'
    ? result.value
    : { verdict: 'not-run', text: result.kind, log: undefined };
}

const listing = (codes: Readonly<Record<string, readonly number[]>> = {}): ScriptedExec =>
  scriptedExec(codes, { stdout: { [LIST]: 'cache\nkernel\n' } });

describe('session check run: unit tests generated from this BDD description: Given a request that was read and the worktree of the run, When the director runs it, Then the command is a fixed list of words in that worktree with a time limit, no token, no .env file and no Nx cache (SCR-01, SCR-02), a finding gives fail with the log (SCR-03), a project that Nx does not list is refused and starts no check (SCR-04), a change of a file that decides which command runs is refused and starts nothing (SCR-05, SCR-06), and an unread worktree state, an unread project list, a dropped job, a time limit and a failed start each give their verdict with no log (SCR-07, SCR-08)', () => {
  it('[SCR-01] typecheck and lint run one Nx target in the worktree, with no word of the session but the project (valid)', async () => {
    for (const target of ['typecheck', 'lint']) {
      const exec = listing();
      const ran = await checked(exec, { target, project: 'cache' });
      expect(ran.verdict).toBe('pass');
      expect(ran.log).toContain('exit code: 0');
      const call = exec.calls.at(-1);
      expect(call).toMatchObject({
        command: 'pnpm',
        args: ['nx', 'run', `cache:${target}`, '--output-style=static'],
        cwd: TREE,
        timeout: SESSION_CHECK_LIMIT_MS,
        heavy: true,
      });
      expect(call?.env).toMatchObject({
        NX_LOAD_DOT_ENV_FILES: 'false',
        NX_DAEMON: 'false',
        NX_SKIP_NX_CACHE: 'true',
      });
      expect(call?.env?.['GH_TOKEN']).toBeUndefined();
      expect(call?.env?.['GITHUB_TOKEN']).toBeUndefined();
    }
  });

  it('[SCR-02] changed-lint runs its fixed Nx target and needs no project list (valid)', async () => {
    const exec = scriptedExec();
    expect((await checked(exec, { target: 'changed-lint' })).verdict).toBe('pass');
    expect(exec.calls.map((call) => call.args)).toStrictEqual([
      ['nx', 'run', 'tools:changed-lint', '--output-style=static'],
    ]);
  });

  it('[SCR-03] a non-zero exit code gives fail with the code and the log (valid)', async () => {
    const exec = listing({ 'pnpm nx run cache:lint --output-style=static': [2] });
    const ran = await checked(exec, LINT);
    expect(ran).toMatchObject({ verdict: 'fail', text: 'exit code 2: read the log' });
    expect(ran.log).toContain('$ pnpm nx run cache:lint');
  });

  it('[SCR-04] a project that Nx does not list is refused, and no check starts (invalid)', async () => {
    const exec = listing();
    const ran = await checked(exec, { target: 'lint', project: 'nope' });
    expect(ran).toStrictEqual({
      verdict: 'refused',
      text: 'Nx has no project nope',
      log: undefined,
    });
    expect(exec.calls).toHaveLength(1);
  });

  it('[SCR-05] a changed file that decides which command runs is refused before any command starts (invalid)', async () => {
    const exec = listing();
    const ran = await checked(exec, LINT, {
      changes: () => async () => Promise.resolve(ok(' M packages/cache/project.json\0')),
    });
    expect(ran.verdict).toBe('refused');
    expect(exec.calls).toStrictEqual([]);
  });

  it('[SCR-06] the steering files are found at the root, in a folder, as new files and on both sides of a rename, and a source file is none (valid, invalid, exceptional)', () => {
    for (const status of [
      ' M package.json\0',
      '?? packages/new/project.json\0',
      ' M nx.json\0',
      '?? .npmrc\0',
      '?? .pnpmfile.cjs\0',
      ' M pnpm-workspace.yaml\0',
      ' M eslint.config.ts\0',
      ' M .oxlintrc.json\0',
      '?? packages/cache/.env\0',
      '?? .lint.env.local\0',
      'R  packages/a/x.json\0packages/a/project.json\0',
      'R  package.json\0old.txt\0',
    ]) {
      expect(steeringFilesOf(status)).not.toStrictEqual([]);
    }
    expect(steeringFilesOf('')).toStrictEqual([]);
    expect(
      steeringFilesOf(' M packages/cache/src/a.ts\0?? packages/cache/test/env.spec.ts\0'),
    ).toStrictEqual([]);
  });

  it('[SCR-07] an unread worktree state and an unread project list run no check (exceptional)', async () => {
    const exec = listing();
    const unread = await checked(exec, LINT, {
      changes: () => async () =>
        Promise.resolve(err(new GitError({ message: 'no git', args: [], stderr: '' }))),
    });
    expect(unread.verdict).toBe('not-run');
    expect(exec.calls).toStrictEqual([]);
    expect((await checked(scriptedExec({ [LIST]: [1] }), LINT)).verdict).toBe('not-run');
  });

  it('[SCR-08] a dropped job is busy, a time limit is time-limit and a failed start is not-run (exceptional)', async () => {
    const ask = { target: 'changed-lint' };
    expect((await checked(answeringExec({ error: 'timeout' }), ask)).verdict).toBe('time-limit');
    expect((await checked(answeringExec({ error: 'failed' }), ask)).verdict).toBe('not-run');
    const dropped = await checked(answeringExec({ error: 'failed' }), ask, {
      droppedText: 'fake failed',
    });
    expect(dropped).toMatchObject({ verdict: 'busy', log: undefined });
  });
});
