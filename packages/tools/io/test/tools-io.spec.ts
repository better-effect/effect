import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import {
  entryKind,
  git,
  GIT_OUTPUT_LIMIT,
  listEntries,
  makeDirectory,
  mapIoError,
  MISSING_CODE,
  NOT_DIRECTORY_CODE,
  parseJson,
  pathExists,
  readBytes,
  readJsonFile,
  readText,
  realPath,
  removePath,
  REPOSITORY_LOCAL_VARIABLES,
  ToolIoError,
  writeFile,
} from '../src/index.ts';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import { fixtureGit, isolatedGitEnvironment } from '@better-effect/tools-test-support/isolated-git';

const MISSING_NAME = 'absent';
const IS_DIRECTORY_CODE = 'EISDIR';
const NOT_UTF8: readonly number[] = [255, 254, 0, 65];
const LOCKED_MODE = 0o000;
const OPEN_MODE = 0o700;
const ROOT_USER_ID = 0;
const NAME_LIMIT = 300;

let root = '';

function failureOf<A>(result: SyncResult<A, ToolIoError>): ToolIoError | undefined {
  return result.kind === 'failure' ? result.error : undefined;
}

function treeWith(files: Readonly<Record<string, string>>): string {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

function initRepo(): void {
  fixtureGit(root, ['init', '--quiet'], isolatedGitEnvironment(root));
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'tools-io-')));
});

