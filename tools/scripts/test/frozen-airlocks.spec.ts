import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { GitError, git, mergeTree } from '../airlocks/git.ts';
import type { MergeCommits } from '../airlocks/git.ts';
import { valueOf } from './support/api-map-results.ts';
import { stubEnvironment, useIsolatedGit } from './support/git-environment.ts';

const INSIDE_WORK_TREE = ['rev-parse', '--is-inside-work-tree'];
const HASH_STDIN = ['hash-object', '--stdin'];
const HELLO_TEXT = 'hello\n';
const HELLO_BLOB_ID = 'ce013625030ba8dba906f756967f9e9ca394464a';
const UNKNOWN_OBJECT = 'deadbeef';
const MISSING_FOLDER = 'absent';
const COUNTER_FILE = 'git.calls';
const FAKE_GIT = `#!/bin/sh\necho call >> "$0.calls"\necho broken >&2\nexit 1\n`;
const EXECUTABLE = 0o755;
const GIT_ERROR_NAME = 'GitError';
const MISSING_COMMIT = 'deadbeef'.repeat(5);
const NINE_LINES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const FIRST_OURS = 'one by ours';
const LAST_THEIRS = 'nine by theirs';
const FIRST_THEIRS = 'one by theirs';
const MERGE_COMMAND = 'merge-tree';
const AUTHOR = ['-c', 'user.name=Frozen Airlocks', '-c', 'user.email=airlocks@example.invalid'];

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

type Files = Readonly<Record<string, string>>;

interface Forked extends MergeCommits {
  readonly dir: string;
}

function textOf(lines: readonly string[]): string {
  return `${lines.join('\n')}\n`;
}

function withLine(index: number, line: string): string {
  return textOf(NINE_LINES.map((original, at) => (at === index ? line : original)));
}

function commitFiles(dir: string, files: Files, message: string): string {
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  execFileSync('git', ['add', ...Object.keys(files)], { cwd: dir });
  execFileSync('git', [...AUTHOR, 'commit', '-q', '-m', message], { cwd: dir });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
}

function forked(versions: {
  readonly base: Files;
  readonly ours: Files;
  readonly theirs: Files;
}): Forked {
  const dir = repository();
  const base = commitFiles(dir, versions.base, 'base');
  execFileSync('git', ['checkout', '-q', '-b', 'ours'], { cwd: dir });
  const ours = commitFiles(dir, versions.ours, 'ours');
  execFileSync('git', ['checkout', '-q', 'main'], { cwd: dir });
  execFileSync('git', ['checkout', '-q', '-b', 'theirs'], { cwd: dir });
  const theirs = commitFiles(dir, versions.theirs, 'theirs');
  execFileSync('git', ['checkout', '-q', 'main'], { cwd: dir });
  return { dir, base, ours, theirs };
}

function snapshot(dir: string): { readonly status: string; readonly refs: string } {
  const read = (args: readonly string[]): string =>
    execFileSync('git', [...args], { cwd: dir, encoding: 'utf8' });
  return { status: read(['status', '--porcelain']), refs: read(['for-each-ref']) };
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

  it('[FA-08] two commits that edit different lines of one file merge into a tree that holds both edits (valid)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(8, LAST_THEIRS) },
    });
    const merged = valueOf(await mergeTree(scene.dir, scene));
    expect(merged.conflicted).toStrictEqual([]);
    const file = valueOf(await git(scene.dir, ['cat-file', '-p', `${merged.tree}:a.txt`]));
    expect(file).toBe(textOf([FIRST_OURS, ...NINE_LINES.slice(1, 8), LAST_THEIRS]));
  });

  it('[FA-09] two commits that edit the same line of one file merge and list that path as conflicted (invalid)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(0, FIRST_THEIRS) },
    });
    const merged = valueOf(await mergeTree(scene.dir, scene));
    expect(merged.conflicted).toStrictEqual(['a.txt']);
  });

  it('[FA-10] only the file that conflicts is listed and the other file in the tree holds the clean merge (valid)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES), 'b.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS), 'b.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(8, LAST_THEIRS), 'b.txt': withLine(0, FIRST_THEIRS) },
    });
    const merged = valueOf(await mergeTree(scene.dir, scene));
    expect(merged.conflicted).toStrictEqual(['b.txt']);
    const clean = valueOf(await git(scene.dir, ['cat-file', '-p', `${merged.tree}:a.txt`]));
    expect(clean).toBe(textOf([FIRST_OURS, ...NINE_LINES.slice(1, 8), LAST_THEIRS]));
  });

  it('[FA-11] a commit id that does not exist returns a GitError that names the command and does not reject (exceptional)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(8, LAST_THEIRS) },
    });
    const result = await mergeTree(scene.dir, { ...scene, theirs: MISSING_COMMIT });
    const failure = failureOf(result);
    expect(failure?.name).toBe(GIT_ERROR_NAME);
    expect(failure?.message).toContain(MERGE_COMMAND);
  });

  it('[FA-12] the merge changes no file in the working tree, no ref and nothing in the temporary folder (exceptional)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(8, LAST_THEIRS) },
    });
    const temporary = folder();
    stubEnvironment({ TMPDIR: temporary });
    const before = snapshot(scene.dir);
    valueOf(await mergeTree(scene.dir, scene));
    expect(snapshot(scene.dir)).toStrictEqual(before);
    expect(before.status).toBe('');
    expect(readdirSync(temporary)).toStrictEqual([]);
  });
});
