import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run as runOp } from '@better-effect/kernel';
import { directorFiles } from '../src/airlocks/files.ts';

describe('disk: unit tests generated from this BDD description: Given the director files of a home folder, When the free bytes of a path are asked, Then an existing folder gives a positive number, a missing path gives undefined, and no input makes it throw', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-disk-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const filesOf = () =>
    directorFiles({
      home: path.join(folder, 'home'),
      commonDir: path.join(folder, 'common'),
      scratchFolder: 'scratch',
      pid: 4242,
      isAlive: () => true,
    });

  it('[ADDK-01] the free bytes of a temp folder is a positive number (valid)', async () => {
    const result = await runOp(filesOf().freeBytes(folder));
    expect(result.kind).toBe('ok');
    const bytes = result.kind === 'ok' ? result.value : undefined;
    expect(typeof bytes).toBe('number');
    expect(bytes).toBeGreaterThan(0);
  });

  it('[ADDK-02] the free bytes of a missing path is undefined (invalid)', async () => {
    const result = await runOp(filesOf().freeBytes(path.join(folder, 'no', 'such', 'folder')));
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value : 'failed').toBeUndefined();
  });

  it('[ADDK-03] an empty path, a path with a null byte and a relative path never throw (exceptional)', async () => {
    for (const odd of ['', 'a\u0000b', '../../no-such-folder-here']) {
      const result = await runOp(filesOf().freeBytes(odd));
      expect(result.kind).toBe('ok');
      const bytes = result.kind === 'ok' ? result.value : undefined;
      expect(bytes === undefined || (typeof bytes === 'number' && bytes > 0)).toBe(true);
    }
  });
});
