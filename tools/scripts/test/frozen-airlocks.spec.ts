import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { GitError, git } from '../airlocks/git.ts';
import { valueOf } from './support/api-map-results.ts';
import { stubEnvironment, useIsolatedGit } from './support/git-environment.ts';

const INSIDE_WORK_TREE = ['rev-parse', '--is-inside-work-tree'];
const HASH_STDIN = ['hash-object', '--stdin'];
const HELLO_TEXT = 'hello\n';
const HELLO_BLOB_ID = 'ce013625030ba8dba906f756967f9e9ca394464a';
const UNKNOWN_OBJECT = 'deadbeef';
const MISSING_FOLDER = 'absent';
const COUNTER_FILE = 'calls.txt';
const FAKE_GIT = `#!/bin/sh\necho call >> "$(dirname "$0")/${COUNTER_FILE}"\necho broken >&2\nexit 1\n`;
const EXECUTABLE = 0o755;
const GIT_ERROR_NAME = 'GitError';

const folders: string[] = [];

function folder(): string {
  const created = mkdtempSync(path.join(tmpdir(), 'frozen-airlocks-'));
  folders.push(created);
  return created;
}

function repository(): string {
  const dir = folder();
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  return dir;
}

function failureOf<A>(
  result: Result<A, GitError>,
): { readonly name: string; readonly message: string } | undefined {
  return result.kind === 'failure'
    ? { name: result.error.name, message: result.error.message }
    : undefined;
}

useIsolatedGit();

afterEach(() => {
  for (const created of folders.splice(0)) rmSync(created, { recursive: true, force: true });
});

describe('frozen airlocks git', () => {
  it('[FA-01] a git command that succeeds returns its output as an ok value (valid)', async () => {
    const result = await git(repository(), INSIDE_WORK_TREE);
    expect(valueOf(result)).toBe('true\n');
  });

  it('[FA-02] a git command that ends with a non-zero status returns a GitError that holds its standard error (invalid)', async () => {
    const result = await git(repository(), ['cat-file', '-t', UNKNOWN_OBJECT]);
    const failure = failureOf(result);
    expect(failure?.name).toBe(GIT_ERROR_NAME);
    expect(failure?.message).toContain(UNKNOWN_OBJECT);
  });

  it('[FA-03] a working folder that does not exist returns a GitError and does not reject (exceptional)', async () => {
    const result = await git(path.join(folder(), MISSING_FOLDER), INSIDE_WORK_TREE);
    expect(failureOf(result)?.name).toBe(GIT_ERROR_NAME);
  });

  it('[FA-04] a git that is not found returns a GitError and does not reject (exceptional)', async () => {
    const dir = repository();
    stubEnvironment({ PATH: folder() });
    const result = await git(dir, INSIDE_WORK_TREE);
    expect(failureOf(result)?.name).toBe(GIT_ERROR_NAME);
  });

  it('[FA-05] the input is read by git from its standard input (valid)', async () => {
    const result = await git(repository(), HASH_STDIN, HELLO_TEXT);
    expect(valueOf(result).trim()).toBe(HELLO_BLOB_ID);
  });

  it('[FA-06] the failure is an instance of GitError named GitError (valid)', async () => {
    const result = await git(path.join(folder(), MISSING_FOLDER), INSIDE_WORK_TREE);
    expect(result.kind === 'failure' && result.error instanceof GitError).toBe(true);
    expect(new GitError({ message: 'x' }).name).toBe(GIT_ERROR_NAME);
  });

  it('[FA-07] a failing git command runs once and is never retried (exceptional)', async () => {
    const bin = folder();
    const script = path.join(bin, 'git');
    writeFileSync(script, FAKE_GIT, { mode: EXECUTABLE });
    stubEnvironment({ PATH: bin });
    const result = await git(bin, INSIDE_WORK_TREE);
    expect(failureOf(result)?.message).toContain('broken');
    const calls = readFileSync(path.join(bin, COUNTER_FILE), 'utf8').trim().split('\n');
    expect(calls).toHaveLength(1);
  });
});
