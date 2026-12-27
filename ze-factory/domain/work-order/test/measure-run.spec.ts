import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, scriptedExec, stopper } from '@better-effect/zf-testkit';
import { MEASURE_LIMIT_MS } from '../src/measure-kit.ts';
import { ranIn, statusOf } from '../src/measure-run.ts';
import type { ScratchContext } from '../src/scratch-request.ts';

function contextWith(exec: ScratchContext['exec'], measureMs?: number): ScratchContext {
  return {
    git: fakeGit(),
    exec,
    files: memoryFolder(),
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    signal: stopper().signal,
    ...(measureMs === undefined ? {} : { measureMs }),
  };
}

describe('one command of a measurement: unit tests generated from this BDD description: Given a room, When a measurement runs its command, Then it runs there with the time limit of the context or the default (MSR-01), an exit code that is not 0 is a status and no failure (MSR-02), and a command that cannot run says so (MSR-03)', () => {
  it('[MSR-01] the command runs in the room with the limit (valid)', async () => {
    const exec = scriptedExec();
    const ran = valueOf(await run(ranIn(contextWith(exec, 5000), '/room', 'tool', ['a'])));
    await run(ranIn(contextWith(exec), '/room', 'tool', ['b']));
    expect(statusOf(ran)).toBe('ran, exit code 0');
    expect(exec.calls.map((call) => [call.cwd, call.timeout])).toStrictEqual([
      ['/room', 5000],
      ['/room', MEASURE_LIMIT_MS],
    ]);
  });

  it('[MSR-02] another exit code is the status (invalid)', async () => {
    const exec = scriptedExec({ 'tool a': [3] });
    const ran = valueOf(await run(ranIn(contextWith(exec), '/room', 'tool', ['a'])));
    expect(statusOf(ran)).toBe('ran, exit code 3');
  });

  it('[MSR-03] a command that cannot run gives the reason (exceptional)', async () => {
    const exec = scriptedExec({}, { errors: { 'tool a': ['timeout'] } });
    const ran = valueOf(await run(ranIn(contextWith(exec), '/room', 'tool', ['a'])));
    expect(statusOf(ran)).toMatch(/^not run: /u);
  });
});
