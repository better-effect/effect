import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath, pid } from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { USAGE } from '../agent-director/src/cli.ts';
import { sampleConfig } from './support/agent-director/fixtures.ts';

const PROJECT = path.resolve(import.meta.dirname, '..');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const MAIN = path.join(PROJECT, 'agent-director/src/main.ts');
const NO_HC_PATH = path.dirname(execPath);
const REPOSITORY_FILE = 'process/repository.md';

interface Ended {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

let work = '';

function started(
  args: readonly string[],
  over: { readonly cwd?: string; readonly path?: string } = {},
): Ended {
  const ended = spawnSync(execPath, [SOURCE_CONDITION, MAIN, ...args], {
    cwd: over.cwd ?? PROJECT,
    encoding: 'utf8',
    env: { PATH: over.path ?? NO_HC_PATH, AGENT_DIRECTOR_HOME: path.join(work, 'home') },
  });
  return { status: ended.status, stdout: ended.stdout, stderr: ended.stderr };
}

function toolOf(name: string): string {
  const found = spawnSync('which', [name], { encoding: 'utf8' }).stdout.trim();
  return found;
}

function limitedPath(): string {
  const bin = path.join(work, 'bin');
  mkdirSync(bin, { recursive: true });
  for (const tool of ['git', 'bash']) symlinkSync(toolOf(tool), path.join(bin, tool));
  symlinkSync(execPath, path.join(bin, 'node'));
  return bin;
}

function repository(): { readonly repo: string; readonly config: string } {
  const repo = path.join(work, 'repo');
  mkdirSync(path.join(repo, 'process'), { recursive: true });
  spawnSync('git', ['init', '-q'], { cwd: repo });
  writeFileSync(path.join(repo, REPOSITORY_FILE), '- `R`: `owner/name`.\n');
  const config = path.join(work, 'agent-director.json');
  writeFileSync(config, JSON.stringify({ ...sampleConfig(), repositoryFile: REPOSITORY_FILE }));
  return { repo, config };
}

function porcelain(repo: string): string {
  return spawnSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).stdout;
}

beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'agent-director-main-'));
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

describe('main: unit tests generated from this BDD description: Given the entry started as a process, When it gets help, a wrong flag, a machine with no hc or a live lock, Then it ends with 0, 2, 1 or 5 and leaves nothing behind', () => {
  it('[AD-MAIN-01] --help ends with 0 and prints the usage, with no hc on PATH (valid)', () => {
    expect(started(['--help'])).toStrictEqual({ status: 0, stdout: `${USAGE}\n`, stderr: '' });
    expect(started(['-h'])).toStrictEqual({ status: 0, stdout: `${USAGE}\n`, stderr: '' });
  });

  it('[AD-MAIN-02] an unknown flag ends with 2 (invalid)', () => {
    const ended = started(['--nope']);
    expect(ended.status).toBe(2);
    expect(ended.stdout).toBe(`${USAGE}\n`);
    expect(ended.stderr.startsWith("contribute: Unknown option '--nope'")).toBe(true);
  });

  it('[AD-MAIN-03] in a temporary git repository with no hc and no gh on PATH: exit 1, stderr holds the install fix, no lock stays, and git status of the repository is unchanged (invalid)', () => {
    const { repo, config } = repository();
    const before = porcelain(repo);
    const ended = started(['--config', config], { cwd: repo, path: limitedPath() });
    expect(ended.status).toBe(1);
    expect(ended.stderr).toContain('install herdr-core (the hc command)');
    expect(ended.stdout).toContain(
      'FAIL herdr-core installed: hc is not installed. Fix: install herdr-core (the hc command)',
    );
    expect(existsSync(path.join(work, 'home', 'director.lock'))).toBe(false);
    expect(porcelain(repo)).toBe(before);
  });

  it('[AD-MAIN-04] a lock file with the pid of the test process: exit 5 with that pid (exceptional)', () => {
    const { repo, config } = repository();
    mkdirSync(path.join(work, 'home'), { recursive: true });
    writeFileSync(path.join(work, 'home', 'director.lock'), String(pid));
    const ended = started(['--config', config], { cwd: repo, path: limitedPath() });
    expect(ended.status).toBe(5);
    expect(ended.stderr).toContain(`pid ${String(pid)}`);
    expect(existsSync(path.join(work, 'home', 'director.lock'))).toBe(true);
  });

  it('[AD-MAIN-05] the usage names every flag of the command (valid)', () => {
    for (const flag of [
      '--setup',
      '--dry-run',
      '--once',
      '--status',
      '--stop',
      '--check-core',
      '--first',
      '--only',
      '--jobs',
      '--hc',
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