afterEach(() => {
  rs.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe('tools-io', () => {
  it('[ACL-90] readBytes gives the bytes of a file, even bytes that are no UTF-8 (valid)', () => {
    treeWith({ 'a.bin': '' });
    writeFileSync(path.join(root, 'a.bin'), Buffer.from(NOT_UTF8));
    expect([...assertOk(readBytes(path.join(root, 'a.bin')))]).toStrictEqual([...NOT_UTF8]);
  });

  it('[ACL-90] readBytes of a missing file is a ToolIoError that holds ENOENT (invalid)', () => {
    const error = failureOf(readBytes(path.join(root, MISSING_NAME)));
    expect(error).toBeInstanceOf(ToolIoError);
    expect(error?.code).toBe(MISSING_CODE);
    expect(error?.message).toContain(MISSING_CODE);
  });

  it('[ACL-90] readBytes of a folder is a failure that holds EISDIR (exceptional)', () => {
    expect(failureOf(readBytes(root))?.code).toBe(IS_DIRECTORY_CODE);
  });

  it('[ACL-91] readText gives the text of a file (valid)', () => {
    treeWith({ 'a.txt': 'one line\n' });
    expect(assertOk(readText(path.join(root, 'a.txt')))).toBe('one line\n');
  });

  it('[ACL-91] readText of a missing file keeps the system message and the thrown cause (invalid)', () => {
    const error = failureOf(readText(path.join(root, MISSING_NAME)));
    expect(error?.message).toContain(MISSING_CODE);
    expect(error?.cause).toBeInstanceOf(Error);
  });

  it('[ACL-91] readText of a file in a locked folder is a failure with EACCES (exceptional)', () => {
    if (process.getuid?.() === ROOT_USER_ID) return;
    treeWith({ 'locked/a.txt': 'x' });
    chmodSync(path.join(root, 'locked'), LOCKED_MODE);
    try {
      expect(failureOf(readText(path.join(root, 'locked/a.txt')))?.code).toBe('EACCES');
    } finally {
      chmodSync(path.join(root, 'locked'), OPEN_MODE);
    }
  });

  it('[ACL-92] parseJson gives the parsed value (valid)', () => {
    expect(assertOk(parseJson('{"packages":["core"]}'))).toStrictEqual({ packages: ['core'] });
  });

  it('[ACL-92] parseJson of broken text fails with the given message, or with the parser message that names JSON (invalid)', () => {
    expect(failureOf(parseJson('{', 'allow-list is not valid JSON'))?.message).toBe(
      'allow-list is not valid JSON',
    );
    expect(failureOf(parseJson('{ not json'))?.message).toMatch(/^Expected property name[\s\S]*$/u);
  });

  it('[ACL-92] parseJson of an empty text is a failure and never throws (exceptional)', () => {
    expect(failureOf(parseJson(''))).toBeInstanceOf(ToolIoError);
  });

  it('[ACL-93] readJsonFile gives the parsed value of a JSON file (valid)', () => {
    treeWith({ 'data.json': '{"minTokens":50,"list":[1,2]}' });
    expect(assertOk(readJsonFile(path.join(root, 'data.json')))).toStrictEqual({
      minTokens: 50,
      list: [1, 2],
    });
  });

  it('[ACL-93] readJsonFile of a half object names JSON and of a missing file names ENOENT (invalid)', () => {
    treeWith({ 'half.json': '{"a":' });
    expect(failureOf(readJsonFile(path.join(root, 'half.json')))?.message).toMatch(
      /^Unexpected end of JSON input[\s\S]*$/u,
    );
    expect(failureOf(readJsonFile(path.join(root, MISSING_NAME)))?.message).toContain(MISSING_CODE);
  });

  it('[ACL-93] readJsonFile of a folder is a failure that holds EISDIR (exceptional)', () => {
    expect(failureOf(readJsonFile(root))?.code).toBe(IS_DIRECTORY_CODE);
  });

  it('[ACL-94] writeFile writes text and bytes (valid)', () => {
    const file = path.join(root, 'out.json');
    assertOk(writeFile(file, '{"x":1}'));
    expect(readFileSync(file, 'utf8')).toBe('{"x":1}');
    assertOk(writeFile(file, Buffer.from(NOT_UTF8)));
    expect([...readFileSync(file)]).toStrictEqual([...NOT_UTF8]);
  });

  it('[ACL-94] writeFile in a folder that does not exist fails with ENOENT (invalid)', () => {
    expect(failureOf(writeFile(path.join(root, MISSING_NAME, 'out.json'), 'x'))?.code).toBe(
      MISSING_CODE,
    );
  });

  it('[ACL-94] writeFile over a folder is a failure that holds EISDIR (exceptional)', () => {
    expect(failureOf(writeFile(root, 'x'))?.code).toBe(IS_DIRECTORY_CODE);
  });

  it('[ACL-95] removePath removes a file and, with recursive, a folder with content (valid)', () => {
    treeWith({ 'gone.txt': 'x', 'tree/inner/b.txt': 'y' });
    assertOk(removePath(path.join(root, 'gone.txt')));
    assertOk(removePath(path.join(root, 'tree'), true));
    expect(existsSync(path.join(root, 'gone.txt'))).toBe(false);
    expect(existsSync(path.join(root, 'tree'))).toBe(false);
  });

  it('[ACL-95] removePath of a folder without recursive is a failure and keeps the folder (invalid)', () => {
    treeWith({ 'tree/b.txt': 'y' });
    expect(failureOf(removePath(path.join(root, 'tree')))).toBeInstanceOf(ToolIoError);
    expect(existsSync(path.join(root, 'tree/b.txt'))).toBe(true);
  });

  it('[ACL-95] removePath of a missing path is still ok, twice (exceptional)', () => {
    expect(removePath(path.join(root, MISSING_NAME)).kind).toBe('ok');
    expect(removePath(path.join(root, MISSING_NAME), true).kind).toBe('ok');
  });

  it('[ACL-96] makeDirectory creates a folder with its parents (valid)', () => {
    assertOk(makeDirectory(path.join(root, 'a/b/c')));
    expect(entryKind(path.join(root, 'a/b/c')).kind).toBe('ok');
    expect(existsSync(path.join(root, 'a/b/c'))).toBe(true);
  });

  it('[ACL-96] makeDirectory below a file fails with ENOTDIR (invalid)', () => {
    treeWith({ 'a.txt': 'x' });
    expect(failureOf(makeDirectory(path.join(root, 'a.txt/inner')))?.code).toBe(NOT_DIRECTORY_CODE);
  });

  it('[ACL-96] makeDirectory of a folder that is already there is ok (exceptional)', () => {
    valueOf(makeDirectory(root));
    expect(makeDirectory(root).kind).toBe('ok');
  });

  it('[ACL-97] realPath follows a link to its target (valid)', () => {
    treeWith({ 'a.txt': '' });
    symlinkSync(path.join(root, 'a.txt'), path.join(root, 'to-a'));
    expect(valueOf(realPath(path.join(root, 'to-a')))).toBe(path.join(root, 'a.txt'));
  });

  it('[ACL-97] realPath of a missing path fails with ENOENT (invalid)', () => {
    expect(failureOf(realPath(path.join(root, MISSING_NAME)))?.code).toBe(MISSING_CODE);
  });

  it('[ACL-97] realPath of a dangling link fails with ENOENT and never throws (exceptional)', () => {
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'dangling'));
    expect(failureOf(realPath(path.join(root, 'dangling')))?.code).toBe(MISSING_CODE);
  });

  it('[ACL-98] entryKind tells a file, a folder and a missing path apart (valid)', () => {
    treeWith({ 'a.txt': '', 'inner/b.txt': '' });
    expect(valueOf(entryKind(path.join(root, 'a.txt')))).toBe('file');
    expect(valueOf(entryKind(path.join(root, 'inner')))).toBe('directory');
    expect(valueOf(entryKind(path.join(root, MISSING_NAME)))).toBe('missing');
    expect(assertOk(entryKind(path.join(root, 'inner')))).toBe('directory');
    expect(assertOk(entryKind(path.join(root, MISSING_NAME)))).toBe('missing');
  });

  it('[ACL-98] entryKind of a name that is too long is a failure with ENAMETOOLONG (invalid)', () => {
    expect(failureOf(entryKind(path.join(root, 'x'.repeat(NAME_LIMIT))))?.code).toBe(
      'ENAMETOOLONG',
    );
  });

  it('[ACL-98] entryKind does not follow a link unless asked, and a path below a file is missing (exceptional)', () => {
    treeWith({ 'a.txt': '', 'inner/b.txt': '' });
    symlinkSync(path.join(root, 'inner'), path.join(root, 'to-inner'));
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'dangling'));
    expect(assertOk(entryKind(path.join(root, 'to-inner')))).toBe('link');
    expect(assertOk(entryKind(path.join(root, 'to-inner'), true))).toBe('directory');
    expect(assertOk(entryKind(path.join(root, 'dangling')))).toBe('link');
    expect(assertOk(entryKind(path.join(root, 'dangling'), true))).toBe('missing');
    expect(assertOk(entryKind(path.join(root, 'a.txt/x')))).toBe('missing');
  });

  it('[ACL-99] pathExists is true for a file and a folder (valid)', () => {
    treeWith({ 'a.txt': '' });
    expect(pathExists(path.join(root, 'a.txt'))).toEqual(ok(true));
    expect(pathExists(root)).toEqual(ok(true));
  });

  it('[ACL-99] pathExists is false for a missing path (invalid)', () => {
    expect(pathExists(path.join(root, MISSING_NAME))).toEqual(ok(false));
  });

  it('[ACL-99] pathExists is false for a dangling link and for a path below a file and never throws (exceptional)', () => {
    treeWith({ 'a.txt': '' });
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'dangling'));
    expect(pathExists(path.join(root, 'dangling'))).toEqual(ok(false));
    expect(pathExists(path.join(root, 'a.txt/x'))).toEqual(ok(false));
    expect(pathExists(path.join(root, 'x'.repeat(NAME_LIMIT)))).toEqual(ok(false));
  });

  it('[ACL-100] listEntries gives the names with their kinds (valid)', () => {
    treeWith({ 'a.txt': '', 'inner/b.txt': '' });
    symlinkSync(path.join(root, 'a.txt'), path.join(root, 'to-a'));
    expect(
      assertOk(listEntries(root)).toSorted((left, right) => left.name.localeCompare(right.name)),
    ).toStrictEqual([
      { name: 'a.txt', kind: 'file' },
      { name: 'inner', kind: 'directory' },
      { name: 'to-a', kind: 'link' },
    ]);
  });

  it('[ACL-100] listEntries of a file fails with ENOTDIR (invalid)', () => {
    treeWith({ 'a.txt': '' });
    expect(failureOf(listEntries(path.join(root, 'a.txt')))?.code).toBe(NOT_DIRECTORY_CODE);
  });

  it('[ACL-100] listEntries of a missing folder, of a dangling link and of a path below a file lists nothing (exceptional)', () => {
    treeWith({ 'a.txt': '' });
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'dangling'));
    expect(assertOk(listEntries(path.join(root, MISSING_NAME)))).toStrictEqual([]);
    expect(assertOk(listEntries(path.join(root, 'dangling')))).toStrictEqual([]);
    expect(assertOk(listEntries(path.join(root, 'a.txt/x')))).toStrictEqual([]);
  });

  it('[ACL-101] git gives the output as bytes and runs in the given folder (valid)', () => {
    initRepo();
    expect(
      assertOk(git(root, ['rev-parse', '--show-toplevel']))
        .toString('utf8')
        .trim(),
    ).toBe(root);
    expect(assertOk(git(root, ['hash-object', '--stdin'], 'abc\n')).toString('utf8')).toMatch(
      /^[0-9a-f]{40}\n$/,
    );
  });

  it('[ACL-101] git with a bad ref fails with the git message (invalid)', () => {
    initRepo();
    expect(failureOf(git(root, ['rev-parse', '--verify', 'no-such-ref']))?.message).toMatch(
      /^Command failed: git [\s\S]*rev-parse --verify no-such-ref[\s\S]*fatal: [\s\S]*$/u,
    );
  });

  it('[ACL-101] git ignores an inherited GIT_DIR and treats a glob as a literal path (exceptional)', () => {
    initRepo();
    rs.stubEnv('GIT_DIR', path.join(root, 'elsewhere'));
    expect(
      assertOk(git(root, ['rev-parse', '--show-toplevel']))
        .toString('utf8')
        .trim(),
    ).toBe(root);
    expect(REPOSITORY_LOCAL_VARIABLES).toContain('GIT_DIR');
    expect(GIT_OUTPUT_LIMIT).toBeGreaterThan(0);
    expect(assertOk(git(root, ['ls-files', '--', '*.txt'])).toString('utf8')).toBe('');
  });

  it('[ACL-102] mapIoError keeps an ok result as it is (valid)', () => {
    expect(mapIoError(ok(3), () => 'never')).toStrictEqual(ok(3));
  });

  it('[ACL-102] mapIoError turns a ToolIoError into the error of the caller (invalid)', () => {
    const mapped = mapIoError(
      err(new ToolIoError({ message: 'cannot read', code: MISSING_CODE })),
      (error) => new Error(`domain: ${error.message}`),
    );
    expect(mapped.kind === 'failure' ? mapped.error.message : mapped.kind).toBe(
      'domain: cannot read',
    );
  });

  it('[ACL-102] mapIoError passes a defect through without calling the mapper (exceptional)', () => {
    const defect: SyncResult<number, ToolIoError> = { kind: 'defect', defect: new Error('boom') };
    const toError = rs.fn(() => 'mapped');
    expect(mapIoError(defect, toError)).toBe(defect);
    expect(toError).not.toHaveBeenCalled();
  });

  it('[ACL-103] ToolIoError carries its name, message and code (valid)', () => {
    const error = new ToolIoError({ message: 'cannot read', code: MISSING_CODE });
    expect(error.name).toBe('ToolIoError');
    expect(error.message).toBe('cannot read');
    expect(error.code).toBe(MISSING_CODE);
    expect(error).toBeInstanceOf(Error);
  });

  it('[ACL-103] ToolIoError without a code or a cause leaves both empty (invalid)', () => {
    const error = new ToolIoError({ message: 'bad JSON' });
    expect(error.code).toBeUndefined();
    expect(error.cause).toBeUndefined();
  });

  it('[ACL-103] ToolIoError keeps a cause of any shape (exceptional)', () => {
    const error = new ToolIoError({ message: 'odd', cause: 42 });
    expect(error.cause).toBe(42);
  });
});
