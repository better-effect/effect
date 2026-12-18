import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { USAGE } from '../agent-director/src/cli.ts';
import { NOT_BUILT } from '../agent-director/src/main.ts';

const PROJECT = path.resolve(import.meta.dirname, '..');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const MAIN = path.join(PROJECT, 'agent-director/src/main.ts');
const NO_HERDR_PATH = path.dirname(execPath);

interface Ended {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function started(args: readonly string[]): Ended {
  const ended = spawnSync(execPath, [SOURCE_CONDITION, MAIN, ...args], {
    cwd: PROJECT,
    encoding: 'utf8',
    env: { PATH: NO_HERDR_PATH },
  });
  return { status: ended.status, stdout: ended.stdout, stderr: ended.stderr };
}

describe('main: unit tests generated from this BDD description: Given the entry, When it starts with help, Then it prints the usage and ends with 0 without herdr', () => {
  it('[ADMN-01] --help prints the usage and ends with 0 when no herdr is on the path', () => {
    expect(started(['--config', 'agent-director.json', '--help'])).toStrictEqual({
      status: 0,
      stdout: `${USAGE}\n`,
      stderr: '',
    });
  });

  it('[ADMN-02] -h does the same', () => {
    expect(started(['-h'])).toStrictEqual({ status: 0, stdout: `${USAGE}\n`, stderr: '' });
  });

  it('[ADMN-03] a start with no help flag ends with 2 and names the missing build', () => {
    const ended = started(['--config', 'agent-director.json']);
    expect(ended.status).toBe(2);
    expect(ended.stdout).toBe('');
    expect(ended.stderr).toBe(`contribute: ${NOT_BUILT}. Fix: run pnpm contribute --help\n`);
  });

  it('[ADMN-04] the usage names every flag of the command', () => {
    for (const flag of [
      '--setup',
      '--dry-run',
      '--once',
      '--status',
      '--stop',
      '--check-herdr',
      '--first',
      '--only',
      '--jobs',
      '--herdr',
      '--base-ref',
      '--config',
      '--max-items',
      '--max-items-per-slot',
      '--max-minutes',
      '--max-prs',
      '--help',
    ]) {
      expect(USAGE).toContain(flag);
    }
  });
});
