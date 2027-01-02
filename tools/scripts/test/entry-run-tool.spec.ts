import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NamedError, op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { runTool } from '../../../packages/tools/entry/src/index.ts';

const CHILD_PATH = path.join(import.meta.dirname, 'support/run-tool-child.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CHILD_TIMEOUT_MS = 30_000;
const MAIN_RAN_MARKER = 'main-ran';
const REJECTED_CODES = ['0', '1.5', '256', '-1'];

class FirstFailure extends NamedError('FirstFailure')<{ readonly message: string }> {}
class SecondFailure extends NamedError('SecondFailure')<{ readonly message: string }> {}

interface ChildRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

interface ChildOptions {
  readonly args?: readonly string[];
  readonly cwd?: string;
  readonly code?: string;
}

function runChild(scenario: string, options: ChildOptions = {}): ChildRun {
  const child = spawnSync(
    process.execPath,
    [SOURCE_CONDITION, CHILD_PATH, ...(options.args ?? [])],
    {
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS,
      cwd: options.cwd,
      env: { ...process.env, RUN_TOOL_SCENARIO: scenario, RUN_TOOL_CODE: options.code ?? '' },
    },
  );
  return { status: child.status, stdout: child.stdout, stderr: child.stderr };
}

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

function mapsEveryErrorName(): void {
  const twoFailures = op<{ errors: FirstFailure | SecondFailure }>('twoFailures')((context) =>
    context.fail(new FirstFailure({ message: 'first' })),
  );
  const cannotFail = op('cannotFail')(async () => {
    await Promise.resolve();
  });
  runTool(twoFailures, { FirstFailure: 2, SecondFailure: 3 });
  runTool(cannotFail, {});
  // @ts-expect-error -- SecondFailure has no exit code, runTool must refuse it
  runTool(twoFailures, { FirstFailure: 2 });
}

describe('runTool', () => {
  it('[TRN-01] a main that succeeds exits with 0 and prints nothing', () => {
    const run = runChild('ok');
    expect(run.status).toBe(0);
    expect(run.stdout).toBe('');
    expect(run.stderr).toBe('');
  });

  it('[TRN-02] main gets the arguments after the script and the working folder', () => {
    const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'run-tool-')));
    try {
      const run = runChild('echo', { args: ['a', 'b'], cwd: folder });
      expect(run.status).toBe(0);
      expect(JSON.parse(run.stdout)).toStrictEqual({ args: ['a', 'b'], cwd: folder });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('[TRN-03] each mapped failure exits with its own code', () => {
    expect(runChild('fail-a').status).toBe(2);
    expect(runChild('fail-b').status).toBe(3);
  });

  it('[TRN-04] a failure prints one line with its name and message', () => {
    const run = runChild('fail-a');
    expect(run.stderr.trimEnd().split('\n')).toStrictEqual(['FailureA: a-marker']);
  });

  it('[TRN-05] a failure with no mapped code exits with 1 and says so', () => {
    const run = runChild('unmapped');
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('FailureC');
    expect(run.stderr).toContain('no exit code is mapped');
  });

  it('[TRN-06] a main that throws exits with 1 and prints its stack once', () => {
    const run = runChild('defect');
    expect(run.status).toBe(1);
    expect(occurrences(run.stderr, 'TypeError: defect-marker')).toBe(1);
  });

  it('[TRN-07] a code of 0, 1.5, 256 or -1 is rejected before main runs', () => {
    for (const code of REJECTED_CODES) {
      const run = runChild('bad-code', { code });
      expect(run.status).toBe(1);
      expect(run.stdout).not.toContain(MAIN_RAN_MARKER);
      expect(run.stderr).toContain('RangeError');
      expect(run.stderr).toContain('FailureA');
    }
  });

  it('[TRN-08] runTool installs no signal listener', () => {
    const run = runChild('listeners');
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout)).toStrictEqual({ SIGINT: 0, SIGTERM: 0, SIGHUP: 0 });
  });

  it('[TRN-09] [regression] the exit code map must name every error of main, and an empty map fits a main that cannot fail', () => {
    expect(mapsEveryErrorName).toBeTypeOf('function');
  });

  it('[TRN-28] a tool that asks for the default signals has one listener each for SIGINT and SIGTERM, and none for SIGHUP', () => {
    const run = runChild('default-signals');
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout)).toStrictEqual({ SIGINT: 1, SIGTERM: 1, SIGHUP: 0 });
    expect(run.stderr).toBe('');
  });

  it('[TRN-29] a tool that asks for the default signals and gets SIGINT exits with 130 and prints nothing', () => {
    expect(runChild('interrupted')).toStrictEqual({ status: 130, stdout: '', stderr: '' });
  });

  it('[TRN-30] with report false a failure keeps its mapped code and only the output of the tool, and a defect exits with 1 and prints nothing', () => {
    expect(runChild('own-text')).toStrictEqual({
      status: 2,
      stdout: 'own-output\n',
      stderr: 'own-failure\n',
    });
    expect(runChild('own-text-defect')).toStrictEqual({ status: 1, stdout: '', stderr: '' });
  });
});
