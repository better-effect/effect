import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  GitError,
  git,
  gitBytesSync,
  gitRunSync,
  gitSync,
  mergeTree,
} from '../src/airlocks/git.ts';
import type { MergeCommits } from '../src/airlocks/git.ts';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import { stubEnvironment, useIsolatedGit } from '@better-effect/tools-test-support/git-environment';

const INSIDE_WORK_TREE = ['rev-parse', '--is-inside-work-tree'];
const HASH_STDIN = ['hash-object', '--stdin'];
const HELLO_TEXT = 'hello\n';
const HELLO_BLOB_ID = 'ce013625030ba8dba906f756967f9e9ca394464a';
const UNKNOWN_OBJECT = 'deadbeef';
const UNKNOWN_OBJECT_ERROR = 'Not a valid object name';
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
const SILENT_STATUS_1 = `#!/bin/sh\nexit 1\n`;
const SILENT_STATUS_0 = `#!/bin/sh\nexit 0\n`;
const TREE_THEN_STATUS_128 = `#!/bin/sh\necho tree\nexit 128\n`;
const TREE_THEN_SIGNAL = `#!/bin/sh\necho tree\nkill -TERM $$\n`;
const NO_COMMITS: MergeCommits = {
  base: MISSING_COMMIT,
  ours: MISSING_COMMIT,
  theirs: MISSING_COMMIT,
};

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

function onlyGit(script: string): string {
  const bin = folder();
  writeFileSync(path.join(bin, 'git'), script, { mode: EXECUTABLE });
  stubEnvironment({ PATH: bin });
  return bin;
}

useIsolatedGit();

afterEach(() => {
  for (const created of folders.splice(0)) rmSync(created, { recursive: true, force: true });
});

