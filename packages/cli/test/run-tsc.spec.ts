import { describe, expect, it } from '@rstest/core';
import type { Exec, ExecResult } from '../src/ports.ts';
import { runTsc } from '../src/repair.ts';

const PROJECT = { cwd: '/p', tsconfig: 'tsconfig.json' };

interface Call {
  readonly args: readonly string[];
  readonly cwd: string;
}

interface FakeExec {
  readonly exec: Exec;
  readonly calls: readonly Call[];
}

/** An `exec` port that records each call and answers with a result, or rejects with an error. */
function fakeExec(answer: ExecResult | Error): FakeExec {
  const calls: Call[] = [];
  const exec: Exec = {
    run(_command, args, cwd) {
      calls.push({ args, cwd });
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  return { exec, calls };
}

describe('runTsc', () => {
  it('[RT-01] a type error comes back as a diagnostic (valid)', async () => {
    const answer = {
      code: 2,
      stdout: 'src/a.ts(3,7): error TS2322: Type of x is wrong.',
      stderr: '',
    };
    const { exec, calls } = fakeExec(answer);
    const outcome = await runTsc(PROJECT, { exec });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cwd).toBe('/p');
    expect(calls[0]?.args.slice(-5)).toStrictEqual([
      '--noEmit',
      '--pretty',
      'false',
      '-p',
      'tsconfig.json',
    ]);
    expect(outcome).toStrictEqual({
      result: answer,
      diagnostics: [
        { file: 'src/a.ts', line: 3, column: 7, code: 2322, message: 'Type of x is wrong.' },
      ],
    });
  });

  it('[RT-02] a failure without a diagnostic is returned, not thrown (invalid)', async () => {
    const answer = { code: 1, stdout: '', stderr: 'error: cannot find tsconfig' };
    const { exec } = fakeExec(answer);
    await expect(runTsc(PROJECT, { exec })).resolves.toStrictEqual({
      result: answer,
      diagnostics: [],
    });
  });

  it('[RT-03] a compiler that cannot be started rejects (exceptional)', async () => {
    const error = new Error('spawn tsc ENOENT');
    const { exec } = fakeExec(error);
    await expect(runTsc(PROJECT, { exec })).rejects.toBe(error);
  });
});
