import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  execProbe,
  listPackageDirectories,
  parseJsonText,
  pathExists,
  readJsonFile,
} from '../../../packages/tools/global-changes/src/airlocks/global-changes-io.ts';
import { GlobalProbeError } from '../../../packages/tools/global-changes/src/errors.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';

const ERROR_NAME = 'GlobalProbeError';
const MISSING_NAME = 'missing';
const MANIFEST = 'package.json';
const EXEC_OPTIONS: ExecFileSyncOptionsWithStringEncoding = {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
};

let root = '';

const toProbeError = (thrown: unknown): GlobalProbeError =>
  new GlobalProbeError('mapped by the callback', { cause: thrown });

const keepAsDefect = (): undefined => undefined;

function nameOf(result: Result<unknown, { readonly name: string }>): string {
  return result.kind === 'failure' ? result.error.name : result.kind;
}

function causeOf(result: Result<unknown, { readonly cause?: unknown }>): unknown {
  return result.kind === 'failure' ? result.error.cause : undefined;
}

function touch(...parts: readonly string[]): void {
  const file = path.join(root, ...parts);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '{}');
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'global-changes-airlocks-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('global-changes airlocks', () => {
  it('[GCI-01] execProbe gives the output of a child that exits 0 (valid)', () => {
    const result = execProbe(
      execPath,
      ['-e', "process.stdout.write('probe output')"],
      EXEC_OPTIONS,
      toProbeError,
    );
    expect(assertOk(result)).toBe('probe output');
  });

  it('[GCI-02] execProbe maps a failing child through the callback (invalid)', () => {
    const result = execProbe(execPath, ['-e', 'process.exit(3)'], EXEC_OPTIONS, toProbeError);
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toBe('mapped by the callback');
    expect(causeOf(result)).toBeInstanceOf(Error);
  });

  it('[GCI-03] execProbe keeps a defect when the callback gives no failure (exceptional)', () => {
    const result = execProbe(execPath, ['-e', 'process.exit(3)'], EXEC_OPTIONS, keepAsDefect);
    expect(result.kind).toBe('defect');
  });

  it('[GCI-04] readJsonFile gives the parsed value of a JSON file (valid)', () => {
    const file = path.join(root, 'data.json');
    writeFileSync(file, '{"entries":[1,2]}');
    expect(assertOk(readJsonFile(file, toProbeError))).toStrictEqual({ entries: [1, 2] });
  });

  it('[GCI-05] readJsonFile of a missing file maps the ENOENT error through the callback (invalid)', () => {
    const result = readJsonFile(path.join(root, MISSING_NAME), toProbeError);
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(String(causeOf(result))).toContain('ENOENT');
  });

  it('[GCI-06] parseJsonText of a half object maps the parser error through the callback (invalid)', () => {
    const result = parseJsonText('{"a":', toProbeError);
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(causeOf(result)).toBeInstanceOf(SyntaxError);
  });

  it('[GCI-07] listPackageDirectories lists the folders with a manifest in each existing group and skips a missing group (valid)', () => {
    touch('plain', MANIFEST);
    touch('bare', 'index.ts');
    touch('tools', 'inner', MANIFEST);
    const result = listPackageDirectories(root, ['.', 'tools', 'absent'], MANIFEST);
    expect(assertOk(result).toSorted()).toStrictEqual(['plain', path.join('tools', 'inner')]);
  });

  it('[GCI-08] listPackageDirectories of a path that is a file is a GlobalProbeError that keeps the file error as cause (exceptional)', () => {
    const file = path.join(root, 'plain-file.txt');
    writeFileSync(file, 'x');
    const result = listPackageDirectories(file, ['.'], MANIFEST);
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toContain('ENOTDIR');
    expect(causeOf(result)).toBeInstanceOf(Error);
  });

  it('[GCI-09] pathExists says true for a file and false for a missing path (valid)', () => {
    const file = path.join(root, 'a.txt');
    writeFileSync(file, 'x');
    expect(assertOk(pathExists(file))).toBe(true);
    expect(assertOk(pathExists(path.join(root, MISSING_NAME)))).toBe(false);
  });
});
