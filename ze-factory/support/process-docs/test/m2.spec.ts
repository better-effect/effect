import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { USAGE as PICK_USAGE } from '@better-effect/tools-pick';
import { TRACE_USAGE, USAGE as DOCS_USAGE } from '../src/index.ts';

const PROJECT = path.resolve(import.meta.dirname, '..');
const PICK_PROJECT = path.resolve(import.meta.dirname, '../../pick');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const EXIT_USAGE = 2;
const PICK_MAIN = path.join(PICK_PROJECT, 'src/main.ts');
const DOCS_MAIN = path.join(PROJECT, 'src/main.ts');
const TRACE_MAIN = path.join(PROJECT, 'src/trace-main.ts');

interface Ended {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const COLOR_VARIABLES: ReadonlySet<string> = new Set(['FORCE_COLOR', 'NO_COLOR']);

function withoutColorVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !COLOR_VARIABLES.has(name)));
}

function cli(main: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): Ended {
  const ended = spawnSync(execPath, [SOURCE_CONDITION, main, ...args], {
    cwd: PROJECT,
    encoding: 'utf8',
    env: withoutColorVariables(env),
  });
  return { status: ended.status, stdout: ended.stdout, stderr: ended.stderr };
}

describe('[m2] the legacy commands after the move', () => {
  it('[M2-01] pick with an unknown flag keeps the usage exit and prints only the usage line', () => {
    expect(cli(PICK_MAIN, ['--worker', 'w1', '--bogus'])).toStrictEqual({
      status: EXIT_USAGE,
      stdout: '',
      stderr: `${PICK_USAGE}\n`,
    });
  });

  it('[M2-02] process-docs with an argument keeps the usage exit', () => {
    expect(cli(DOCS_MAIN, ['--bogus'])).toStrictEqual({
      status: EXIT_USAGE,
      stdout: '',
      stderr: `${DOCS_USAGE}\n`,
    });
  });

  it('[M2-03] process-trace without a folder, or with a second argument, keeps the usage exit', () => {
    const usage = { status: EXIT_USAGE, stdout: '', stderr: `${TRACE_USAGE}\n` };
    expect(cli(TRACE_MAIN, [])).toStrictEqual(usage);
    expect(cli(TRACE_MAIN, ['logs', 'extra'])).toStrictEqual(usage);
  });

  it('[M2-04] pick with an unknown flag prints only the usage line when both color variables are set', () => {
    const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: '1', NO_COLOR: '1' };
    expect(cli(PICK_MAIN, ['--worker', 'w1', '--bogus'], env)).toStrictEqual({
      status: EXIT_USAGE,
      stdout: '',
      stderr: `${PICK_USAGE}\n`,
    });
  });
});
