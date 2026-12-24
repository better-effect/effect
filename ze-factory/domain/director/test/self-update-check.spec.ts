import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { GitError, serialLock } from '@better-effect/zf-model';
import { fakeGit, scriptedExec } from '@better-effect/zf-testkit';
import type { FakeGit, ScriptedExec } from '@better-effect/zf-testkit';
import {
  BAD_COMMIT_PROBLEM,
  CHECK_INSTALL_MS,
  CHECK_REMOVE_MS,
  CHECK_START_MS,
  checkNewCode,
} from '../src/self-update-check.ts';
import type { CodeCheck, CodeCheckPorts } from '../src/self-update-check.ts';

const SHA = 'b'.repeat(40);
const FOLDER = '/main/.worktrees/self-update-check';
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline --ignore-scripts';
const START = 'pnpm contribute --dry-start';
const CLEAR = `rm -rf -- ${FOLDER}`;

function portsOf(
  exec: ScriptedExec,
  git: FakeGit = fakeGit({ remote: { 'origin/main': SHA } }),
): CodeCheckPorts & { readonly git: FakeGit } {
  return { git, exec, lock: serialLock(), folder: FOLDER, baseRef: 'origin/main' };
}

async function checked(ports: CodeCheckPorts): Promise<CodeCheck | undefined> {
  const result = await run(checkNewCode(ports));
  return result.kind === 'ok' ? result.value : undefined;
}

const namesOf = (exec: ScriptedExec): readonly string[] =>
  exec.calls.map((call) => [call.command, ...call.args].join(' '));

const methodsOf = (git: FakeGit): readonly string[] => git.calls.map((call) => call.method);

describe('self update check: unit tests generated from this BDD description: Given a base ref with newer code, When the runner checks that code before a restart, Then it checks the exact commit out in a folder of its own, installs there and makes the dry start of the new code, and removes the folder; When the install or the dry start fails, Then the problems are named and the later commands do not run; When git gives no commit or no worktree, Then no command of the new code runs; When the supervisor went back from the commit, Then it is refused', () => {
  it('[ADSU-31] a good commit is installed and dry started in its own folder with a limit for each, and the folder goes (valid)', async () => {
    const exec = scriptedExec();
    const ports = portsOf(exec);
    expect(await checked(ports)).toStrictEqual({ sha: SHA, problems: [] });
    expect(namesOf(exec)).toStrictEqual([CLEAR, INSTALL, START, CLEAR]);
    expect(exec.calls.map((call) => call.cwd)).toStrictEqual([
      undefined,
      FOLDER,
      FOLDER,
      undefined,
    ]);
    expect(exec.calls.map((call) => call.timeout)).toStrictEqual([
      CHECK_REMOVE_MS,
      CHECK_INSTALL_MS,
      CHECK_START_MS,
      CHECK_REMOVE_MS,
    ]);
    expect(methodsOf(ports.git).filter((name) => name.endsWith('Worktree'))).toStrictEqual([
      'addWorktree',
      'removeWorktree',
    ]);
  });

  it('[ADSU-32] a failed install starts no dry start, and a failed dry start gives the lines that the new code named (invalid)', async () => {
    const broken = scriptedExec({ [INSTALL]: [1] }, { stdout: { [INSTALL]: 'a\nno lockfile\n' } });
    const first = await checked(portsOf(broken));
    expect(first?.problems).toStrictEqual([
      'pnpm install of the new code ended with code 1: a | no lockfile',
    ]);
    expect(namesOf(broken)).toStrictEqual([CLEAR, INSTALL, CLEAR]);
    const refusing = scriptedExec(
      { [START]: [1] },
      { stdout: { [START]: '> contribute\ndry-start: the run of #7: bad\n' } },
    );
    const ports = portsOf(refusing);
    expect((await checked(ports))?.problems).toStrictEqual(['the run of #7: bad']);
    expect(methodsOf(ports.git)).toContain('removeWorktree');
  });

  it('[ADSU-33] a command that does not end in time is a problem (exceptional)', async () => {
    const exec = scriptedExec({}, { errors: { [START]: ['timeout'] } });
    expect((await checked(portsOf(exec)))?.problems[0]).toContain(
      'the dry start of the new code failed: fake timeout',
    );
  });

  it('[ADSU-34] a base ref with no commit and a worktree that git refuses run no command (exceptional)', async () => {
    const exec = scriptedExec();
    const none = await checked(portsOf(exec, fakeGit({ remote: {} })));
    expect(none).toStrictEqual({ sha: undefined, problems: ['origin/main names no commit'] });
    const git: FakeGit = {
      ...fakeGit({ remote: { 'origin/main': SHA } }),
      addWorktree: () => async () =>
        Promise.resolve(err(new GitError({ message: 'disk full', args: [], stderr: '' }))),
    };
    const refused = await checked(portsOf(exec, git));
    expect(refused?.sha).toBe(SHA);
    expect(refused?.problems[0]).toContain('the new code has no worktree');
    expect(namesOf(exec)).toStrictEqual([CLEAR]);
  });

  it('[ADSU-35] a folder that an ended check left is removed before the new one is added (exceptional)', async () => {
    const ports = portsOf(scriptedExec());
    await run(ports.git.addWorktree({ kind: 'detached', path: FOLDER, commitish: SHA }));
    expect((await checked(ports))?.problems).toStrictEqual([]);
    expect(methodsOf(ports.git).filter((name) => name.endsWith('Worktree'))).toStrictEqual([
      'addWorktree',
      'removeWorktree',
      'addWorktree',
      'removeWorktree',
    ]);
  });

  it('[ADSU-48] a commit that the supervisor went back from is refused with no folder and no command, and the next commit is checked (invalid)', async () => {
    const exec = scriptedExec();
    const refused = await checked({ ...portsOf(exec), bad: SHA });
    expect(refused).toStrictEqual({ sha: SHA, problems: [BAD_COMMIT_PROBLEM] });
    expect(exec.calls).toStrictEqual([]);
    const next = await checked({ ...portsOf(exec), bad: 'c'.repeat(40) });
    expect(next?.problems).toStrictEqual([]);
  });
});