describe('frozen airlocks git', () => {
  it('[FA-01] a git command that succeeds returns its output as an ok value (valid)', async () => {
    const result = await git(repository(), INSIDE_WORK_TREE);
    expect(assertOk(result)).toBe('true\n');
  });

  it('[FA-02] [regression] a git command that ends with a non-zero status returns a GitError that holds its standard error (invalid)', async () => {
    const result = await git(repository(), ['cat-file', '-t', UNKNOWN_OBJECT]);
    const failure = failureOf(result);
    expect(failure?.name).toBe(GIT_ERROR_NAME);
    expect(failure?.message).toContain(UNKNOWN_OBJECT);
    expect(failure?.message.startsWith(`git cat-file -t ${UNKNOWN_OBJECT}: `)).toBe(true);
    expect(failure?.message).toContain(UNKNOWN_OBJECT_ERROR);
  });

  it('[ACL-86] gitBytesSync of a failing command without stderr names the command and the status (exceptional)', () => {
    const dir = folder();
    writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    writeFileSync(path.join(dir, 'b.txt'), 'two\n');
    const failure = failureOf(gitBytesSync(dir, ['diff', '--no-index', '--', 'a.txt', 'b.txt']));
    expect(failure?.message).toBe('git diff --no-index -- a.txt b.txt: ended with status 1');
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
    expect(assertOk(result).trim()).toBe(HELLO_BLOB_ID);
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
    expect(failureOf(result)?.message).toBe('git rev-parse --is-inside-work-tree: broken');
    const calls = readFileSync(path.join(bin, COUNTER_FILE), 'utf8').trim().split('\n');
    expect(calls).toHaveLength(1);
  });

  it('[FA-08] two commits that edit different lines of one file merge into a tree that holds both edits (valid)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(8, LAST_THEIRS) },
    });
    const merged = assertOk(await mergeTree(scene.dir, scene));
    expect(merged.conflicted).toStrictEqual([]);
    const file = assertOk(await git(scene.dir, ['cat-file', '-p', `${merged.tree}:a.txt`]));
    expect(file).toBe(textOf([FIRST_OURS, ...NINE_LINES.slice(1, 8), LAST_THEIRS]));
  });

  it('[FA-09] two commits that edit the same line of one file merge and list that path as conflicted (invalid)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(0, FIRST_THEIRS) },
    });
    const merged = assertOk(await mergeTree(scene.dir, scene));
    expect(merged.conflicted).toStrictEqual(['a.txt']);
  });

  it('[FA-10] only the file that conflicts is listed and the other file in the tree holds the clean merge (valid)', async () => {
    const scene = forked({
      base: { 'a.txt': textOf(NINE_LINES), 'b.txt': textOf(NINE_LINES) },
      ours: { 'a.txt': withLine(0, FIRST_OURS), 'b.txt': withLine(0, FIRST_OURS) },
      theirs: { 'a.txt': withLine(8, LAST_THEIRS), 'b.txt': withLine(0, FIRST_THEIRS) },
    });
    const merged = assertOk(await mergeTree(scene.dir, scene));
    expect(merged.conflicted).toStrictEqual(['b.txt']);
    const clean = assertOk(await git(scene.dir, ['cat-file', '-p', `${merged.tree}:a.txt`]));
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

  it('[FA-18] a merge that ends with status 1 and prints no tree fails with the standard error of git (invalid)', async () => {
    const result = await mergeTree(onlyGit(FAKE_GIT), NO_COMMITS);
    expect(failureOf(result)?.message).toBe('git merge-tree: broken');
  });

  it('[FA-19] a merge that ends with status 1 and prints nothing at all fails and names the status (exceptional)', async () => {
    const result = await mergeTree(onlyGit(SILENT_STATUS_1), NO_COMMITS);
    expect(failureOf(result)?.message).toBe('git merge-tree: ended with status 1');
  });

  it('[FA-20] a merge that ends with status 0 and prints nothing at all fails and names the status (exceptional)', async () => {
    const result = await mergeTree(onlyGit(SILENT_STATUS_0), NO_COMMITS);
    expect(failureOf(result)?.message).toBe('git merge-tree: ended with status 0');
  });

  it('[FA-21] [regression] a merge that prints a tree and ends with status 128 fails and names the status (exceptional)', async () => {
    const result = await mergeTree(onlyGit(TREE_THEN_STATUS_128), NO_COMMITS);
    expect(failureOf(result)?.message).toBe('git merge-tree: ended with status 128');
  });

  it('[FA-22] [regression] a merge when git cannot start returns a GitError failure (exceptional)', async () => {
    const dir = folder();
    stubEnvironment({ PATH: folder() });
    const result = await mergeTree(dir, NO_COMMITS);
    expect(result.kind === 'failure' && result.error instanceof GitError).toBe(true);
    expect(failureOf(result)?.message).toBe('spawnSync git ENOENT');
  });

  it('[FA-23] [regression] a merge that prints a tree before a signal returns a GitError failure (exceptional)', async () => {
    const result = await mergeTree(onlyGit(TREE_THEN_SIGNAL), NO_COMMITS);
    expect(failureOf(result)?.name).toBe(GIT_ERROR_NAME);
    expect(failureOf(result)?.message).toBe('git merge-tree: ended with status null');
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
    assertOk(await mergeTree(scene.dir, scene));
    expect(snapshot(scene.dir)).toStrictEqual(before);
    expect(before.status).toBe('');
    expect(readdirSync(temporary)).toStrictEqual([]);
  });

  it('[ACL-73] git.ts exports no gitBlob, no hashBytes and no realPath, but the sync doors', async () => {
    const names = Object.keys(await import('../src/airlocks/git.ts'));
    expect(names).not.toContain('gitBlob');
    expect(names).not.toContain('hashBytes');
    expect(names).not.toContain('realPath');
    expect(names).toEqual(expect.arrayContaining(['gitSync', 'gitBytesSync', 'gitRunSync']));
  });

  it("[ACL-74] gitSync of an unknown subcommand is a GitError failure with git's stderr", () => {
    const result = gitSync(repository(), ['frobnicate']);
    expect(result.kind === 'failure' && result.error instanceof GitError).toBe(true);
    expect(failureOf(result)?.message).toMatch(
      /^git frobnicate: [\s\S]*not a git command[\s\S]*$/u,
    );
    expect(failureOf(result)?.name).toBe(GIT_ERROR_NAME);
  });

  it('[ACL-74] gitSync of a missing working folder and of a missing git is a failure, never a throw', () => {
    const dir = repository();
    expect(failureOf(gitSync(path.join(folder(), MISSING_FOLDER), INSIDE_WORK_TREE))?.name).toBe(
      GIT_ERROR_NAME,
    );
    stubEnvironment({ PATH: folder() });
    expect(failureOf(gitSync(dir, INSIDE_WORK_TREE))?.name).toBe(GIT_ERROR_NAME);
  });

  it('[ACL-74] gitSync returns the output and feeds the input to git (valid)', () => {
    expect(assertOk(gitSync(repository(), INSIDE_WORK_TREE))).toBe('true\n');
    expect(assertOk(gitSync(repository(), HASH_STDIN, { input: HELLO_TEXT })).trim()).toBe(
      HELLO_BLOB_ID,
    );
  });

  it('[ACL-75] gitBytesSync returns the exact bytes of an object, not decoded text (valid)', () => {
    const dir = repository();
    const bytes = Buffer.from([255, 254, 0, 65]);
    const id = assertOk(gitSync(dir, ['hash-object', '-w', '--stdin'], { input: bytes })).trim();
    expect([...assertOk(gitBytesSync(dir, ['cat-file', 'blob', id]))]).toStrictEqual([...bytes]);
  });

  it("[ACL-75] gitBytesSync of an unknown object is a failure that holds git's stderr (invalid)", () => {
    const failure = failureOf(gitBytesSync(repository(), ['cat-file', '-t', UNKNOWN_OBJECT]));
    expect(failure?.name).toBe(GIT_ERROR_NAME);
    expect(failure?.message).toContain(UNKNOWN_OBJECT);
  });

  it('[ACL-84] gitSync hands the given environment to git (valid)', () => {
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Env Name',
      GIT_AUTHOR_EMAIL: 'env@example.invalid',
    };
    expect(assertOk(gitSync(repository(), ['var', 'GIT_AUTHOR_IDENT'], { env }))).toContain(
      'Env Name <env@example.invalid>',
    );
  });

  it('[ACL-85] gitRunSync reports a non-zero status as a value, so a caller can accept it (exceptional)', () => {
    const dir = folder();
    writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    writeFileSync(path.join(dir, 'b.txt'), 'two\n');
    const ran = assertOk(gitRunSync(dir, ['diff', '--no-index', '--', 'a.txt', 'b.txt']));
    expect(ran.status).toBe(1);
    expect(ran.stdout.toString('utf8')).toContain('+two');
    expect(ran.stderr).toBe('');
  });
});
