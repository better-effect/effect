import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';
import { ambientTypeRoot } from '../src/typescript-source.ts';

const MANIFEST = 'node_modules/@types/node/package.json';
const SCRIPT = 'src/script.ts';
const TYPES = 'node_modules/@types';

let root = '';

function expectCode(from: string, code: string): void {
  expect(() => ambientTypeRoot(from)).toThrow(expect.objectContaining({ code }));
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'typescript-source-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('ambientTypeRoot', () => {
  it('[ATR-01] a file path gives the @types folder nearest to that file (valid)', () => {
    writeTree(root, { [MANIFEST]: '{}' });
    expect(ambientTypeRoot(path.join(root, SCRIPT))).toBe(path.join(root, TYPES));
  });

  it('[ATR-02] a file URL gives the same folder as its path (valid)', () => {
    writeTree(root, { [MANIFEST]: '{}' });
    const from = pathToFileURL(path.join(root, SCRIPT)).href;
    expect(ambientTypeRoot(from)).toBe(path.join(root, TYPES));
  });

  it('[ATR-03] a place with no @types/node above it throws (exceptional)', () => {
    expectCode(path.join(root, SCRIPT), 'MODULE_NOT_FOUND');
  });

  it('[ATR-04] a nearest @types/node that hides its manifest throws (exceptional)', () => {
    writeTree(root, { [MANIFEST]: '{ "exports": {} }' });
    expectCode(path.join(root, SCRIPT), 'ERR_PACKAGE_PATH_NOT_EXPORTED');
  });

  it('[ATR-05] a relative path and an empty text throw (invalid)', () => {
    expectCode(SCRIPT, 'ERR_INVALID_ARG_VALUE');
    expectCode('', 'ERR_INVALID_ARG_VALUE');
  });
});
