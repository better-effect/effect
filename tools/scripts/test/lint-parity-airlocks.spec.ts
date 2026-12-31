import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  copyDirectory,
  execHost,
  listEntries,
  makeDirectory,
  parseJSON,
  readTextFile,
  realPath,
  resolveModule,
  writeTextFile,
} from '../../../packages/tools/lint-parity/src/airlocks/lint-parity-io.ts';
import { LintParityError } from '../../../packages/tools/lint-parity/src/errors.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const EXIT_WITH_OUTPUT = 'console.log("out"); console.error("err"); process.exit(1)';

let root = '';

function expectDoorFailure<A>(result: Result<A, LintParityError>, text: string): void {
  const error = result.kind === 'failure' ? result.error : undefined;
  expect(error).toBeInstanceOf(LintParityError);
  expect(error?.name).toBe('LintParityError');
  expect(messageOf(result)).toContain(text);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'lint-parity-door-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('[lint-parity] door', () => {
  it('[LPIO-01] readTextFile returns the text of a file (valid)', async () => {
    writeFileSync(path.join(root, 'a.txt'), 'hello');
    expect(assertOk(await readTextFile(path.join(root, 'a.txt')))).toBe('hello');
  });

  it('[LPIO-02] readTextFile of a missing path is a failure with the system code (invalid)', async () => {
    expectDoorFailure(await readTextFile(path.join(root, 'absent.txt')), 'ENOENT');
  });

  it('[LPIO-03] parseJson returns the value of valid text (valid)', async () => {
    expect(assertOk(await parseJSON('{"a":1}', 'x'))).toStrictEqual({ a: 1 });
  });

  it('[LPIO-04] parseJson of broken text is a failure that starts with the label (invalid)', async () => {
    const broken = await parseJSON('{', 'host output');
    expectDoorFailure(broken, 'host output');
    expect(messageOf(broken).startsWith('host output')).toBe(true);
  });

  it('[LPIO-05] execHost keeps stdout and stderr of a process that exits non-zero (valid)', async () => {
    const output = assertOk(await execHost(execPath, ['-e', EXIT_WITH_OUTPUT], root));
    expect(output.stdout).toContain('out');
    expect(output.stderr).toContain('err');
  });

  it('[LPIO-06] execHost of a program that does not exist is a failure naming the run (exceptional)', async () => {
    expectDoorFailure(await execHost(path.join(root, 'no-such-bin'), [], root), 'could not run');
  });

  it('[LPIO-07] listEntries names the entries and flags the folders, and fails on a file (exceptional)', async () => {
    mkdirSync(path.join(root, 'sub'));
    writeFileSync(path.join(root, 'a.txt'), '');
    const listed = assertOk(await listEntries(root));
    expect(listed.toSorted((left, right) => left.name.localeCompare(right.name))).toStrictEqual([
      { name: 'a.txt', isDirectory: false },
      { name: 'sub', isDirectory: true },
    ]);
    expectDoorFailure(await listEntries(path.join(root, 'a.txt')), 'ENOTDIR');
  });

  it('[LPIO-08] makeDirectory, writeTextFile and copyDirectory build a tree that reads back, and writing below a file fails (exceptional)', async () => {
    const source = path.join(root, 'source', 'deep');
    assertOk(await makeDirectory(source));
    assertOk(await writeTextFile(path.join(source, 'a.txt'), 'copied'));
    assertOk(await copyDirectory(path.join(root, 'source'), path.join(root, 'target')));
    expect(assertOk(await readTextFile(path.join(root, 'target', 'deep', 'a.txt')))).toBe('copied');
    expectDoorFailure(await writeTextFile(path.join(source, 'a.txt', 'below.txt'), 'x'), 'ENOTDIR');
  });

  it('[LPIO-09] resolveModule returns an absolute path for an installed module and fails for an unknown one (exceptional)', async () => {
    const resolved = assertOk(
      await resolveModule(path.join(REPO_ROOT, 'package.json'), 'typescript-eslint'),
    );
    expect(path.isAbsolute(resolved)).toBe(true);
    expectDoorFailure(
      await resolveModule(path.join(REPO_ROOT, 'package.json'), 'no-such-module-here'),
      'no-such-module-here',
    );
  });

  it('[LPIO-10] realPath of a missing path is a failure with the system code (invalid)', async () => {
    expectDoorFailure(await realPath(path.join(root, 'absent')), 'ENOENT');
  });
});
