import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { pathExists } from '../src/airlocks/entry-io.ts';

const TEMP_PREFIX = 'entry-door-';
const FILE_NAME = 'present.txt';
const FOLDER_NAME = 'present';
const MISSING_NAME = 'missing';
const NUL_NAME = 'bad\0name';

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), TEMP_PREFIX));
  writeFileSync(path.join(root, FILE_NAME), 'x');
  mkdirSync(path.join(root, FOLDER_NAME));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('entry airlocks', () => {
  it('[TIO-01] pathExists is true for a file', () => {
    expect(pathExists(path.join(root, FILE_NAME))).toStrictEqual(ok(true));
  });

  it('[TIO-02] pathExists is true for a folder', () => {
    expect(pathExists(path.join(root, FOLDER_NAME))).toStrictEqual(ok(true));
  });

  it('[TIO-03] pathExists is false for a missing path', () => {
    expect(pathExists(path.join(root, MISSING_NAME))).toStrictEqual(ok(false));
  });

  it('[TIO-04] pathExists is false, and does not throw, for a path with a NUL byte', () => {
    expect(pathExists(path.join(root, NUL_NAME))).toStrictEqual(ok(false));
  });
});
