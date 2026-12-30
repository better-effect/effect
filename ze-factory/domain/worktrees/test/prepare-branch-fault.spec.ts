import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { scriptedExec, stopper } from '@better-effect/zf-testkit';
import { HOOK_FILE, prepareWorktree } from '../src/prepare.ts';
import { branchFaultLines, branchFaultOf } from '../src/prepare-branch-fault.ts';

const WORKTREE = '/main/.worktrees/red-12';
const ALL = {
  worktree: WORKTREE,
  mainClone: '/main',
  nxCacheFolder: '.nx/cache',
  runDir: '/main/scratch/run',
  times: { stepMs: {}, attempts: 3 },
};
const HOOKED = { [`${WORKTREE}/${HOOK_FILE}`]: 'hook' };
const BUILD_LINT = 'pnpm nx run-many -t build -p lint,core';
const SPEC = 'packages/kernel/test/guards.spec.ts';
const TYPE_ERROR = `test/guards.spec.ts(12,7): error TS2353: Object literal may only specify known properties`;

function preparedWith(changed: readonly string[] | undefined, stdout = TYPE_ERROR) {
  const exec = scriptedExec({ [BUILD_LINT]: [1, 1, 1] }, { stdout: { [BUILD_LINT]: stdout } });
  const input = { ...ALL, signal: stopper().signal, ...(changed === undefined ? {} : { changed }) };
  return { exec, done: run(prepareWorktree(exec, memoryFolder(HOOKED), input)) };
}

describe('a prepare that fails on the branch: unit tests generated from this BDD description: Given a worktree whose branch changes files, When a build step of the prepare fails with an error line that names one of those files, Then the step is not tried again, the other steps run and the prepare is ready with a text that names the command, the lines and the log (PBF-01), an error that names no file of the branch fails the prepare after one attempt, since a compile error is not transient (PBF-02), a prepare with no list of changed files fails as before (PBF-03), and the reader takes only error lines, by the full path or a tail of two or more parts, and no line when the branch changed nothing (PBF-04, PBF-05)', () => {
  it('[PBF-01] a type error in a spec of the branch makes the prepare ready with the fault text after one attempt, and the later steps still run (valid)', async () => {
    const { exec, done } = preparedWith([SPEC]);
    const out = valueOf(await done);
    expect(out.kind).toBe('ready');
    const fault = out.kind === 'ready' ? (out.branchFault ?? '') : '';
    expect(fault).toContain('# The prepare failed on your branch: fix it');
    expect(fault).toContain(`The command \`${BUILD_LINT}\` failed.`);
    expect(fault).toContain(TYPE_ERROR);
    expect(fault).toContain('/main/scratch/run/logs/prepare-2.log');
    const lines = exec.calls.map((call) => [call.command, ...call.args].join(' '));
    expect(lines.filter((line) => line === BUILD_LINT)).toHaveLength(1);
    expect(lines.at(-1)).toBe('pnpm run prepare');
  });

  it('[PBF-02] a build error that names no file of the branch fails the prepare after one attempt, since a compile error is no transient fault (invalid)', async () => {
    const { exec, done } = preparedWith(['packages/other/src/a.ts']);
    const out = valueOf(await done);
    expect(out).toMatchObject({ kind: 'failed', cause: `prepare-failed: ${BUILD_LINT}` });
    const builds = exec.calls.filter(
      (call) => call.args.join(' ') === 'nx run-many -t build -p lint,core',
    );
    expect(builds).toHaveLength(1);
  });

  it('[PBF-03] a prepare with no list of changed files keeps the failure of today (exceptional)', async () => {
    const { done } = preparedWith(undefined);
    expect(valueOf(await done)).toMatchObject({ kind: 'failed' });
  });

  it('[PBF-04] the reader takes error lines that name a changed file by its full path or a tail of two parts, and skips other lines (valid, invalid)', () => {
    const output = [
      'some progress line about test/guards.spec.ts',
      TYPE_ERROR,
      `${SPEC}:3:1 error no-shadow`,
      'src/other.ts(1,1): error TS1005',
    ].join('\n');
    expect(branchFaultLines(output, [SPEC, ''])).toStrictEqual([
      TYPE_ERROR,
      `${SPEC}:3:1 error no-shadow`,
    ]);
    expect(branchFaultLines(output, ['packages/kernel/test/other.spec.ts'])).toStrictEqual([]);
  });

  it('[PBF-05] no changed file, a run that did not start and a step that is no build tool give no fault (exceptional)', () => {
    expect(branchFaultLines(TYPE_ERROR, [])).toStrictEqual([]);
    const failedRun = { kind: 'ran', output: { code: 1, stdout: TYPE_ERROR, stderr: '' } } as const;
    expect(branchFaultOf([SPEC], { kind: 'error', text: 'boom' }, ['nx'], 'log')).toBeUndefined();
    expect(branchFaultOf([SPEC], failedRun, ['install'], 'log')).toBeUndefined();
    expect(branchFaultOf(undefined, failedRun, ['nx'], 'log')).toBeUndefined();
    expect(branchFaultOf([SPEC], failedRun, ['nx', 'run'], 'log')).toContain(TYPE_ERROR);
  });
});
